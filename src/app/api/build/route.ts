import { isAddress } from '@solana/kit';
import {
  checkRateLimit,
  getClientIp,
  jsonApiError,
} from '@/lib/coingecko/rate-limit';
import {
  buildSweepTransactions,
  SweepBuildError,
  type SweepBuildErrorCode,
} from '@/lib/sweep/build';
import {
  CLEANUP_MAX_PAIRS_PER_TX,
  CLOSE_ONLY_MAX_PER_TX,
  TARGET_STOCK_MINTS,
} from '@/lib/sweep/constants';
import type { BuildRequest, SweepPlan } from '@/lib/sweep/types';
import { z } from 'zod';

export const dynamic = 'force-dynamic';

const BUILD_RATE_LIMIT = 15;
const BUILD_RATE_WINDOW_MS = 60_000;
const MAX_ITEMS_PER_BUILD = 250;
const MAX_BATCHES_PER_BUILD = 30;

const ERROR_STATUS_MAP: Readonly<
  Record<SweepBuildErrorCode, { status: number; retryable: boolean }>
> = {
  INVALID_PLAN: { status: 400, retryable: false },
  EMPTY_PLAN: { status: 400, retryable: false },
  MINT_PAUSED: { status: 400, retryable: false },
  ALLOWLIST_VIOLATION: { status: 422, retryable: false },
  ALL_ITEMS_DEMOTED: { status: 422, retryable: false },
  JUPITER_ERROR: { status: 502, retryable: true },
  RPC_ERROR: { status: 502, retryable: true },
};

const TargetStockEnum = z.enum(['SPYx', 'GLDx', 'NVDAx']);

const TokenHoldingSchema = z.object({
  tokenAccount: z.string().min(1),
  mint: z.string().min(1),
  program: z.enum(['spl-token', 'token-2022']),
  programId: z.string().min(1),
  decimals: z.number().int().min(0).max(18),
  balanceRaw: z.string().regex(/^\d+$/),
  balanceUi: z.string(),
  scaledUiMultiplier: z.string().nullable(),
  name: z.string().nullable(),
  symbol: z.string().nullable(),
  logoUri: z.string().nullable(),
  rentLamports: z.number().finite().nonnegative(),
  isFrozen: z.boolean(),
  isNativeWrappedSol: z.boolean(),
  isNftLike: z.boolean(),
  hasDelegate: z.boolean(),
  hasCustomCloseAuthority: z.boolean(),
  hasPermanentDelegate: z.boolean(),
  hasWithheldTransferFee: z.boolean(),
  hasTransferHook: z.boolean(),
  mintSupplyRaw: z.string().regex(/^\d+$/).nullable(),
  coingeckoCoinId: z.string().nullable(),
  priceUsd: z.number().finite().nullable(),
  valueUsd: z.number().finite().nullable(),
  totalReserveInUsd: z.number().finite().nullable(),
  priceSource: z.enum([
    'coingecko_wallet_balances',
    'coingecko_onchain_tokens',
    'coingecko_simple_price',
    'geckoterminal_public',
    'none',
  ]),
});

const PlannedHoldingSchema = z.object({
  holding: TokenHoldingSchema,
  bucket: z.enum(['swappable', 'dead_confirmed', 'unknown_protected', 'empty']),
  action: z.enum([
    'swap_and_close',
    'burn_and_close',
    'close_only',
    'unwrap_wsol',
    'skip',
  ]),
  preselected: z.boolean(),
  burnable: z.boolean(),
  requiresHoldToConfirm: z.boolean(),
  reason: z.string(),
  estimatedRentLamports: z.number().finite().nonnegative(),
  estimatedSwapValueUsd: z.number().finite().nullable(),
});

const SweepBatchSchema = z
  .object({
    batchId: z.string().min(1),
    kind: z.enum([
      'cleanup_burn_close',
      'cleanup_close_only',
      'swap_and_close',
      'unwrap_wsol',
      'rent_buy',
    ]),
    tokenAccounts: z.array(z.string().min(1)).max(CLOSE_ONLY_MAX_PER_TX),
    mints: z.array(z.string().min(1)).max(CLOSE_ONLY_MAX_PER_TX),
    estimatedReclaimedLamports: z.number().finite().nonnegative(),
    estimatedInputUsd: z.number().finite().nullable(),
    estimatedOutputSymbol: z.enum(['SPYx', 'GLDx', 'NVDAx', 'SOL']).nullable(),
  })
  .refine(
    (batch) =>
      batch.kind !== 'cleanup_burn_close' ||
      (batch.tokenAccounts.length <= CLEANUP_MAX_PAIRS_PER_TX &&
        batch.mints.length <= CLEANUP_MAX_PAIRS_PER_TX),
  );

