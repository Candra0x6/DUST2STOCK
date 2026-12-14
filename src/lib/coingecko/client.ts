import 'server-only';

import { z } from 'zod';
import type {
  CoingeckoTier,
  PriceSource,
  TargetStockSymbol,
  WalletDataSources,
  WalletPnlSummary,
} from '@/lib/sweep/types';

export interface PinnedXstockConfig {
  symbol: TargetStockSymbol;
  name: string;
  issuer: 'Backed';
  mint: string;
  decimals: 8;
  tokenProgram: 'token-2022';
  coingeckoCoinId: string;
  coingeckoRwaId: string;
  isDefault: boolean;
  liquidityNote: string | null;
}

export const PINNED_XSTOCKS: readonly PinnedXstockConfig[] = [
  {
    symbol: 'SPYx',
    name: 'SP500 xStock',
    issuer: 'Backed',
    mint: 'XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W',
    decimals: 8,
    tokenProgram: 'token-2022',
    coingeckoCoinId: 'sp500-xstock',
    coingeckoRwaId: 'spdr-s-p-500-etf-trust',
    isDefault: true,
    liquidityNote: null,
  },
  {
    symbol: 'GLDx',
    name: 'Gold xStock',
    issuer: 'Backed',
    mint: 'Xsv9hRk1z5ystj9MhnA7Lq4vjSsLwzL2nxrwmwtD3re',
    decimals: 8,
    tokenProgram: 'token-2022',
    coingeckoCoinId: 'gold-xstock',
    coingeckoRwaId: 'spdr-gold-shares',
    isDefault: false,
    liquidityNote:
      'Thin Solana DEX liquidity. Large swaps may incur high price impact; warnings trigger above 1.5% and automatic inclusion blocks above 5.0%.',
  },
  {
    symbol: 'NVDAx',
    name: 'NVIDIA xStock',
    issuer: 'Backed',
    mint: 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh',
    decimals: 8,
    tokenProgram: 'token-2022',
    coingeckoCoinId: 'nvidia-xstock',
    coingeckoRwaId: 'nvidia',
    isDefault: false,
    liquidityNote: null,
  },
];

export const COINGECKO_ATTRIBUTION = 'Data by Coingecko API' as const;
export const BACKED_RWA_DISCLAIMER =
  'Issued by Backed. Tokenized tracker certificate, not a bank deposit. Not available to US persons. Not investment advice.';

const COINGECKO_PRO_BASE = 'https://pro-api.coingecko.com/api/v3';
const TOKENS_MULTI_BATCH_SIZE = 50;
const TOKEN_CACHE_TTL_MS = 60_000;
const RWA_CACHE_TTL_MS = 60_000;
const WALLET_CACHE_TTL_MS = 20_000;
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_TOKEN_CACHE_ENTRIES = 2000;
const MAX_WALLET_CACHE_ENTRIES = 100;

export class UpstreamRateLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UpstreamRateLimitError';
  }
}

export interface TokenMarketData {
  mint: string;
  name: string | null;
  symbol: string | null;
  logoUri: string | null;
  coingeckoCoinId: string | null;
  priceUsd: number | null;
  totalReserveInUsd: number | null;
  marketCapUsd: number | null;
  priceSource: PriceSource;
}

export interface FetchTokensMultiResult {
  tokens: Map<string, TokenMarketData>;
  tier: CoingeckoTier;
  pricesSource: WalletDataSources['prices'];
  warnings: string[];
  rateLimited: boolean;
}

export interface FetchWalletBalancesResult {
  balances: Map<string, TokenMarketData>;
  ok: boolean;
  rateLimited: boolean;
}

export interface FetchWalletPnlResult {
  pnlSummary: WalletPnlSummary | null;
  ok: boolean;
  rateLimited: boolean;
}

export interface RwaMarketQuote {
  config: PinnedXstockConfig;
  priceUsd: number | null;
  priceChange24hPct: number | null;
  marketCapUsd: number | null;
  totalReserveInUsd: number | null;
  priceSource:
    | 'coingecko_rwa_markets'
    | 'coingecko_onchain_tokens'
    | 'geckoterminal_public'
    | 'unavailable';
}

interface CachedTokenEntry {
  data: TokenMarketData;
  expiresAt: number;
}

