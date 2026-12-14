import 'server-only';

import { address, createSolanaRpc } from '@solana/kit';
import { z } from 'zod';
import {
  COINGECKO_ATTRIBUTION,
  PINNED_XSTOCKS,
  UpstreamRateLimitError,
  fetchTokensMulti,
  fetchWalletBalances,
  fetchWalletPnl,
  sanitizeUntrustedText,
} from '@/lib/coingecko/client';
import type {
  TokenHolding,
  TokenProgramKind,
  WalletPnlSummary,
  WalletSnapshot,
} from '@/lib/sweep/types';

export const SPL_TOKEN_PROGRAM_ID =
  'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' as const;
export const TOKEN_2022_PROGRAM_ID =
  'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb' as const;
export const NATIVE_WSOL_MINT =
  'So11111111111111111111111111111111111111112' as const;

const RPC_MULTI_ACCOUNTS_CHUNK = 100;
const SNAPSHOT_CACHE_TTL_MS = 20_000;
const XSTOCK_MINT_CACHE_TTL_MS = 30_000;
const MAX_SNAPSHOT_CACHE_ENTRIES = 50;
const PINNED_XSTOCK_MINTS: ReadonlySet<string> = new Set(
  PINNED_XSTOCKS.map((target) => target.mint),
);

export class RpcUpstreamError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RpcUpstreamError';
  }
}

export interface XstockMintState {
  mint: string;
  scaledUiMultiplier: string;
  paused: boolean;
}

interface ParsedTokenAccountData {
  tokenAccount: string;
  mint: string;
  program: TokenProgramKind;
  programId: string;
  decimals: number;
  balanceRaw: string;
  balanceUi: string;
  rentLamports: number;
  isFrozen: boolean;
  isNativeWrappedSol: boolean;
  hasDelegate: boolean;
  hasCustomCloseAuthority: boolean;
  hasWithheldTransferFee: boolean;
}

interface ParsedMintState {
  supplyRaw: string | null;
  decimals: number | null;
  hasPermanentDelegate: boolean;
  hasTransferHook: boolean;
  scaledUiMultiplier: string | null;
  paused: boolean;
  name: string | null;
  symbol: string | null;
}

interface CachedSnapshotEntry {
  snapshot: WalletSnapshot;
  expiresAt: number;
}

interface CachedXstockStatesEntry {
  states: Map<string, XstockMintState>;
  expiresAt: number;
}

const snapshotCache = new Map<string, CachedSnapshotEntry>();
let xstockStatesCache: CachedXstockStatesEntry | null = null;

const ExtensionEntrySchema = z.object({
  extension: z.string(),
  state: z.record(z.string(), z.unknown()).optional(),
});

const TokenAccountParsedInfoSchema = z.object({
  mint: z.string(),
  owner: z.string(),
  state: z.string(),
  isNative: z.boolean(),
  delegate: z.string().nullish(),
  closeAuthority: z.string().nullish(),
  tokenAmount: z.object({
    amount: z.string(),
    decimals: z.number(),
    uiAmountString: z.string().nullish(),
  }),
  extensions: z.array(ExtensionEntrySchema).optional(),
});

const MintParsedInfoSchema = z.object({
  decimals: z.number(),
  supply: z.string(),
  freezeAuthority: z.string().nullish(),
  mintAuthority: z.string().nullish(),
  isInitialized: z.boolean(),
  extensions: z.array(ExtensionEntrySchema).optional(),
});