const SweepPlanSummarySchema = z.object({
  swappableCount: z.number().int().nonnegative(),
  deadCount: z.number().int().nonnegative(),
  emptyCount: z.number().int().nonnegative(),
  unknownProtectedCount: z.number().int().nonnegative(),
  selectedBurnCount: z.number().int().nonnegative(),
  selectedSwapCount: z.number().int().nonnegative(),
  selectedCloseCount: z.number().int().nonnegative(),
  estimatedReclaimedLamports: z.number().finite().nonnegative(),
  estimatedNetworkFeesLamports: z.number().finite().nonnegative(),
  estimatedTargetAtaRentLamports: z.number().finite().nonnegative(),
  estimatedNetRentForBuyLamports: z.number().finite().nonnegative(),
  estimatedSwapInputUsd: z.number().finite().nonnegative(),
  requiresBurnHoldConfirm: z.boolean(),
});

const SweepPlanSchema = z
  .object({
    planId: z.string().min(1),
    walletAddress: z.string().refine((value) => isAddress(value)),
    targetStock: TargetStockEnum,
    targetMint: z.string().refine((value) => isAddress(value)),
    createdAt: z.string().min(1),
    items: z.array(PlannedHoldingSchema).max(MAX_ITEMS_PER_BUILD),
    buckets: z.object({
      swappable: z.array(PlannedHoldingSchema).max(MAX_ITEMS_PER_BUILD),
      deadConfirmed: z.array(PlannedHoldingSchema).max(MAX_ITEMS_PER_BUILD),
      unknownProtected: z.array(PlannedHoldingSchema).max(MAX_ITEMS_PER_BUILD),
      empty: z.array(PlannedHoldingSchema).max(MAX_ITEMS_PER_BUILD),
    }),
    batches: z.array(SweepBatchSchema).max(MAX_BATCHES_PER_BUILD),
    summary: SweepPlanSummarySchema,
  })
  .refine((plan) => plan.targetMint === TARGET_STOCK_MINTS[plan.targetStock]);

const BuildRequestSchema = z.object({
  plan: SweepPlanSchema,
});

function sanitizeBuildErrorMessage(code: SweepBuildErrorCode, message: string): string {
  if (code === 'RPC_ERROR') {
    return 'Unable to simulate or fetch required state from Solana RPC.';
  }
  if (code === 'JUPITER_ERROR') {
    return 'Unable to build swap transaction via Jupiter.';
  }
  return message.replace(/https?:\/\/\S+/g, '[redacted-url]').slice(0, 200);
}

export async function POST(request: Request): Promise<Response> {
  const clientIp = getClientIp(request);
  if (!checkRateLimit('build', clientIp, BUILD_RATE_LIMIT, BUILD_RATE_WINDOW_MS)) {
    return jsonApiError(
      429,
      'RATE_LIMITED',
      'Too many build requests. Please wait a moment and try again.',
      true,
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonApiError(
      400,
      'INVALID_PLAN',
      'Request body must be valid JSON.',
      false,
    );
  }

  const parsed = BuildRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonApiError(
      400,
      'INVALID_PLAN',
      'Request body must match BuildRequest schema with a valid SweepPlan.',
      false,
    );
  }

  const buildRequest: BuildRequest = {
    plan: parsed.data.plan satisfies SweepPlan,
  };

  if (buildRequest.plan.batches.length === 0) {
    return jsonApiError(
      400,
      'EMPTY_PLAN',
      'Sweep plan contains no executable batches.',
      false,
    );
  }

  try {
    const bundle = await buildSweepTransactions(buildRequest.plan);
    const hasAllowlistViolation = bundle.transactions.some(
      (tx) => !tx.decodedSummary.allowed,
    );
    if (hasAllowlistViolation) {
      return jsonApiError(
        422,
        'ALLOWLIST_VIOLATION',
        'Built transaction failed program allowlist verification.',
        false,
      );
    }

    return Response.json(bundle, {
      status: 200,
      headers: {
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    if (error instanceof SweepBuildError) {
      const mapping = ERROR_STATUS_MAP[error.code];
      return jsonApiError(
        mapping.status,
        error.code,
        sanitizeBuildErrorMessage(error.code, error.message),
        mapping.retryable,
      );
    }

    return jsonApiError(
      502,
      'RPC_ERROR',
      'Unable to build sweep transactions.',
      true,
    );
  }
}
