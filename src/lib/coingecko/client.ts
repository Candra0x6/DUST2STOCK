import 'server-only';

import { z } from 'zod';
import type {
  CoingeckoTier,
  PriceSource,
  TargetStockSymbol,
  WalletDataSources,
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

const COINGECKO_DEMO_BASE = 'https://api.coingecko.com/api/v3';
const GECKOTERMINAL_PUBLIC_BASE = 'https://api.geckoterminal.com/api/v2';
const TOKENS_MULTI_BATCH_SIZE = 30;
const TOKEN_CACHE_TTL_MS = 60_000;
const RWA_CACHE_TTL_MS = 60_000;
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_TOKEN_CACHE_ENTRIES = 2000;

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

const tokenCache = new Map<string, CachedTokenEntry>();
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

function getCoingeckoApiKey(): string | null {
  const key = process.env.COINGECKO_API_KEY?.trim();
  return key && key.length > 0 ? key : null;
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

function makeOmittedVerifiedToken(
  mint: string,
  source: 'coingecko_onchain_tokens' | 'geckoterminal_public',
): TokenMarketData {
  return {
    mint,
    name: null,
    symbol: null,
    logoUri: null,
    coingeckoCoinId: null,
    priceUsd: null,
    totalReserveInUsd: 0,
    marketCapUsd: null,
    priceSource: source,
  };
}

async function fetchTokensMultiBatchFromEndpoint(
  batch: string[],
  url: string,
  headers: Record<string, string>,
  source: 'coingecko_onchain_tokens' | 'geckoterminal_public',
): Promise<{
  ok: boolean;
  status: number;
  records: Map<string, TokenMarketData>;
}> {
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        accept: 'application/json',
        ...headers,
      },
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
        priceSource: source,
      });
    }

    for (const mint of batch) {
      if (!records.has(mint)) {
        records.set(mint, makeOmittedVerifiedToken(mint, source));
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
  let usedGeckoTerminal = false;
  let hadFailure = false;
  let coingeckoRateLimited = false;
  let geckoTerminalRateLimited = false;
  let hadRateLimitFailure = false;
  const warnings: string[] = [];

  for (const mint of uniqueMints) {
    const cached = tokenCache.get(mint);
    if (cached && now < cached.expiresAt) {
      tokens.set(mint, cached.data);
      if (cached.data.priceSource === 'coingecko_onchain_tokens') {
        usedCoingecko = true;
      } else if (cached.data.priceSource === 'geckoterminal_public') {
        usedGeckoTerminal = true;
      }
    } else {
      uncached.push(mint);
    }
  }

  const apiKey = getCoingeckoApiKey();

  for (let i = 0; i < uncached.length; i += TOKENS_MULTI_BATCH_SIZE) {
    const batch = uncached.slice(i, i + TOKENS_MULTI_BATCH_SIZE);
    const encodedAddresses = encodeURIComponent(batch.join(','));

    let resolved = false;

    if (apiKey && !coingeckoRateLimited) {
      const cgUrl = `${COINGECKO_DEMO_BASE}/onchain/networks/solana/tokens/multi/${encodedAddresses}`;
      const cgResult = await fetchTokensMultiBatchFromEndpoint(
        batch,
        cgUrl,
        { 'x-cg-demo-api-key': apiKey },
        'coingecko_onchain_tokens',
      );
      if (cgResult.ok) {
        usedCoingecko = true;
        resolved = true;
        const cacheNow = Date.now();
        for (const mint of batch) {
          const entry =
            cgResult.records.get(mint) ??
            makeOmittedVerifiedToken(mint, 'coingecko_onchain_tokens');
          tokens.set(mint, entry);
          setCachedToken(mint, entry, cacheNow);
        }
      } else if (cgResult.status === 429) {
        coingeckoRateLimited = true;
        warnings.push(
          'CoinGecko tokens/multi rate limited (HTTP 429); fell back to GeckoTerminal public API.',
        );
      } else {
        warnings.push(
          `CoinGecko tokens/multi returned HTTP ${cgResult.status}; fell back to GeckoTerminal public API.`,
        );
      }
    } else if (!apiKey) {
      warnings.push(
        'COINGECKO_API_KEY is not configured; using GeckoTerminal public API for token price and reserve lookup.',
      );
    }

    if (!resolved) {
      if (!geckoTerminalRateLimited) {
        const gtUrl = `${GECKOTERMINAL_PUBLIC_BASE}/networks/solana/tokens/multi/${encodedAddresses}`;
        const gtResult = await fetchTokensMultiBatchFromEndpoint(
          batch,
          gtUrl,
          {},
          'geckoterminal_public',
        );
        if (gtResult.ok) {
          usedGeckoTerminal = true;
          resolved = true;
          const cacheNow = Date.now();
          for (const mint of batch) {
            const entry =
              gtResult.records.get(mint) ??
              makeOmittedVerifiedToken(mint, 'geckoterminal_public');
            tokens.set(mint, entry);
            setCachedToken(mint, entry, cacheNow);
          }
        } else if (gtResult.status === 429) {
          geckoTerminalRateLimited = true;
          hadRateLimitFailure = true;
          hadFailure = true;
          warnings.push(
            'Token price and pool reserve lookup rate limited (HTTP 429); affected tokens are held in unknown_protected.',
          );
        } else {
          hadFailure = true;
          warnings.push(
            'Token price and pool reserve lookup failed for a batch; affected tokens are held in unknown_protected.',
          );
        }
      } else {
        hadRateLimitFailure = true;
        hadFailure = true;
      }

      if (!resolved) {
        for (const mint of batch) {
          tokens.set(mint, makeUnverifiedToken(mint));
        }
      }
    }
  }

  let tier: CoingeckoTier = 'unknown';
  if (usedCoingecko) {
    tier = 'demo';
  } else if (usedGeckoTerminal) {
    tier = 'geckoterminal_fallback';
  }

  let pricesSource: WalletDataSources['prices'] = 'none';
  if (usedCoingecko) {
    pricesSource = 'coingecko_tokens_multi';
  } else if (usedGeckoTerminal) {
    pricesSource = 'geckoterminal_public';
  } else if (uniqueMints.length === 0 && apiKey) {
    tier = 'demo';
    pricesSource = 'coingecko_tokens_multi';
  }

  if (hadFailure && warnings.length === 0) {
    warnings.push('Partial market data failure during wallet scan.');
  }

  return {
    tokens,
    tier,
    pricesSource,
    warnings: Array.from(new Set(warnings)),
    rateLimited: hadRateLimitFailure,
  };
}

async function fetchSimpleXstockPrices(): Promise<{
  ok: boolean;
  status: number;
  data: Record<string, z.infer<typeof SimplePriceEntrySchema>>;
}> {
  const apiKey = getCoingeckoApiKey();
  const ids = PINNED_XSTOCKS.map((item) => item.coingeckoCoinId).join(',');
  const url =
    `${COINGECKO_DEMO_BASE}/simple/price` +
    `?ids=${encodeURIComponent(ids)}` +
    '&vs_currencies=usd&include_24hr_change=true&include_market_cap=true&include_24hr_vol=true';

  const headers: Record<string, string> = {
    accept: 'application/json',
  };
  if (apiKey) {
    headers['x-cg-demo-api-key'] = apiKey;
  }

  try {
    const response = await fetch(url, {
      method: 'GET',
      headers,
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

export async function fetchRwaMarkets(): Promise<RwaMarketQuote[]> {
  const now = Date.now();
  if (rwaCache && now < rwaCache.expiresAt) {
    return rwaCache.quotes;
  }

  const mints = PINNED_XSTOCKS.map((item) => item.mint);
  const [tokensResult, simpleResult] = await Promise.all([
    fetchTokensMulti(mints),
    fetchSimpleXstockPrices(),
  ]);

  const quotes: RwaMarketQuote[] = PINNED_XSTOCKS.map((config) => {
    const onchain = tokensResult.tokens.get(config.mint);
    const simple = simpleResult.data[config.coingeckoCoinId];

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

    const priceUsd = simplePrice ?? onchain?.priceUsd ?? null;
    const marketCapUsd = simpleMcap ?? onchain?.marketCapUsd ?? null;
    const totalReserveInUsd = onchain?.totalReserveInUsd ?? null;

    let priceSource: RwaMarketQuote['priceSource'] = 'unavailable';
    if (priceUsd !== null) {
      if (onchain?.priceSource === 'coingecko_onchain_tokens' || simplePrice !== null) {
        priceSource = 'coingecko_onchain_tokens';
      } else if (onchain?.priceSource === 'geckoterminal_public') {
        priceSource = 'geckoterminal_public';
      }
    }

    return {
      config,
      priceUsd,
      priceChange24hPct: simpleChange,
      marketCapUsd,
      totalReserveInUsd,
      priceSource,
    };
  });

  const hasAnyPrice = quotes.some((quote) => quote.priceUsd !== null);
  if (!hasAnyPrice && (tokensResult.rateLimited || simpleResult.status === 429)) {
    throw new UpstreamRateLimitError(
      'CoinGecko rate limit reached while fetching RWA market data.',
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