interface CachedRwaEntry {
  quotes: RwaMarketQuote[];
  expiresAt: number;
}

interface CachedWalletPnlEntry {
  summary: WalletPnlSummary;
  expiresAt: number;
}

const tokenCache = new Map<string, CachedTokenEntry>();
const walletPnlCache = new Map<string, CachedWalletPnlEntry>();
let rwaCache: CachedRwaEntry | null = null;

const TokenMultiItemSchema = z.object({
  id: z.string().optional(),
  type: z.string().optional(),
  attributes: z.object({
    address: z.string(),
    name: z.string().nullish(),
    symbol: z.string().nullish(),
    image_url: z.string().nullish(),
    coingecko_coin_id: z.string().nullish(),
    price_usd: z.union([z.string(), z.number()]).nullish(),
    total_reserve_in_usd: z.union([z.string(), z.number()]).nullish(),
    market_cap_usd: z.union([z.string(), z.number()]).nullish(),
    volume_usd: z
      .object({
        h24: z.union([z.string(), z.number()]).nullish(),
      })
      .nullish(),
  }),
});

const TokensMultiResponseSchema = z.object({
  data: z.array(TokenMultiItemSchema),
});

const SimplePriceEntrySchema = z.object({
  usd: z.number().nullish(),
  usd_market_cap: z.number().nullish(),
  usd_24h_vol: z.number().nullish(),
  usd_24h_change: z.number().nullish(),
});

const SimplePriceResponseSchema = z.record(z.string(), SimplePriceEntrySchema);

const RwaMarketItemSchema = z.object({
  id: z.string(),
  symbol: z.string().nullish(),
  name: z.string().nullish(),
  tokenized_market_data: z
    .object({
      current_price: z.number().nullish(),
      market_cap: z.number().nullish(),
      total_volume: z.number().nullish(),
      price_change_percentage_24h: z.number().nullish(),
    })
    .nullish(),
});

const RwaMarketsResponseSchema = z.array(RwaMarketItemSchema);

const WalletBalanceItemSchema = z.object({
  network: z.string().optional(),
  address: z.string(),
  token_type: z.string().optional(),
  name: z.string().nullish(),
  symbol: z.string().nullish(),
  coingecko_coin_id: z.string().nullish(),
  price_usd: z.union([z.string(), z.number()]).nullish(),
  total_reserve_in_usd: z.union([z.string(), z.number()]).nullish(),
});

const WalletBalancesResponseSchema = z.object({
  data: z.object({
    attributes: z.object({
      balances: z.array(WalletBalanceItemSchema).default([]),
    }),
  }),
});

const WalletPnlTokenStatSchema = z.object({
  network: z.string().optional(),
  address: z.string().optional(),
  realized_pnl_usd: z.union([z.string(), z.number()]).nullish(),
  unrealized_pnl_usd: z.union([z.string(), z.number()]).nullish(),
});

const WalletPnlResponseSchema = z.object({
  data: z.object({
    attributes: z.object({
      total_realized_pnl_usd: z.union([z.string(), z.number()]).nullish(),
      total_unrealized_pnl_usd: z.union([z.string(), z.number()]).nullish(),
      total_tokens: z.number().nullish(),
      token_stats: z.array(WalletPnlTokenStatSchema).optional(),
    }),
  }),
});

export function sanitizeUntrustedText(
  value: string | null | undefined,
  maxLength: number,
): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const cleaned = value
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length === 0) {
    return null;
  }
  return cleaned.slice(0, maxLength);
}

export function sanitizeLogoUri(value: string | null | undefined): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed.startsWith('https://') || trimmed.length > 512) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function parseFiniteNumber(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num < 0) {
    return null;
  }
  return num;
}

function parseSignedFiniteNumber(
  value: string | number | null | undefined,
): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) {
    return null;
  }
  return num;
}

function getCoingeckoApiKey(): string | null {
  const key = process.env.COINGECKO_API_KEY?.trim();
  return key && key.length > 0 ? key : null;
}

function getProHeaders(apiKey: string): Record<string, string> {
  return {
    accept: 'application/json',
    'x-cg-pro-api-key': apiKey,
  };
}