function createRpcClient() {
  const rpcUrl = process.env.SOLANA_RPC_URL?.trim();
  if (!rpcUrl) {
    throw new RpcUpstreamError('Solana RPC endpoint is not configured.');
  }
  return createSolanaRpc(rpcUrl);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isRpcRateLimitError(error: unknown): boolean {
  if (error instanceof UpstreamRateLimitError) {
    return true;
  }
  if (error instanceof Error) {
    const lower = error.message.toLowerCase();
    if (
      lower.includes('429') ||
      lower.includes('too many requests') ||
      lower.includes('rate limit')
    ) {
      return true;
    }
  }
  if (isRecord(error)) {
    const status = error.status ?? error.statusCode;
    if (status === 429) {
      return true;
    }
    const context = error.context;
    if (isRecord(context)) {
      const ctxStatus = context.statusCode ?? context.status;
      if (ctxStatus === 429) {
        return true;
      }
      if (
        typeof context.code === 'number' &&
        (context.code === 429 || context.code === -32005)
      ) {
        return true;
      }
    }
  }
  return false;
}

function formatTokenAmountFallback(raw: string, decimals: number): string {
  if (decimals <= 0) {
    return raw;
  }
  const padded = raw.padStart(decimals + 1, '0');
  const splitIdx = padded.length - decimals;
  const whole = padded.slice(0, splitIdx);
  const fraction = padded.slice(splitIdx).replace(/0+$/, '');
  return fraction.length > 0 ? `${whole}.${fraction}` : whole;
}

function parsePositiveBigIntFlag(value: unknown): boolean {
  if (typeof value === 'bigint') {
    return value > 0n;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0;
  }
  if (typeof value === 'string' && /^\d+$/.test(value)) {
    return BigInt(value) > 0n;
  }
  return false;
}

function parseTokenAccountItem(
  pubkey: string,
  lamports: bigint,
  data: unknown,
  program: TokenProgramKind,
  programId: string,
  walletAddress: string,
): ParsedTokenAccountData | null {
  if (!isRecord(data) || !('parsed' in data)) {
    return null;
  }
  const parsedValue = data.parsed;
  if (!isRecord(parsedValue) || parsedValue.type !== 'account') {
    return null;
  }
  const parsed = TokenAccountParsedInfoSchema.safeParse(parsedValue.info);
  if (!parsed.success) {
    return null;
  }

  const info = parsed.data;
  const balanceRaw = info.tokenAmount.amount;
  const decimals = info.tokenAmount.decimals;
  const balanceUi =
    typeof info.tokenAmount.uiAmountString === 'string' &&
    info.tokenAmount.uiAmountString.length > 0
      ? info.tokenAmount.uiAmountString
      : formatTokenAmountFallback(balanceRaw, decimals);

  let hasWithheldTransferFee = false;
  if (info.extensions) {
    for (const ext of info.extensions) {
      if (ext.extension === 'transferFeeAmount' && ext.state) {
        if (parsePositiveBigIntFlag(ext.state.withheldAmount)) {
          hasWithheldTransferFee = true;
        }
      }
    }
  }

  const closeAuth = info.closeAuthority ?? null;
  const hasCustomCloseAuthority = Boolean(
    closeAuth && closeAuth !== walletAddress,
  );

  return {
    tokenAccount: pubkey,
    mint: info.mint,
    program,
    programId,
    decimals,
    balanceRaw,
    balanceUi,
    rentLamports: Number(lamports),
    isFrozen: info.state === 'frozen',
    isNativeWrappedSol: info.isNative || info.mint === NATIVE_WSOL_MINT,
    hasDelegate: Boolean(info.delegate),
    hasCustomCloseAuthority,
    hasWithheldTransferFee,
  };
}

function parseUnixTimestampBigInt(value: unknown): bigint | null {
  if (typeof value === 'bigint') {
    return value;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return BigInt(Math.trunc(value));
  }
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) {
    return BigInt(value.trim());
  }
  return null;
}

function resolveScaledUiMultiplier(state: Record<string, unknown>): string | null {
  const current =
    typeof state.multiplier === 'string' && state.multiplier.length > 0
      ? state.multiplier
      : null;
  const next =
    typeof state.newMultiplier === 'string' && state.newMultiplier.length > 0
      ? state.newMultiplier
      : null;
  const effectiveTs = parseUnixTimestampBigInt(state.newMultiplierEffectiveTimestamp);
  const nowSec = BigInt(Math.floor(Date.now() / 1000));

  if (next && effectiveTs !== null && effectiveTs > 0n && nowSec >= effectiveTs) {
    return next;
  }
  return current;
}

