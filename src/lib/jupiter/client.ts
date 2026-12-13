import 'server-only';
import { z } from 'zod';
import {
  CLEANUP_PROGRAM_ALLOWLIST,
  COMPUTE_BUDGET_PROGRAM_ID,
  DEFAULT_SLIPPAGE_BPS,
  JUPITER_MAX_ACCOUNTS_BUDGET,
  JUPITER_MAX_BYTES_BUDGET,
  JUPITER_SWAP_PROGRAM_ID,
  PROGRAM_ALLOWLIST,
  TRANSACTION_VERSION,
} from '../sweep/constants';

const JUPITER_SWAP_BUILD_URL = 'https://api.jup.ag/swap/v2/build';

const JupiterAccountMetaSchema = z.object({
  pubkey: z.string().min(32).max(44),
  isSigner: z.boolean(),
  isWritable: z.boolean(),
});

const JupiterInstructionSchema = z.object({
  programId: z.string().min(32).max(44),
  accounts: z.array(JupiterAccountMetaSchema),
  data: z.string(),
});

const JupiterBlockhashSchema = z.object({
  blockhash: z.union([z.array(z.number().int().min(0).max(255)).length(32), z.string()]),
  lastValidBlockHeight: z.number().int().nonnegative(),
});

const JupiterSwapBuildResponseSchema = z.object({
  inputMint: z.string(),
  outputMint: z.string(),
  inAmount: z.string().regex(/^\d+$/),
  outAmount: z.string().regex(/^\d+$/),
  otherAmountThreshold: z.string().regex(/^\d+$/),
  swapMode: z.string().optional(),
  slippageBps: z.number().optional(),
  priceImpactPct: z.union([z.string(), z.number()]).nullable().optional(),
  computeBudgetInstructions: z.array(JupiterInstructionSchema).default([]),
  setupInstructions: z.array(JupiterInstructionSchema).default([]),
  swapInstruction: JupiterInstructionSchema,
  cleanupInstruction: JupiterInstructionSchema.nullable().optional(),
  otherInstructions: z.array(JupiterInstructionSchema).default([]),
  tipInstruction: JupiterInstructionSchema.nullable().optional(),
  addressesByLookupTableAddress: z.record(z.string(), z.array(z.string())).default({}),
  blockhashWithMetadata: JupiterBlockhashSchema.optional(),
  transactionVersion: z.union([z.literal(0), z.literal(1), z.literal('legacy')]).optional(),
});

export type JupiterAccountMeta = z.infer<typeof JupiterAccountMetaSchema>;
export type JupiterRawInstruction = z.infer<typeof JupiterInstructionSchema>;
export type JupiterSwapBuildResponse = z.infer<typeof JupiterSwapBuildResponseSchema>;

export interface BuildJupiterSwapParams {
  taker: string;
  inputMint: string;
  outputMint: string;
  amount: string;
  slippageBps?: number;
  maxBytes?: number;
  maxAccounts?: number;
  transactionVersion?: 0;
}

export type JupiterClientErrorCode =
  | 'INVALID_PARAMS'
  | 'ALLOWLIST_VIOLATION'
  | 'RATE_LIMITED'
  | 'NO_ROUTE'
  | 'UPSTREAM_ERROR';

export class JupiterClientError extends Error {
  readonly code: JupiterClientErrorCode;
  readonly status: number;
  readonly retryable: boolean;

  constructor(
    code: JupiterClientErrorCode,
    message: string,
    status: number,
    retryable: boolean,
  ) {
    super(message);
    this.name = 'JupiterClientError';
    this.code = code;
    this.status = status;
    this.retryable = retryable;
  }
}

const BuildParamsSchema = z.object({
  taker: z.string().min(32).max(44),
  inputMint: z.string().min(32).max(44),
  outputMint: z.string().min(32).max(44),
  amount: z.string().regex(/^[1-9]\d*$/),
  slippageBps: z.number().int().min(1).max(5000).default(DEFAULT_SLIPPAGE_BPS),
  maxBytes: z.number().int().min(200).max(1232).default(JUPITER_MAX_BYTES_BUDGET),
  maxAccounts: z.number().int().min(10).max(64).default(JUPITER_MAX_ACCOUNTS_BUDGET),
  transactionVersion: z.literal(0).default(TRANSACTION_VERSION),
});

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function assertJupiterAllowlist(parsed: JupiterSwapBuildResponse): void {
  if (parsed.swapInstruction.programId !== JUPITER_SWAP_PROGRAM_ID) {
    throw new JupiterClientError(
      'ALLOWLIST_VIOLATION',
      `Jupiter swapInstruction uses disallowed program ${parsed.swapInstruction.programId}`,
      422,
      false,
    );
  }

  for (const ix of parsed.computeBudgetInstructions) {
    if (ix.programId !== COMPUTE_BUDGET_PROGRAM_ID) {
      throw new JupiterClientError(
        'ALLOWLIST_VIOLATION',
        `Jupiter computeBudgetInstruction uses disallowed program ${ix.programId}`,
        422,
        false,
      );
    }
  }

  for (const ix of parsed.setupInstructions) {
    if (!CLEANUP_PROGRAM_ALLOWLIST.has(ix.programId)) {
      throw new JupiterClientError(
        'ALLOWLIST_VIOLATION',
        `Jupiter setupInstruction uses disallowed program ${ix.programId}`,
        422,
        false,
      );
    }
  }

  if (parsed.cleanupInstruction && !CLEANUP_PROGRAM_ALLOWLIST.has(parsed.cleanupInstruction.programId)) {
    throw new JupiterClientError(
      'ALLOWLIST_VIOLATION',
      `Jupiter cleanupInstruction uses disallowed program ${parsed.cleanupInstruction.programId}`,
      422,
      false,
    );
  }

  for (const ix of parsed.otherInstructions) {
    if (!PROGRAM_ALLOWLIST.has(ix.programId)) {
      throw new JupiterClientError(
        'ALLOWLIST_VIOLATION',
        `Jupiter otherInstruction uses disallowed program ${ix.programId}`,
        422,
        false,
      );
    }
  }

  if (parsed.tipInstruction) {
    throw new JupiterClientError(
      'ALLOWLIST_VIOLATION',
      `Unexpected tipInstruction returned by Jupiter (${parsed.tipInstruction.programId})`,
      422,
      false,
    );
  }
}