function setCachedToken(mint: string, data: TokenMarketData, now: number): void {
  if (tokenCache.size >= MAX_TOKEN_CACHE_ENTRIES) {
    const oldestKey = tokenCache.keys().next().value;
    if (oldestKey !== undefined) {
      tokenCache.delete(oldestKey);
    }
  }
  tokenCache.set(mint, {
    data,
    expiresAt: now + TOKEN_CACHE_TTL_MS,
  });
}

function makeUnverifiedToken(mint: string): TokenMarketData {
  return {
    mint,
    name: null,
    symbol: null,
    logoUri: null,
    coingeckoCoinId: null,
    priceUsd: null,
    totalReserveInUsd: null,
    marketCapUsd: null,
    priceSource: 'none',
  };
}

function makeOmittedVerifiedToken(mint: string): TokenMarketData {
  return {
    mint,
    name: null,
    symbol: null,
    logoUri: null,
    coingeckoCoinId: null,
    priceUsd: null,
    totalReserveInUsd: 0,
    marketCapUsd: null,
    priceSource: 'coingecko_onchain_tokens',
  };
}

async function fetchTokensMultiBatchFromPro(
  batch: string[],
  apiKey: string,
): Promise<{
  ok: boolean;
  status: number;
  records: Map<string, TokenMarketData>;
}> {
  const encodedAddresses = encodeURIComponent(batch.join(','));
  const url = `${COINGECKO_PRO_BASE}/onchain/networks/solana/tokens/multi/${encodedAddresses}`;

  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: getProHeaders(apiKey),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: 'no-store',
    });

    if (response.status !== 200) {
      return {
        ok: false,
        status: response.status,
        records: new Map(),
      };
    }

    const json: unknown = await response.json();
    const parsed = TokensMultiResponseSchema.safeParse(json);
    if (!parsed.success) {
      return {
        ok: false,
        status: 502,
        records: new Map(),
      };
    }

    const records = new Map<string, TokenMarketData>();
    for (const item of parsed.data.data) {
      const attrs = item.attributes;
      records.set(attrs.address, {
        mint: attrs.address,
        name: sanitizeUntrustedText(attrs.name, 40),
        symbol: sanitizeUntrustedText(attrs.symbol, 12),
        logoUri: sanitizeLogoUri(attrs.image_url),
        coingeckoCoinId:
          typeof attrs.coingecko_coin_id === 'string' &&
          attrs.coingecko_coin_id.trim().length > 0
            ? attrs.coingecko_coin_id.trim()
            : null,
        priceUsd: parseFiniteNumber(attrs.price_usd),
        totalReserveInUsd: parseFiniteNumber(attrs.total_reserve_in_usd),
        marketCapUsd: parseFiniteNumber(attrs.market_cap_usd),
        priceSource: 'coingecko_onchain_tokens',
      });
    }

    for (const mint of batch) {
      if (!records.has(mint)) {
        records.set(mint, makeOmittedVerifiedToken(mint));
      }
    }

    return {
      ok: true,
      status: 200,
      records,
    };
  } catch {
    return {
      ok: false,
      status: 502,
      records: new Map(),
    };
  }
}