function parseMintAccountData(data: unknown): ParsedMintState | null {
  if (!isRecord(data) || !('parsed' in data)) {
    return null;
  }
  const parsedValue = data.parsed;
  if (!isRecord(parsedValue) || parsedValue.type !== 'mint') {
    return null;
  }
  const parsed = MintParsedInfoSchema.safeParse(parsedValue.info);
  if (!parsed.success) {
    return null;
  }

  const info = parsed.data;
  let hasPermanentDelegate = false;
  let hasTransferHook = false;
  let scaledUiMultiplier: string | null = null;
  let paused = false;
  let name: string | null = null;
  let symbol: string | null = null;

  if (info.extensions) {
    for (const ext of info.extensions) {
      const state = ext.state;
      if (!state) {
        continue;
      }
      if (ext.extension === 'permanentDelegate') {
        if (typeof state.delegate === 'string' && state.delegate.length > 0) {
          hasPermanentDelegate = true;
        }
      } else if (ext.extension === 'transferHook') {
        if (typeof state.programId === 'string' && state.programId.length > 0) {
          hasTransferHook = true;
        }
      } else if (ext.extension === 'scaledUiAmountConfig') {
        scaledUiMultiplier = resolveScaledUiMultiplier(state);
      } else if (ext.extension === 'pausableConfig') {
        if (state.paused === true) {
          paused = true;
        }
      } else if (ext.extension === 'tokenMetadata') {
        name = sanitizeUntrustedText(
          typeof state.name === 'string' ? state.name : null,
          40,
        );
        symbol = sanitizeUntrustedText(
          typeof state.symbol === 'string' ? state.symbol : null,
          12,
        );
      }
    }
  }

  return {
    supplyRaw: info.supply,
    decimals: info.decimals,
    hasPermanentDelegate,
    hasTransferHook,
    scaledUiMultiplier,
    paused,
    name,
    symbol,
  };
}

async function fetchMintStates(
  rpc: ReturnType<typeof createRpcClient>,
  mints: string[],
): Promise<Map<string, ParsedMintState>> {
  const uniqueMints = Array.from(new Set(mints));
  const result = new Map<string, ParsedMintState>();

  for (let i = 0; i < uniqueMints.length; i += RPC_MULTI_ACCOUNTS_CHUNK) {
    const chunk = uniqueMints.slice(i, i + RPC_MULTI_ACCOUNTS_CHUNK);
    const chunkAddresses = chunk.map((mint) => address(mint));
    const response = await rpc
      .getMultipleAccounts(chunkAddresses, {
        encoding: 'jsonParsed',
        commitment: 'confirmed',
      })
      .send();

    response.value.forEach((account, index) => {
      const mint = chunk[index];
      if (!mint || !account) {
        return;
      }
      const parsed = parseMintAccountData(account.data);
      if (parsed) {
        result.set(mint, parsed);
      }
    });
  }

  return result;
}

function buildFallbackPnlSummary(
  holdings: TokenHolding[],
  pricesAvailable: boolean,
): WalletPnlSummary {
  if (!pricesAvailable) {
    return {
      mode: 'unavailable',
      totalRealizedPnlUsd: null,
      totalUnrealizedPnlUsd: null,
      graveyardEstimatedLossUsd: null,
      note: 'Wallet PnL and token prices were temporarily unavailable during scan.',
    };
  }

  let dustValueSum = 0;
  let pricedDustCount = 0;
  let unpricedCount = 0;

  for (const holding of holdings) {
    if (
      holding.balanceRaw === '0' ||
      holding.isNativeWrappedSol ||
      PINNED_XSTOCK_MINTS.has(holding.mint)
    ) {
      continue;
    }
    if (holding.valueUsd !== null && holding.valueUsd > 0 && holding.valueUsd <= 5) {
      dustValueSum += holding.valueUsd;
      pricedDustCount += 1;
    } else if (holding.priceUsd === null || holding.priceUsd === 0) {
      unpricedCount += 1;
    }
  }

  return {
    mode: 'graveyard_estimate',
    totalRealizedPnlUsd: null,
    totalUnrealizedPnlUsd: null,
    graveyardEstimatedLossUsd: null,
    note: `Current graveyard holdings valuation is $${dustValueSum.toFixed(2)} across ${pricedDustCount} priced dust token(s) and ${unpricedCount} unpriced or zero-price token(s).`,
  };
}

