'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, RefreshCw, ShieldAlert } from 'lucide-react';
import { COINGECKO_ATTRIBUTION, PINNED_RWAS } from '@/lib/sweep/constants';
import type {
  RwaMarketItem,
  RwaMarketsResponse,
  TargetStockSymbol,
} from '@/lib/sweep/types';
import {
  formatCompactUsd,
  formatUsd,
  parseApiError,
} from '@/components/receipt-utils';

const ORDERED_TARGETS: readonly TargetStockSymbol[] = ['SPYx', 'NVDAx', 'GLDx'];

const SHORT_SUBTITLES: Readonly<Record<TargetStockSymbol, string>> = {
  SPYx: 'S&P 500',
  NVDAx: 'NVIDIA',
  GLDx: 'Gold',
};

function buildFallbackTargets(): RwaMarketItem[] {
  return ORDERED_TARGETS.map((symbol) => {
    const config = PINNED_RWAS[symbol];
    return {
      symbol: config.symbol,
      name: config.name,
      issuer: config.issuer,
      mint: config.mint,
      decimals: config.decimals,
      tokenProgram: config.tokenProgram,
      coingeckoCoinId: config.coingeckoCoinId,
      coingeckoRwaId: config.coingeckoRwaId,
      priceUsd: null,
      priceChange24hPct: null,
      marketCapUsd: null,
      totalReserveInUsd: null,
      scaledUiMultiplier: config.defaultScaledUiMultiplier,
      paused: false,
      isDefault: config.isDefault,
      liquidityNote: config.liquidityNote,
      priceSource: 'unavailable',
    };
  });
}

function getLiquidityMeterPct(reserve: number | null, maxReserve: number): number {
  if (reserve === null || reserve <= 0 || maxReserve <= 0) {
    return 16;
  }
  const logRatio = Math.log10(reserve + 10) / Math.log10(maxReserve + 10);
  return Math.max(16, Math.min(100, Math.round(logRatio * 100)));
}

function formatCompactPrice(priceUsd: number | null): string {
  if (priceUsd === null || !Number.isFinite(priceUsd)) {
    return '—';
  }
  if (priceUsd >= 100) {
    return `$${Math.round(priceUsd)}`;
  }
  return formatUsd(priceUsd);
}

interface RwaSelectorProps {
  selectedTarget: TargetStockSymbol;
  disabled?: boolean;
  highPriceImpactWarning?: string | null;
  onSelectTarget: (target: TargetStockSymbol) => void;
  onMarketsLoaded?: (markets: RwaMarketItem[]) => void;
}