export async function fetchTokensMulti(
  mints: string[],
): Promise<FetchTokensMultiResult> {
  const uniqueMints = Array.from(
    new Set(mints.map((m) => m.trim()).filter((m) => m.length > 0)),
  );
  const tokens = new Map<string, TokenMarketData>();
  const now = Date.now();
  const uncached: string[] = [];

  let usedCoingecko = false;
  let hadFailure = false;
  let rateLimited = false;
  const warnings: string[] = [];

  for (const mint of uniqueMints) {
    const cached = tokenCache.get(mint);
    if (cached && now < cached.expiresAt) {
      tokens.set(mint, cached.data);
      if (cached.data.priceSource === 'coingecko_onchain_tokens') {
        usedCoingecko = true;
      }
    } else {
      uncached.push(mint);
    }
  }

  const apiKey = getCoingeckoApiKey();

  if (!apiKey) {
    if (uncached.length > 0) {
      hadFailure = true;
      warnings.push(
        'COINGECKO_API_KEY is not configured; affected tokens are held in unknown_protected.',
      );
      for (const mint of uncached) {
        tokens.set(mint, makeUnverifiedToken(mint));
      }
    }
  } else {
    for (let i = 0; i < uncached.length; i += TOKENS_MULTI_BATCH_SIZE) {
      const batch = uncached.slice(i, i + TOKENS_MULTI_BATCH_SIZE);

      if (rateLimited) {
        hadFailure = true;
        for (const mint of batch) {
          tokens.set(mint, makeUnverifiedToken(mint));
        }
        continue;
      }

      const cgResult = await fetchTokensMultiBatchFromPro(batch, apiKey);
      if (cgResult.ok) {
        usedCoingecko = true;
        const cacheNow = Date.now();
        for (const mint of batch) {
          const entry =
            cgResult.records.get(mint) ?? makeOmittedVerifiedToken(mint);
          tokens.set(mint, entry);
          setCachedToken(mint, entry, cacheNow);
        }
      } else if (cgResult.status === 429) {
        rateLimited = true;
        hadFailure = true;
        warnings.push(
          'CoinGecko Pro API rate limit reached (HTTP 429); affected tokens are held in unknown_protected.',
        );
        for (const mint of batch) {
          tokens.set(mint, makeUnverifiedToken(mint));
        }
      } else {
        hadFailure = true;
        warnings.push(
          `CoinGecko Pro API tokens/multi returned HTTP ${cgResult.status}; affected tokens are held in unknown_protected.`,
        );
        for (const mint of batch) {
          tokens.set(mint, makeUnverifiedToken(mint));
        }
      }
    }
  }

  let tier: CoingeckoTier = 'unknown';
  let pricesSource: WalletDataSources['prices'] = 'none';
  if (usedCoingecko || (uniqueMints.length === 0 && apiKey)) {
    tier = 'paid';
    pricesSource = 'coingecko_tokens_multi';
  }

  if (hadFailure && warnings.length === 0) {
    warnings.push('Partial CoinGecko Pro market data failure during wallet scan.');
  }

  return {
    tokens,
    tier,
    pricesSource,
    warnings: Array.from(new Set(warnings)),
    rateLimited,
  };
}

export async function fetchWalletBalances(
  walletAddress: string,
): Promise<FetchWalletBalancesResult> {
  const apiKey = getCoingeckoApiKey();
  if (!apiKey) {
    return { balances: new Map(), ok: false, rateLimited: false };
  }

  const url = `${COINGECKO_PRO_BASE}/onchain/wallets/${encodeURIComponent(walletAddress)}/balances?networks=solana`;
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: getProHeaders(apiKey),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: 'no-store',
    });

    if (response.status === 429) {
      return { balances: new Map(), ok: false, rateLimited: true };
    }
    if (response.status !== 200) {
      return { balances: new Map(), ok: false, rateLimited: false };
    }

    const json: unknown = await response.json();
    const parsed = WalletBalancesResponseSchema.safeParse(json);
    if (!parsed.success) {
      return { balances: new Map(), ok: false, rateLimited: false };
    }

    const balances = new Map<string, TokenMarketData>();
    for (const item of parsed.data.data.attributes.balances) {
      if (item.token_type === 'native') {
        continue;
      }
      balances.set(item.address, {
        mint: item.address,
        name: sanitizeUntrustedText(item.name, 40),
        symbol: sanitizeUntrustedText(item.symbol, 12),
        logoUri: null,
        coingeckoCoinId:
          typeof item.coingecko_coin_id === 'string' &&
          item.coingecko_coin_id.trim().length > 0
            ? item.coingecko_coin_id.trim()
            : null,
        priceUsd: parseFiniteNumber(item.price_usd),
        totalReserveInUsd: parseFiniteNumber(item.total_reserve_in_usd),
        marketCapUsd: null,
        priceSource: 'coingecko_wallet_balances',
      });
    }

    return { balances, ok: true, rateLimited: false };
  } catch {
    return { balances: new Map(), ok: false, rateLimited: false };
  }
}

