'use client';

import { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Coins,
  EyeOff,
  Flame,
  Inbox,
  Info,
  Printer,
  Shield,
  Skull,
} from 'lucide-react';
import { COINGECKO_ATTRIBUTION } from '@/lib/sweep/constants';
import type { PlannedHolding, SweepPlan, WalletSnapshot } from '@/lib/sweep/types';
import {
  formatReceiptTimestamp,
  formatSolFromLamports,
  formatUsd,
  getSafeHttpsLogoUri,
  getShortProtectedChip,
  truncateAddress,
  truncatePlainText,
} from '@/components/receipt-utils';
import { ReceiptBarcode, SerratedEdge } from '@/components/ReceiptDecoration';

interface GraveyardReceiptProps {
  snapshot: WalletSnapshot;
  plan: SweepPlan;
  isDemoMode: boolean;
  selectedSet: ReadonlySet<string>;
  disabled: boolean;
  onToggleAccount: (tokenAccount: string) => void;
  onOpenPrintPreview: () => void;
  onHideDemo?: () => void;
}

function formatCompactSol(lamports: number): string {
  return (lamports / 1_000_000_000).toFixed(3);
}

function SwappableAvatar({
  logoUri,
  symbol,
}: {
  logoUri?: string | null;
  symbol: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const safeLogo = getSafeHttpsLogoUri(logoUri);

  if (safeLogo && !imgFailed) {
    return (
      <img
        src={safeLogo}
        alt=""
        width={28}
        height={28}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className="h-7 w-7 shrink-0 rounded-full border border-ink/15 bg-desk object-cover"
      />
    );
  }

  const monogram = symbol.replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase() || 'TK';

  return (
    <span
      aria-hidden="true"
      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ink font-sans text-[10px] font-bold text-paper"
    >
      {monogram}
    </span>
  );
}

function TopVisualGauge({ plan }: { plan: SweepPlan }) {
  const {
    deadCount,
    swappableCount,
    emptyCount,
    unknownProtectedCount,
    estimatedSwapInputUsd,
    estimatedReclaimedLamports,
  } = plan.summary;
  const total = Math.max(1, deadCount + swappableCount + emptyCount + unknownProtectedCount);

  const segments = [
    { key: 'dead', count: deadCount, label: 'Dead', color: 'bg-stamp' },
    { key: 'swap', count: swappableCount, label: 'Dust', color: 'bg-ink' },
    { key: 'empty', count: emptyCount, label: 'Empty', color: 'bg-ink-muted/45' },
    { key: 'safe', count: unknownProtectedCount, label: 'Protected', color: 'bg-gold/80' },
  ].filter((s) => s.count > 0);

  return (
    <div className="space-y-2.5">
      <div
        aria-label="Wallet token composition"
        className="flex h-2 w-full overflow-hidden rounded-xs bg-desk ring-1 ring-ink/10"
      >
        {segments.map((seg) => (
          <div
            key={seg.key}
            title={`${seg.count} ${seg.label}`}
            className={`${seg.color} h-full border-r border-paper/70 last:border-r-0`}
            style={{ width: `${(seg.count / total) * 100}%` }}
          />
        ))}
      </div>

      <div className="grid grid-cols-3 divide-x divide-ink/15 border border-ink/15 bg-paper">
        <div className="px-2.5 py-2.5 text-center">
          <p className="font-sans text-2xl font-bold leading-none text-stamp tabular-nums">
            {deadCount}
          </p>
          <p className="mt-1 text-[9px] font-semibold uppercase tracking-[0.14em] text-ink-muted">
            DEAD
          </p>
        </div>

        <div className="px-2.5 py-2.5 text-center">
          <p className="font-sans text-2xl font-bold leading-none text-ink tabular-nums">
            {formatUsd(estimatedSwapInputUsd)}
          </p>
          <p className="mt-1 text-[9px] font-semibold uppercase tracking-[0.14em] text-ink-muted">
            DUST
          </p>
        </div>

        <div
          title={`~0.002 SOL per legacy account (+${formatSolFromLamports(estimatedReclaimedLamports)} SOL)`}
          className="cursor-help px-2.5 py-2.5 text-center"
        >
          <p className="font-sans text-2xl font-bold leading-none text-gold tabular-nums">
            +{formatCompactSol(estimatedReclaimedLamports)}
          </p>
          <p className="mt-1 text-[9px] font-semibold uppercase tracking-[0.14em] text-ink-muted">
            SOL RENT
          </p>
        </div>
      </div>
    </div>
  );
}

function SwappableDustSection({
  items,
  subtotalUsd,
  selectedSet,
  disabled,
  onToggle,
}: {
  items: PlannedHolding[];
  subtotalUsd: number;
  selectedSet: ReadonlySet<string>;
  disabled: boolean;
  onToggle: (tokenAccount: string) => void;
}) {
  if (items.length === 0) {
    return null;
  }

  return (
    <section aria-labelledby="receipt-swappable-heading" className="space-y-1">
      <div className="flex items-center justify-between border-b border-dashed border-ink/25 pb-1.5">
        <div className="flex items-center gap-1.5">
          <h3
            id="receipt-swappable-heading"
            className="text-[10px] font-bold uppercase tracking-[0.16em] text-ink"
          >
            SWAPPABLE
          </h3>
          <span className="rounded-xs bg-ink px-1.5 py-0.5 text-[9px] font-bold leading-none text-paper">
            {items.length}
          </span>
        </div>
        <span className="text-[11px] font-bold text-ink tabular-nums">
          {formatUsd(subtotalUsd)}
        </span>
      </div>

      <ul className="divide-y divide-dashed divide-ink/15">
        {items.map((item) => {
          const { holding } = item;
          const displaySymbol = truncatePlainText(holding.symbol, 12, 'DUST');
          const displayName = truncatePlainText(holding.name, 40, 'Unknown Token');
          const isChecked = selectedSet.has(holding.tokenAccount);

          return (
            <li key={holding.tokenAccount}>
              <label className="flex h-11 cursor-pointer items-center gap-2.5 px-1 text-xs transition-colors hover:bg-desk/45">
                <input
                  type="checkbox"
                  checked={isChecked}
                  disabled={disabled}
                  aria-label={`Select swappable dust ${displaySymbol} (${displayName})`}
                  onChange={() => onToggle(holding.tokenAccount)}
                  className="h-3.5 w-3.5 shrink-0 cursor-pointer accent-ink disabled:cursor-not-allowed disabled:opacity-50"
                />
                <SwappableAvatar logoUri={holding.logoUri} symbol={displaySymbol} />
                <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
                  <span className="shrink-0 font-bold text-ink">{displaySymbol}</span>
                  <span
                    title={displayName}
                    className="min-w-0 truncate text-[11px] text-ink-muted"
                  >
                    {displayName}
                  </span>
                </span>
                <span className="shrink-0 text-xs font-bold text-ink tabular-nums">
                  {formatUsd(holding.valueUsd)}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function DeadTokensSection({
  items,
  selectedSet,
  disabled,
  onToggle,
}: {
  items: PlannedHolding[];
  selectedSet: ReadonlySet<string>;
  disabled: boolean;
  onToggle: (tokenAccount: string) => void;
}) {
  if (items.length === 0) {
    return null;
  }

  return (
    <section aria-labelledby="receipt-dead-heading" className="space-y-2">
      <div className="flex items-center justify-between border-b border-dashed border-ink/25 pb-1.5">
        <div className="flex items-center gap-1.5">
          <h3
            id="receipt-dead-heading"
            className="text-[10px] font-bold uppercase tracking-[0.16em] text-stamp"
          >
            DEAD
          </h3>
          <span className="rounded-xs bg-stamp px-1.5 py-0.5 text-[9px] font-bold leading-none text-paper">
            {items.length}
          </span>
        </div>
        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-stamp tabular-nums">
          <Flame className="h-3 w-3" aria-hidden="true" />
          <span>$0.00</span>
        </span>
      </div>

      <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
        {items.map((item) => {
          const { holding } = item;
          const displaySymbol = truncatePlainText(holding.symbol, 12, 'UNKNOWN');
          const displayName = truncatePlainText(holding.name, 40, 'Unknown Token');
          const isChecked = selectedSet.has(holding.tokenAccount);

          return (
            <li key={holding.tokenAccount}>
              <label
                title={`${displaySymbol} — ${displayName}`}
                className={`flex cursor-pointer items-center gap-2 rounded-xs border px-2.5 py-2 text-xs transition-colors ${
                  isChecked
                    ? 'border-stamp/25 bg-stamp-tint/40 hover:border-stamp/45'
                    : 'border-ink/15 bg-paper/70 opacity-75 hover:opacity-100'
                }`}
              >
                <input
                  type="checkbox"
                  checked={isChecked}
                  disabled={disabled}
                  aria-label={`Select dead token ${displaySymbol} (${displayName}) for burn and close`}
                  onChange={() => onToggle(holding.tokenAccount)}
                  className="h-3.5 w-3.5 shrink-0 cursor-pointer accent-stamp disabled:cursor-not-allowed disabled:opacity-50"
                />
                <Skull className="h-3.5 w-3.5 shrink-0 text-stamp" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[11px] font-bold leading-tight text-ink">
                    {displaySymbol}
                  </span>
                  <span className="block truncate text-[10px] leading-tight text-ink-muted">
                    {displayName}
                  </span>
                </span>
                <span className="shrink-0 text-[10px] font-medium text-stamp/75 tabular-nums">
                  $0.00
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function EmptyAccountsSection({
  items,
  selectedSet,
  disabled,
  onToggle,
}: {
  items: PlannedHolding[];
  selectedSet: ReadonlySet<string>;
  disabled: boolean;
  onToggle: (tokenAccount: string) => void;
}) {
  if (items.length === 0) {
    return null;
  }

  return (
    <section aria-label="Empty token accounts" className="space-y-1.5">
      {items.map((item) => {
        const { holding } = item;
        const displaySymbol = truncatePlainText(holding.symbol, 12, 'EMPTY');
        const displayName = truncatePlainText(holding.name, 40, 'Empty Account');
        const isChecked = selectedSet.has(holding.tokenAccount);

        return (
          <label
            key={holding.tokenAccount}
            title={`${displaySymbol} (${displayName})`}
            className="flex cursor-pointer items-center justify-between gap-2 rounded-xs border border-ink/15 bg-desk/35 px-2.5 py-2 text-xs transition-colors hover:border-ink/30"
          >
            <span className="flex min-w-0 items-center gap-2">
              <input
                type="checkbox"
                checked={isChecked}
                disabled={disabled}
                aria-label={`Select empty account ${displaySymbol} (${displayName}) for close`}
                onChange={() => onToggle(holding.tokenAccount)}
                className="h-3.5 w-3.5 shrink-0 cursor-pointer accent-ink disabled:cursor-not-allowed disabled:opacity-50"
              />
              <Inbox className="h-3.5 w-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
              <span className="truncate text-[11px] font-semibold text-ink">
                {items.length === 1 ? '1 Empty' : displaySymbol}
                {items.length === 1 && displaySymbol !== 'EMPTY' ? (
                  <span className="font-normal text-ink-muted"> · {displaySymbol}</span>
                ) : null}
              </span>
            </span>
            <span className="shrink-0 text-[11px] font-semibold text-ink-muted tabular-nums">
              +{formatCompactSol(item.estimatedRentLamports)} SOL
            </span>
          </label>
        );
      })}
    </section>
  );
}

function ProtectedAccountsSection({
  items,
  selectedSet,
  disabled,
  onToggle,
}: {
  items: PlannedHolding[];
  selectedSet: ReadonlySet<string>;
  disabled: boolean;
  onToggle: (tokenAccount: string) => void;
}) {
  const [isExpanded, setIsExpanded] = useState(false);

  if (items.length === 0) {
    return null;
  }

  return (
    <section
      aria-labelledby="receipt-protected-heading"
      className="rounded-xs border border-gold/35 bg-gold-tint/45"
    >
      <button
        type="button"
        aria-expanded={isExpanded}
        onClick={() => setIsExpanded((prev) => !prev)}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[11px] transition-colors hover:bg-gold-tint/80 focus-visible:outline-2 focus-visible:outline-ink"
      >
        <span
          id="receipt-protected-heading"
          className="inline-flex items-center gap-1.5 font-sans text-xs font-semibold text-gold"
        >
          <Shield className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{items.length} Protected · Never Burned</span>
        </span>
        {isExpanded ? (
          <ChevronUp className="h-3.5 w-3.5 shrink-0 text-gold" aria-hidden="true" />
        ) : (
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-gold" aria-hidden="true" />
        )}
      </button>

      {isExpanded ? (
        <ul className="divide-y divide-dashed divide-gold/25 border-t border-dashed border-gold/35 px-3">
          {items.map((item) => {
            const { holding } = item;
            const displaySymbol = truncatePlainText(holding.symbol, 12, 'SAFE');
            const displayName = truncatePlainText(holding.name, 40, 'Unknown Token');
            const canUnwrapWsol = item.action === 'unwrap_wsol';
            const isChecked = canUnwrapWsol && selectedSet.has(holding.tokenAccount);
            const chipLabel = getShortProtectedChip(item);

            return (
              <li
                key={holding.tokenAccount}
                className="flex items-center gap-2 py-2 text-xs"
              >
                <input
                  type="checkbox"
                  checked={isChecked}
                  disabled={disabled || !canUnwrapWsol}
                  aria-label={
                    canUnwrapWsol
                      ? `Optional unwrap ${displaySymbol} back to native SOL`
                      : `${displaySymbol} protected and disabled from burning`
                  }
                  onChange={() => {
                    if (canUnwrapWsol) {
                      onToggle(holding.tokenAccount);
                    }
                  }}
                  className="h-3.5 w-3.5 shrink-0 accent-gold disabled:cursor-not-allowed disabled:opacity-35"
                />
                {canUnwrapWsol ? (
                  <Coins className="h-3.5 w-3.5 shrink-0 text-gold" aria-hidden="true" />
                ) : (
                  <Shield className="h-3.5 w-3.5 shrink-0 text-gold/80" aria-hidden="true" />
                )}
                <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
                  <span className="shrink-0 font-bold text-ink">{displaySymbol}</span>
                  <span
                    title={displayName}
                    className="min-w-0 truncate text-[10px] text-ink-muted"
                  >
                    {displayName}
                  </span>
                </span>
                <span
                  title={item.reason}
                  className="shrink-0 cursor-help rounded-xs border border-gold/45 bg-paper px-1.5 py-0.5 font-sans text-[10px] font-semibold text-gold"
                >
                  {chipLabel}
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}

export function GraveyardReceipt({
  snapshot,
  plan,
  isDemoMode,
  selectedSet,
  disabled,
  onToggleAccount,
  onOpenPrintPreview,
  onHideDemo,
}: GraveyardReceiptProps) {
  const pnlNote = snapshot.pnlSummary?.note ?? null;
  const livePnl =
    snapshot.pnlSummary?.mode === 'coingecko_live' &&
    (snapshot.pnlSummary.totalRealizedPnlUsd !== null ||
      snapshot.pnlSummary.totalUnrealizedPnlUsd !== null)
      ? snapshot.pnlSummary
      : null;

  const formatSignedUsd = (value: number | null): string => {
    if (value === null || !Number.isFinite(value)) {
      return '—';
    }
    const sign = value >= 0 ? '+' : '-';
    return `${sign}$${Math.abs(value).toFixed(2)}`;
  };

  return (
    <article aria-label="Memecoin Graveyard Receipt" className="relative w-full">
      <SerratedEdge position="top" />

      <div className="thermal-sheet relative overflow-hidden border-x border-paper-edge px-4 py-5 font-mono sm:px-5 sm:py-5">
        <header className="relative border-b border-dashed border-ink/25 pb-3.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.16em] text-ink-muted">
                <span>#{plan.planId.slice(-8).toUpperCase()}</span>
                <span>·</span>
                <span>{truncateAddress(snapshot.walletAddress)}</span>
                {pnlNote ? (
                  <span title={pnlNote} className="inline-flex cursor-help text-ink-muted/80 hover:text-ink">
                    <Info className="h-3 w-3" aria-hidden="true" />
                  </span>
                ) : null}
              </div>
              <h2 className="font-sans text-base font-bold tracking-tight text-ink">
                Graveyard Receipt
              </h2>
              <p className="text-[10px] text-ink-muted">
                {formatReceiptTimestamp(snapshot.scannedAt).slice(0, 16)} UTC ·{' '}
                {plan.summary.selectedCloseCount} selected · {plan.batches.length} tx
              </p>
            </div>

            <div className="flex shrink-0 flex-col items-end gap-1.5">
              <span
                aria-hidden="true"
                className="rubber-stamp rotate-[6deg] rounded-xs border-stamp/60 bg-stamp-tint/70 px-2 py-0.5 text-[9px] text-stamp/85 select-none"
              >
                {isDemoMode ? 'DEMO' : 'GRAVEYARD'}
              </span>

              {isDemoMode && onHideDemo ? (
                <button
                  type="button"
                  onClick={onHideDemo}
                  aria-label="Hide demo receipt"
                  title="Hide Demo"
                  className="inline-flex items-center gap-1 rounded-xs px-1.5 py-0.5 font-sans text-[10px] font-medium text-ink-muted transition-colors hover:bg-desk hover:text-ink focus-visible:outline-2 focus-visible:outline-ink"
                >
                  <EyeOff className="h-3 w-3" aria-hidden="true" />
                  <span>Hide Demo</span>
                </button>
              ) : null}
            </div>
          </div>

          {livePnl ? (
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xs border border-ink/15 bg-desk/50 px-2.5 py-1.5 text-[10px]">
              <span className="font-medium uppercase tracking-[0.14em] text-ink-muted">
                Wallet PnL
              </span>
              <div className="flex items-center gap-3 tabular-nums">
                <span>
                  <span className="text-ink-muted">Realized </span>
                  <span
                    className={
                      (livePnl.totalRealizedPnlUsd ?? 0) >= 0
                        ? 'font-semibold text-safe'
                        : 'font-semibold text-stamp'
                    }
                  >
                    {formatSignedUsd(livePnl.totalRealizedPnlUsd)}
                  </span>
                </span>
                <span>
                  <span className="text-ink-muted">Unrealized </span>
                  <span
                    className={
                      (livePnl.totalUnrealizedPnlUsd ?? 0) >= 0
                        ? 'font-semibold text-safe'
                        : 'font-semibold text-stamp'
                    }
                  >
                    {formatSignedUsd(livePnl.totalUnrealizedPnlUsd)}
                  </span>
                </span>
              </div>
            </div>
          ) : null}
        </header>

        <div className="mt-4 space-y-4">
          <TopVisualGauge plan={plan} />

          <SwappableDustSection
            items={plan.buckets.swappable}
            subtotalUsd={plan.summary.estimatedSwapInputUsd}
            selectedSet={selectedSet}
            disabled={disabled}
            onToggle={onToggleAccount}
          />

          <DeadTokensSection
            items={plan.buckets.deadConfirmed}
            selectedSet={selectedSet}
            disabled={disabled}
            onToggle={onToggleAccount}
          />

          <EmptyAccountsSection
            items={plan.buckets.empty}
            selectedSet={selectedSet}
            disabled={disabled}
            onToggle={onToggleAccount}
          />

          <ProtectedAccountsSection
            items={plan.buckets.unknownProtected}
            selectedSet={selectedSet}
            disabled={disabled}
            onToggle={onToggleAccount}
          />
        </div>

        <footer className="mt-5 space-y-2.5 border-t border-dashed border-ink/25 pt-4">
          <ReceiptBarcode code={`${plan.planId}${snapshot.walletAddress.slice(0, 8)}`} />

          <div className="relative flex items-center justify-center pt-0.5">
            <span className="text-[10px] text-ink-muted">{COINGECKO_ATTRIBUTION}</span>
            <button
              type="button"
              onClick={onOpenPrintPreview}
              aria-label="Open 80 mm thermal print preview"
              title="80 mm Print Preview"
              className="absolute right-0 inline-flex h-7 w-7 items-center justify-center rounded-xs border border-ink/15 bg-paper text-ink-muted transition-colors hover:border-ink/40 hover:text-ink focus-visible:outline-2 focus-visible:outline-ink"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </footer>
      </div>

      <SerratedEdge position="bottom" />
    </article>
  );
}