export async function fetchXstockMintStates(): Promise<Map<string, XstockMintState>> {
  const now = Date.now();
  if (xstockStatesCache && now < xstockStatesCache.expiresAt) {
    return xstockStatesCache.states;
  }

  let rpc: ReturnType<typeof createRpcClient>;
  try {
    rpc = createRpcClient();
    const mintAddresses = PINNED_XSTOCKS.map((target) => target.mint);
    const parsedMap = await fetchMintStates(rpc, mintAddresses);

    const states = new Map<string, XstockMintState>();
    for (const target of PINNED_XSTOCKS) {
      const parsed = parsedMap.get(target.mint);
      states.set(target.mint, {
        mint: target.mint,
        scaledUiMultiplier: parsed?.scaledUiMultiplier ?? '1',
        paused: parsed?.paused ?? false,
      });
    }

    xstockStatesCache = {
      states,
      expiresAt: Date.now() + XSTOCK_MINT_CACHE_TTL_MS,
    };

    return states;
  } catch (error) {
    if (isRpcRateLimitError(error)) {
      throw new UpstreamRateLimitError(
        'Solana RPC rate limit reached while fetching xStock mint state.',
      );
    }
    if (error instanceof RpcUpstreamError) {
      throw error;
    }
    throw new RpcUpstreamError('Failed to fetch xStock mint state from Solana RPC.');
  }
}