export interface ExpectedJupiterSwapParams {
  inputMint: string;
  outputMint: string;
  inAmount: string;
}

export function validateJupiterSwapResponse(
  raw: unknown,
  expected?: ExpectedJupiterSwapParams,
): JupiterSwapBuildResponse {
  const parsed = JupiterSwapBuildResponseSchema.safeParse(raw);
  if (!parsed.success) {
    throw new JupiterClientError(
      'UPSTREAM_ERROR',
      'Jupiter API response failed schema validation',
      502,
      false,
    );
  }
  assertJupiterAllowlist(parsed.data);
  if (expected) {
    if (parsed.data.inputMint !== expected.inputMint) {
      throw new JupiterClientError(
        'UPSTREAM_ERROR',
        `Jupiter API response inputMint mismatch: expected ${expected.inputMint}, got ${parsed.data.inputMint}`,
        502,
        false,
      );
    }
    if (parsed.data.outputMint !== expected.outputMint) {
      throw new JupiterClientError(
        'UPSTREAM_ERROR',
        `Jupiter API response outputMint mismatch: expected ${expected.outputMint}, got ${parsed.data.outputMint}`,
        502,
        false,
      );
    }
    if (parsed.data.inAmount !== expected.inAmount) {
      throw new JupiterClientError(
        'UPSTREAM_ERROR',
        `Jupiter API response inAmount mismatch: expected ${expected.inAmount}, got ${parsed.data.inAmount}`,
        502,
        false,
      );
    }
  }
  return parsed.data;
}

export function parsePriceImpactPct(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  const value = typeof raw === 'number' ? raw : Number.parseFloat(raw);
  if (!Number.isFinite(value)) {
    return null;
  }
  return Number((Math.abs(value) * 100).toFixed(6));
}

export async function buildJupiterSwap(
  params: BuildJupiterSwapParams,
): Promise<JupiterSwapBuildResponse> {
  const validated = BuildParamsSchema.safeParse(params);
  if (!validated.success) {
    throw new JupiterClientError('INVALID_PARAMS', 'Invalid Jupiter swap build parameters', 400, false);
  }

  const input = validated.data;
  const url = new URL(JUPITER_SWAP_BUILD_URL);
  url.searchParams.set('taker', input.taker);
  url.searchParams.set('inputMint', input.inputMint);
  url.searchParams.set('outputMint', input.outputMint);
  url.searchParams.set('amount', input.amount);
  url.searchParams.set('slippageBps', String(input.slippageBps));
  url.searchParams.set('maxBytes', String(input.maxBytes));
  url.searchParams.set('maxAccounts', String(input.maxAccounts));
  url.searchParams.set('transactionVersion', String(input.transactionVersion));

  const apiKey = process.env.JUPITER_API_KEY?.trim();
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (apiKey && apiKey.length > 0) {
    headers['x-api-key'] = apiKey;
  }

  const maxAttempts = 3;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const response = await fetch(url.toString(), {
      method: 'GET',
      headers,
      cache: 'no-store',
    });

    if (response.status === 429) {
      if (attempt < maxAttempts - 1) {
        await sleep(1200 * (attempt + 1));
        continue;
      }
      throw new JupiterClientError('RATE_LIMITED', 'Jupiter API rate limit exceeded', 429, true);
    }

    if (response.status >= 500) {
      if (attempt < maxAttempts - 1) {
        await sleep(750 * (attempt + 1));
        continue;
      }
      throw new JupiterClientError(
        'UPSTREAM_ERROR',
        `Jupiter API returned upstream status ${response.status}`,
        502,
        true,
      );
    }

    const bodyText = await response.text();
    let jsonBody: unknown;
    try {
      jsonBody = JSON.parse(bodyText);
    } catch {
      throw new JupiterClientError(
        'UPSTREAM_ERROR',
        `Jupiter API returned non-JSON response (${response.status})`,
        502,
        false,
      );
    }

    if (!response.ok) {
      const errObj =
        typeof jsonBody === 'object' && jsonBody !== null
          ? (jsonBody as Record<string, unknown>)
          : {};
      const errMessage =
        typeof errObj.error === 'string'
          ? errObj.error
          : typeof errObj.message === 'string'
            ? errObj.message
            : `Jupiter swap build failed (${response.status})`;
      const noRoute =
        response.status === 400 ||
        response.status === 404 ||
        /route|liquidity|amount|insufficient/i.test(errMessage);
      throw new JupiterClientError(
        noRoute ? 'NO_ROUTE' : 'UPSTREAM_ERROR',
        errMessage.slice(0, 180),
        noRoute ? 400 : 502,
        false,
      );
    }

    return validateJupiterSwapResponse(jsonBody, {
      inputMint: input.inputMint,
      outputMint: input.outputMint,
      inAmount: input.amount,
    });
  }

  throw new JupiterClientError('UPSTREAM_ERROR', 'Jupiter API request exhausted retries', 502, true);
}