export async function fetchWalletPnl(
  walletAddress: string,
): Promise<FetchWalletPnlResult> {
  const now = Date.now();
  const cached = walletPnlCache.get(walletAddress);
  if (cached && now < cached.expiresAt) {
    return { pnlSummary: cached.summary, ok: true, rateLimited: false };
  }

  const apiKey = getCoingeckoApiKey();
  if (!apiKey) {
    return { pnlSummary: null, ok: false, rateLimited: false };
  }

  const url = `${COINGECKO_PRO_BASE}/onchain/wallets/${encodeURIComponent(walletAddress)}/pnl?networks=solana`;
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: getProHeaders(apiKey),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: 'no-store',
    });

    if (response.status === 429) {
      return { pnlSummary: null, ok: false, rateLimited: true };
    }
    if (response.status !== 200) {
      return { pnlSummary: null, ok: false, rateLimited: false };
    }

    const json: unknown = await response.json();
    const parsed = WalletPnlResponseSchema.safeParse(json);
    if (!parsed.success) {
      return { pnlSummary: null, ok: false, rateLimited: false };
    }

    const attrs = parsed.data.data.attributes;
    const realized = parseSignedFiniteNumber(attrs.total_realized_pnl_usd);
    const unrealized = parseSignedFiniteNumber(attrs.total_unrealized_pnl_usd);

    let negativeLossSum = 0;
    let hasLoss = false;
    for (const stat of attrs.token_stats ?? []) {
      const tokenUnrealized = parseSignedFiniteNumber(stat.unrealized_pnl_usd);
      if (tokenUnrealized !== null && tokenUnrealized < 0) {
        negativeLossSum += Math.abs(tokenUnrealized);
        hasLoss = true;
      }
    }

    const formatSigned = (val: number | null): string => {
      if (val === null) {
        return 'n/a';
      }
      const sign = val >= 0 ? '+' : '-';
      return `${sign}$${Math.abs(val).toFixed(2)}`;
    };

    const tokenCount = attrs.total_tokens ?? attrs.token_stats?.length ?? 0;
    const summary: WalletPnlSummary = {
      mode: 'coingecko_live',
      totalRealizedPnlUsd: realized,
      totalUnrealizedPnlUsd: unrealized,
      graveyardEstimatedLossUsd: hasLoss ? negativeLossSum : null,
      note: `Live CoinGecko Pro wallet PnL across ${tokenCount} Solana token(s): Realized ${formatSigned(realized)}, Unrealized ${formatSigned(unrealized)}.`,
    };

    if (walletPnlCache.size >= MAX_WALLET_CACHE_ENTRIES) {
      const oldestKey = walletPnlCache.keys().next().value;
      if (oldestKey !== undefined) {
        walletPnlCache.delete(oldestKey);
      }
    }
    walletPnlCache.set(walletAddress, {
      summary,
      expiresAt: Date.now() + WALLET_CACHE_TTL_MS,
    });

    return { pnlSummary: summary, ok: true, rateLimited: false };
  } catch {
    return { pnlSummary: null, ok: false, rateLimited: false };
  }
}

async function fetchSimpleXstockPrices(apiKey: string): Promise<{
  ok: boolean;
  status: number;
  data: Record<string, z.infer<typeof SimplePriceEntrySchema>>;
}> {
  const ids = PINNED_XSTOCKS.map((item) => item.coingeckoCoinId).join(',');
  const url =
    `${COINGECKO_PRO_BASE}/simple/price` +
    `?ids=${encodeURIComponent(ids)}` +
    '&vs_currencies=usd&include_24hr_change=true&include_market_cap=true&include_24hr_vol=true';

  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: getProHeaders(apiKey),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: 'no-store',
    });

    if (response.status !== 200) {
      return { ok: false, status: response.status, data: {} };
    }

    const json: unknown = await response.json();
    const parsed = SimplePriceResponseSchema.safeParse(json);
    if (!parsed.success) {
      return { ok: false, status: 502, data: {} };
    }

    return { ok: true, status: 200, data: parsed.data };
  } catch {
    return { ok: false, status: 502, data: {} };
  }
}

async function fetchCoingeckoRwaMarketsCatalog(apiKey: string): Promise<{
  ok: boolean;
  status: number;
  byId: Map<string, z.infer<typeof RwaMarketItemSchema>>;
}> {
  const url = `${COINGECKO_PRO_BASE}/rwas/markets?per_page=100&page=1`;
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: getProHeaders(apiKey),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: 'no-store',
    });

    if (response.status !== 200) {
      return { ok: false, status: response.status, byId: new Map() };
    }

    const json: unknown = await response.json();
    const parsed = RwaMarketsResponseSchema.safeParse(json);
    if (!parsed.success) {
      return { ok: false, status: 502, byId: new Map() };
    }

    const byId = new Map<string, z.infer<typeof RwaMarketItemSchema>>();
    for (const item of parsed.data) {
      byId.set(item.id, item);
    }

    return { ok: true, status: 200, byId };
  } catch {
    return { ok: false, status: 502, byId: new Map() };
  }
}

