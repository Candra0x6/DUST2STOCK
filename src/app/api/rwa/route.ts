import {
  BACKED_RWA_DISCLAIMER,
  COINGECKO_ATTRIBUTION,
  UpstreamRateLimitError,
  fetchRwaMarkets,
} from '@/lib/coingecko/client';
import {
  checkRateLimit,
  getClientIp,
  jsonApiError,
} from '@/lib/coingecko/rate-limit';
import { RpcUpstreamError, fetchXstockMintStates } from '@/lib/coingecko/scan';
import type { RwaMarketItem, RwaMarketsResponse } from '@/lib/sweep/types';

export const dynamic = 'force-dynamic';

const RWA_RATE_LIMIT = 30;
const RWA_RATE_WINDOW_MS = 60_000;

export async function GET(request: Request): Promise<Response> {
  const clientIp = getClientIp(request);
  if (!checkRateLimit('rwa', clientIp, RWA_RATE_LIMIT, RWA_RATE_WINDOW_MS)) {
    return jsonApiError(
      429,
      'RATE_LIMITED',
      'Too many RWA market requests. Please wait a moment and try again.',
      true,
    );
  }

  try {
    const [quotes, mintStates] = await Promise.all([
      fetchRwaMarkets(),
      fetchXstockMintStates(),
    ]);

    const hasAnyMarketData = quotes.some(
      (quote) => quote.priceSource !== 'unavailable',
    );
    if (!hasAnyMarketData) {
      return jsonApiError(
        502,
        'UPSTREAM_ERROR',
        'Unable to fetch RWA market prices from CoinGecko.',
        true,
      );
    }

    const targets: RwaMarketItem[] = quotes.map((quote) => {
      const mintState = mintStates.get(quote.config.mint);
      return {
        symbol: quote.config.symbol,
        name: quote.config.name,
        issuer: quote.config.issuer,
        mint: quote.config.mint,
        decimals: quote.config.decimals,
        tokenProgram: quote.config.tokenProgram,
        coingeckoCoinId: quote.config.coingeckoCoinId,
        coingeckoRwaId: quote.config.coingeckoRwaId,
        priceUsd: quote.priceUsd,
        priceChange24hPct: quote.priceChange24hPct,
        marketCapUsd: quote.marketCapUsd,
        totalReserveInUsd: quote.totalReserveInUsd,
        scaledUiMultiplier: mintState?.scaledUiMultiplier ?? '1',
        paused: mintState?.paused ?? false,
        isDefault: quote.config.isDefault,
        liquidityNote: quote.config.liquidityNote,
        priceSource: quote.priceSource,
      };
    });

    const response: RwaMarketsResponse = {
      updatedAt: new Date().toISOString(),
      targets,
      attribution: COINGECKO_ATTRIBUTION,
      disclaimer: BACKED_RWA_DISCLAIMER,
    };

    return Response.json(response, {
      status: 200,
      headers: {
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    if (error instanceof UpstreamRateLimitError) {
      return jsonApiError(
        429,
        'RATE_LIMITED',
        'Upstream rate limit reached while fetching RWA market data. Please wait a moment and try again.',
        true,
      );
    }
    if (error instanceof RpcUpstreamError) {
      return jsonApiError(
        502,
        'RPC_ERROR',
        'Unable to fetch on-chain xStock mint state from Solana RPC.',
        true,
      );
    }
    return jsonApiError(
      502,
      'UPSTREAM_ERROR',
      'Unable to fetch RWA market data.',
      true,
    );
  }
}