export function RwaSelector({
  selectedTarget,
  disabled = false,
  highPriceImpactWarning = null,
  onSelectTarget,
  onMarketsLoaded,
}: RwaSelectorProps) {
  const [targets, setTargets] = useState<RwaMarketItem[]>(buildFallbackTargets);
  const [isLoading, setIsLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const loadMarkets = useCallback(async () => {
    setIsLoading(true);
    setFetchError(null);
    try {
      const res = await fetch('/api/rwa', { cache: 'no-store' });
      const payload: unknown = await res.json();
      if (!res.ok) {
        throw new Error(parseApiError(payload, `HTTP ${res.status}`));
      }
      const data = payload as RwaMarketsResponse;
      const bySymbol = new Map<TargetStockSymbol, RwaMarketItem>(
        data.targets.map((item) => [item.symbol, item]),
      );
      const ordered = ORDERED_TARGETS.map((sym) => {
        const found = bySymbol.get(sym);
        if (found) {
          return found;
        }
        return buildFallbackTargets().find((t) => t.symbol === sym) as RwaMarketItem;
      });
      setTargets(ordered);
      onMarketsLoaded?.(ordered);
    } catch (err) {
      setFetchError(err instanceof Error ? err.message : 'Quote refresh failed.');
    } finally {
      setIsLoading(false);
    }
  }, [onMarketsLoaded]);

  useEffect(() => {
    void loadMarkets();
  }, [loadMarkets]);

  const activeMarket = targets.find((t) => t.symbol === selectedTarget) ?? null;

  const maxReserve = useMemo(() => {
    return targets.reduce((max, item) => Math.max(max, item.totalReserveInUsd ?? 0), 0);
  }, [targets]);

  return (
    <section aria-label="Destination xStock selector" className="space-y-2">
      <div className="flex items-center justify-between gap-2 px-0.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="font-sans text-[11px] font-bold uppercase tracking-[0.14em] text-ink">
            DESTINATION
          </span>
          <span className="truncate text-[10px] text-ink-muted">
            {COINGECKO_ATTRIBUTION}
          </span>
        </div>

        <button
          type="button"
          disabled={isLoading}
          onClick={() => void loadMarkets()}
          aria-label="Refresh xStock market prices"
          title={fetchError ?? 'Refresh live xStock quotes'}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-sm border border-ink/15 bg-paper text-ink-muted transition-colors hover:border-ink/40 hover:text-ink focus-visible:outline-2 focus-visible:outline-ink disabled:opacity-50"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
        </button>
      </div>

      <div
        role="radiogroup"
        aria-label="Target tokenized stock"
        className="grid grid-cols-3 gap-2"
      >
        {targets.map((item) => {
          const isSelected = item.symbol === selectedTarget;
          const change = item.priceChange24hPct;
          const isPositive = change !== null && change >= 0;
          const meterPct = getLiquidityMeterPct(item.totalReserveInUsd, maxReserve);

          return (
            <button
              key={item.symbol}
              type="button"
              role="radio"
              aria-checked={isSelected}
              disabled={disabled}
              title={`${item.name} · ${formatUsd(item.priceUsd)} · Liq ${formatCompactUsd(item.totalReserveInUsd)}`}
              onClick={() => onSelectTarget(item.symbol)}
              className={`surface-card group relative flex flex-col justify-between overflow-hidden rounded-sm border px-2.5 pt-2.5 pb-3 text-left transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-60 ${
                isSelected
                  ? 'border-gold bg-gold-tint ring-1 ring-gold/40'
                  : 'border-ink/15 bg-paper hover:border-ink/35'
              }`}
            >
              <div className="flex items-start justify-between gap-1">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="font-sans text-sm font-bold tracking-tight text-ink">
                      {item.symbol}
                    </span>
                    {item.paused ? (
                      <span
                        title="Paused on-chain"
                        className="h-1.5 w-1.5 shrink-0 rounded-full bg-stamp"
                      />
                    ) : item.isDefault ? (
                      <span
                        title="Default destination"
                        className="h-1.5 w-1.5 shrink-0 rounded-full bg-gold"
                      />
                    ) : item.symbol === 'GLDx' ? (
                      <span
                        title="Thin liquidity"
                        className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-600"
                      />
                    ) : null}
                  </div>
                  <span className="block truncate text-[10px] font-medium text-ink-muted">
                    {SHORT_SUBTITLES[item.symbol]}
                  </span>
                </div>
              </div>

              <div className="mt-2.5 flex flex-wrap items-baseline justify-between gap-1">
                <span
                  title={formatUsd(item.priceUsd)}
                  className="font-mono text-base font-bold tracking-tight text-ink tabular-nums"
                >
                  {formatCompactPrice(item.priceUsd)}
                </span>

                {change !== null ? (
                  <span
                    className={`rounded-xs px-1 py-0.5 font-mono text-[9px] font-semibold tabular-nums ${
                      isPositive
                        ? 'bg-gain-tint text-gain'
                        : 'bg-stamp-tint text-stamp'
                    }`}
                  >
                    {isPositive ? '+' : ''}
                    {change.toFixed(1)}%
                  </span>
                ) : (
                  <span className="font-mono text-[10px] text-ink-muted">—</span>
                )}
              </div>

              <div
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-0.5 bg-ink/10"
              >
                <div
                  className={`h-full transition-all ${
                    item.symbol === 'GLDx'
                      ? 'bg-amber-600/80'
                      : isSelected
                        ? 'bg-gold'
                        : 'bg-ink/55'
                  }`}
                  style={{ width: `${meterPct}%` }}
                />
              </div>
            </button>
          );
        })}
      </div>

      {activeMarket?.paused ? (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-sm border border-stamp/40 bg-stamp-tint px-3 py-1.5 text-[11px] font-semibold text-stamp"
        >
          <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{activeMarket.symbol} paused on-chain — pick another target.</span>
        </div>
      ) : null}

      {selectedTarget === 'GLDx' && !activeMarket?.paused ? (
        <div className="flex items-center gap-1.5 rounded-sm border border-gold/40 bg-gold-tint px-2.5 py-1 text-[11px] font-medium text-gold">
          <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>GLDx · Thin pool liquidity</span>
        </div>
      ) : null}

      {highPriceImpactWarning ? (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-sm border border-stamp/40 bg-stamp-tint px-3 py-1.5 text-[11px] text-stamp"
        >
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate font-semibold" title={highPriceImpactWarning}>
            High price impact: {highPriceImpactWarning}
          </span>
        </div>
      ) : null}
    </section>
  );
}