export async function fetchRwaMarkets(): Promise<RwaMarketQuote[]> {
  const now = Date.now();
  if (rwaCache && now < rwaCache.expiresAt) {
    return rwaCache.quotes;
  }

  const apiKey = getCoingeckoApiKey();
  if (!apiKey) {
    return PINNED_XSTOCKS.map((config) => ({
      config,
      priceUsd: null,
      priceChange24hPct: null,
      marketCapUsd: null,
      totalReserveInUsd: null,
      priceSource: 'unavailable',
    }));
  }

  const mints = PINNED_XSTOCKS.map((item) => item.mint);
  const [tokensResult, simpleResult, rwaCatalogResult] = await Promise.all([
    fetchTokensMulti(mints),
    fetchSimpleXstockPrices(apiKey),
    fetchCoingeckoRwaMarketsCatalog(apiKey),
  ]);

  const quotes: RwaMarketQuote[] = PINNED_XSTOCKS.map((config) => {
    const onchain = tokensResult.tokens.get(config.mint);
    const simple = simpleResult.data[config.coingeckoCoinId];
    const rwaMarket = rwaCatalogResult.byId.get(config.coingeckoRwaId);
    const rwaData = rwaMarket?.tokenized_market_data;

    const simplePrice =
      simple?.usd !== undefined &&
      simple.usd !== null &&
      Number.isFinite(simple.usd)
        ? simple.usd
        : null;
    const simpleChange =
      simple?.usd_24h_change !== undefined &&
      simple.usd_24h_change !== null &&
      Number.isFinite(simple.usd_24h_change)
        ? simple.usd_24h_change
        : null;
    const simpleMcap =
      simple?.usd_market_cap !== undefined &&
      simple.usd_market_cap !== null &&
      Number.isFinite(simple.usd_market_cap)
        ? simple.usd_market_cap
        : null;

    const rwaPrice =
      rwaData?.current_price !== undefined &&
      rwaData.current_price !== null &&
      Number.isFinite(rwaData.current_price)
        ? rwaData.current_price
        : null;
    const rwaChange =
      rwaData?.price_change_percentage_24h !== undefined &&
      rwaData.price_change_percentage_24h !== null &&
      Number.isFinite(rwaData.price_change_percentage_24h)
        ? rwaData.price_change_percentage_24h
        : null;
    const rwaMcap =
      rwaData?.market_cap !== undefined &&
      rwaData.market_cap !== null &&
      Number.isFinite(rwaData.market_cap)
        ? rwaData.market_cap
        : null;

    const priceUsd = simplePrice ?? rwaPrice ?? onchain?.priceUsd ?? null;
    const priceChange24hPct = simpleChange ?? rwaChange ?? null;
    const marketCapUsd = simpleMcap ?? rwaMcap ?? onchain?.marketCapUsd ?? null;
    const totalReserveInUsd = onchain?.totalReserveInUsd ?? null;

    let priceSource: RwaMarketQuote['priceSource'] = 'unavailable';
    if (priceUsd !== null) {
      if (rwaCatalogResult.ok && rwaData) {
        priceSource = 'coingecko_rwa_markets';
      } else if (
        onchain?.priceSource === 'coingecko_onchain_tokens' ||
        simplePrice !== null
      ) {
        priceSource = 'coingecko_onchain_tokens';
      }
    }

    return {
      config,
      priceUsd,
      priceChange24hPct,
      marketCapUsd,
      totalReserveInUsd,
      priceSource,
    };
  });

  const hasAnyPrice = quotes.some((quote) => quote.priceUsd !== null);
  if (
    !hasAnyPrice &&
    (tokensResult.rateLimited ||
      simpleResult.status === 429 ||
      rwaCatalogResult.status === 429)
  ) {
    throw new UpstreamRateLimitError(
      'CoinGecko Pro rate limit reached while fetching RWA market data.',
    );
  }
  if (hasAnyPrice) {
    rwaCache = {
      quotes,
      expiresAt: Date.now() + RWA_CACHE_TTL_MS,
    };
  }

  return quotes;
}