export async function scanWallet(
  walletAddress: string,
  options?: { includePnl?: boolean },
): Promise<WalletSnapshot> {
  const normalizedAddress = address(walletAddress.trim());
  const includePnl = options?.includePnl ?? false;
  const cacheKey = `${normalizedAddress}:${includePnl ? '1' : '0'}`;
  const now = Date.now();

  const cached = snapshotCache.get(cacheKey);
  if (cached && now < cached.expiresAt) {
    return cached.snapshot;
  }

  const rpc = createRpcClient();

  let solBalanceLamports = 0;
  const parsedAccounts: ParsedTokenAccountData[] = [];

  try {
    const [balanceRes, splRes, token2022Res] = await Promise.all([
      rpc.getBalance(normalizedAddress, { commitment: 'confirmed' }).send(),
      rpc
        .getTokenAccountsByOwner(
          normalizedAddress,
          { programId: address(SPL_TOKEN_PROGRAM_ID) },
          { encoding: 'jsonParsed', commitment: 'confirmed' },
        )
        .send(),
      rpc
        .getTokenAccountsByOwner(
          normalizedAddress,
          { programId: address(TOKEN_2022_PROGRAM_ID) },
          { encoding: 'jsonParsed', commitment: 'confirmed' },
        )
        .send(),
    ]);

    solBalanceLamports = Number(balanceRes.value);

    for (const entry of splRes.value) {
      const parsed = parseTokenAccountItem(
        entry.pubkey,
        entry.account.lamports,
        entry.account.data,
        'spl-token',
        SPL_TOKEN_PROGRAM_ID,
        normalizedAddress,
      );
      if (parsed) {
        parsedAccounts.push(parsed);
      }
    }

    for (const entry of token2022Res.value) {
      const parsed = parseTokenAccountItem(
        entry.pubkey,
        entry.account.lamports,
        entry.account.data,
        'token-2022',
        TOKEN_2022_PROGRAM_ID,
        normalizedAddress,
      );
      if (parsed) {
        parsedAccounts.push(parsed);
      }
    }
  } catch (error) {
    if (isRpcRateLimitError(error)) {
      throw new UpstreamRateLimitError(
        'Solana RPC rate limit reached while reading wallet token accounts.',
      );
    }
    if (error instanceof RpcUpstreamError) {
      throw error;
    }
    throw new RpcUpstreamError('Failed to read wallet token accounts from Solana RPC.');
  }

  const uniqueMints = Array.from(
    new Set(parsedAccounts.map((account) => account.mint)),
  );

  let mintStates = new Map<string, ParsedMintState>();
  if (uniqueMints.length > 0) {
    try {
      mintStates = await fetchMintStates(rpc, uniqueMints);
    } catch (error) {
      if (isRpcRateLimitError(error)) {
        throw new UpstreamRateLimitError(
          'Solana RPC rate limit reached while reading mint metadata.',
        );
      }
      throw new RpcUpstreamError('Failed to read mint metadata from Solana RPC.');
    }
  }

  const [cgResult, walletBalancesResult, walletPnlResult] = await Promise.all([
    fetchTokensMulti(uniqueMints),
    fetchWalletBalances(normalizedAddress),
    includePnl
      ? fetchWalletPnl(normalizedAddress)
      : Promise.resolve({ pnlSummary: null, ok: false, rateLimited: false }),
  ]);

  const holdings: TokenHolding[] = parsedAccounts.map((account) => {
    const mintState = mintStates.get(account.mint);
    const market = cgResult.tokens.get(account.mint);
    const walletBalance = walletBalancesResult.balances.get(account.mint);

    const mintSupplyRaw = mintState?.supplyRaw ?? null;
    const isNftLike = account.decimals === 0 && mintSupplyRaw === '1';

    const priceUsd = market?.priceUsd ?? walletBalance?.priceUsd ?? null;
    let valueUsd: number | null = null;
    if (priceUsd !== null) {
      const numericUi = Number(account.balanceUi);
      if (account.balanceRaw === '0') {
        valueUsd = 0;
      } else if (Number.isFinite(numericUi)) {
        valueUsd = numericUi * priceUsd;
      }
    }

    const totalReserveInUsd =
      market?.totalReserveInUsd !== null && market?.totalReserveInUsd !== undefined
        ? market.totalReserveInUsd
        : (walletBalance?.totalReserveInUsd ?? null);
    const coingeckoCoinId =
      market?.coingeckoCoinId ?? walletBalance?.coingeckoCoinId ?? null;
    const priceSource =
      market && market.priceSource !== 'none'
        ? market.priceSource
        : (walletBalance?.priceSource ?? 'none');

    const name = market?.name ?? walletBalance?.name ?? mintState?.name ?? null;
    const symbol =
      market?.symbol ?? walletBalance?.symbol ?? mintState?.symbol ?? null;

    return {
      tokenAccount: account.tokenAccount,
      mint: account.mint,
      program: account.program,
      programId: account.programId,
      decimals: account.decimals,
      balanceRaw: account.balanceRaw,
      balanceUi: account.balanceUi,
      scaledUiMultiplier: mintState?.scaledUiMultiplier ?? null,
      name,
      symbol,
      logoUri: market?.logoUri ?? null,
      rentLamports: account.rentLamports,
      isFrozen: account.isFrozen,
      isNativeWrappedSol: account.isNativeWrappedSol,
      isNftLike,
      hasDelegate: account.hasDelegate,
      hasCustomCloseAuthority: account.hasCustomCloseAuthority,
      hasPermanentDelegate: mintState?.hasPermanentDelegate ?? false,
      hasWithheldTransferFee: account.hasWithheldTransferFee,
      hasTransferHook: mintState?.hasTransferHook ?? false,
      mintSupplyRaw,
      coingeckoCoinId,
      priceUsd,
      valueUsd,
      totalReserveInUsd,
      priceSource,
    };
  });

  const warnings = [...cgResult.warnings];
  const livePnl = walletPnlResult.pnlSummary;
  const resolvedTier =
    cgResult.tier === 'paid' || walletBalancesResult.ok || walletPnlResult.ok
      ? 'paid'
      : cgResult.tier;
  const resolvedPricesSource =
    cgResult.pricesSource !== 'none'
      ? cgResult.pricesSource
      : walletBalancesResult.ok
        ? 'coingecko_balances'
        : 'none';

  const snapshot: WalletSnapshot = {
    walletAddress: normalizedAddress,
    cluster: 'mainnet-beta',
    scannedAt: new Date().toISOString(),
    solBalanceLamports,
    holdings,
    coingeckoTier: resolvedTier,
    dataSources: {
      holdings: 'solana_rpc',
      prices: resolvedPricesSource,
      pnl: livePnl ? 'coingecko_pnl' : 'computed_fallback',
      rwa: 'coingecko_rwa_markets',
    },
    pnlSummary:
      livePnl ??
      buildFallbackPnlSummary(holdings, resolvedPricesSource !== 'none'),
    warnings: Array.from(new Set(warnings)),
    attribution: COINGECKO_ATTRIBUTION,
  };

  if (snapshotCache.size >= MAX_SNAPSHOT_CACHE_ENTRIES) {
    const oldestKey = snapshotCache.keys().next().value;
    if (oldestKey !== undefined) {
      snapshotCache.delete(oldestKey);
    }
  }
  snapshotCache.set(cacheKey, {
    snapshot,
    expiresAt: Date.now() + SNAPSHOT_CACHE_TTL_MS,
  });

  return snapshot;
}
