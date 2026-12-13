import { isAddress } from '@solana/kit';
import {
  checkRateLimit,
  getClientIp,
  jsonApiError,
} from '@/lib/coingecko/rate-limit';
import { planSweep } from '@/lib/sweep/plan';
import type { PlanRequest, SweepPlanOptions, WalletSnapshot } from '@/lib/sweep/types';
import { z } from 'zod';

export const dynamic = 'force-dynamic';

const PLAN_RATE_LIMIT = 30;
const PLAN_RATE_WINDOW_MS = 60_000;
const MAX_HOLDINGS_PER_PLAN = 250;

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

const WalletSnapshotSchema = z.object({
  walletAddress: z.string().refine((value) => isAddress(value)),
  cluster: z.literal('mainnet-beta'),
  scannedAt: z.string().min(1),
  solBalanceLamports: z.number().finite().nonnegative(),
  holdings: z.array(TokenHoldingSchema).max(MAX_HOLDINGS_PER_PLAN),
  coingeckoTier: z.enum(['demo', 'paid', 'geckoterminal_fallback', 'unknown']),
  dataSources: z.object({
    holdings: z.enum(['coingecko_balances', 'solana_rpc']),
    prices: z.enum([
      'coingecko_balances',
      'coingecko_tokens_multi',
      'coingecko_simple_price',
      'geckoterminal_public',
      'none',
    ]),
    pnl: z.enum(['coingecko_pnl', 'computed_fallback', 'unavailable']),
    rwa: z.enum(['coingecko_rwa_markets', 'coingecko_token_price', 'unavailable']),
  }),
  pnlSummary: z
    .object({
      mode: z.enum(['coingecko_live', 'graveyard_estimate', 'unavailable']),
      totalRealizedPnlUsd: z.number().finite().nullable(),
      totalUnrealizedPnlUsd: z.number().finite().nullable(),
      graveyardEstimatedLossUsd: z.number().finite().nullable(),
      note: z.string(),
    })
    .nullable(),
  warnings: z.array(z.string()),
  attribution: z.literal('Data by Coingecko API'),
});

const SweepPlanOptionsSchema = z.object({
  targetStock: TargetStockEnum.optional(),
  selectedTokenAccounts: z
    .array(z.string().min(1))
    .max(MAX_HOLDINGS_PER_PLAN)
    .optional(),
  swapFloorUsd: z.number().finite().nonnegative().optional(),
  reserveFloorUsd: z.number().finite().nonnegative().optional(),
  valueCeilingUsd: z.number().finite().nonnegative().optional(),
  reclaimRentIntoTarget: z.boolean().optional(),
  cleanupBatchSize: z.number().int().positive().optional(),
  feeReserveLamports: z.number().finite().nonnegative().optional(),
});

const PlanRequestSchema = z.object({
  snapshot: WalletSnapshotSchema,
  options: SweepPlanOptionsSchema.optional(),
});

function hasInvalidTargetStock(rawBody: unknown): boolean {
  if (typeof rawBody !== 'object' || rawBody === null || !('options' in rawBody)) {
    return false;
  }
  const options = (rawBody as { options?: unknown }).options;
  if (typeof options !== 'object' || options === null || !('targetStock' in options)) {
    return false;
  }
  const targetStock = (options as { targetStock?: unknown }).targetStock;
  if (targetStock === undefined) {
    return false;
  }
  return !TargetStockEnum.safeParse(targetStock).success;
}

export async function POST(request: Request): Promise<Response> {
  const clientIp = getClientIp(request);
  if (!checkRateLimit('plan', clientIp, PLAN_RATE_LIMIT, PLAN_RATE_WINDOW_MS)) {
    return jsonApiError(
      429,
      'RATE_LIMITED',
      'Too many plan requests. Please wait a moment and try again.',
      true,
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonApiError(
      400,
      'INVALID_BODY',
      'Request body must be valid JSON.',
      false,
    );
  }

  if (hasInvalidTargetStock(rawBody)) {
    return jsonApiError(
      400,
      'INVALID_TARGET',
      'targetStock must be one of SPYx, GLDx, or NVDAx.',
      false,
    );
  }

  const parsed = PlanRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonApiError(
      400,
      'INVALID_BODY',
      'Request body must match PlanRequest schema.',
      false,
    );
  }

  const planRequest: PlanRequest = {
    snapshot: parsed.data.snapshot satisfies WalletSnapshot,
    options: parsed.data.options satisfies SweepPlanOptions | undefined,
  };

  const plan = planSweep(planRequest.snapshot, planRequest.options);

  return Response.json(plan, {
    status: 200,
    headers: {
      'Cache-Control': 'no-store',
    },
  });
}
