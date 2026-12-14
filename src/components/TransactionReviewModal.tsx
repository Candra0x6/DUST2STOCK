'use client';

import { useEffect } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Check,
  CheckCircle2,
  Coins,
  Flame,
  Inbox,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import {
  BACKED_LEGAL_NOTICE,
  COINGECKO_ATTRIBUTION,
  PROGRAM_LABELS,
} from '@/lib/sweep/constants';
import type {
  BuiltBundle,
  BuiltTransactionItem,
  SweepBatchKind,
} from '@/lib/sweep/types';
import {
  formatSolFromLamports,
  getBatchKindLabel,
  truncateAddress,
  truncatePlainText,
} from '@/components/receipt-utils';

interface TransactionReviewModalProps {
  bundle: BuiltBundle;
  isOpen: boolean;
  isExecuting: boolean;
  onClose: () => void;
  onConfirmSign: () => void;
}

function BatchKindIcon({ kind }: { kind: SweepBatchKind }) {
  switch (kind) {
    case 'cleanup_burn_close':
      return <Flame className="h-3.5 w-3.5 text-stamp" aria-hidden="true" />;
    case 'cleanup_close_only':
      return <Inbox className="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />;
    case 'swap_and_close':
      return <ArrowRightLeft className="h-3.5 w-3.5 text-ink" aria-hidden="true" />;
    case 'unwrap_wsol':
      return <Coins className="h-3.5 w-3.5 text-gold" aria-hidden="true" />;
    case 'rent_buy':
      return <Sparkles className="h-3.5 w-3.5 text-gold" aria-hidden="true" />;
  }
}

function DecodedTxCard({
  item,
  walletAddress,
  targetStock,
}: {
  item: BuiltTransactionItem;
  walletAddress: string;
  targetStock: BuiltBundle['targetStock'];
}) {
  const { decodedSummary } = item;
  const closeCount = decodedSummary.closeDestinations.length;
  const allCloseToOwner =
    closeCount > 0 &&
    decodedSummary.closeDestinations.every((dest) => dest === walletAddress);
  const tokenCount = item.tokenAccounts.length;

  return (
    <li className="rounded-xs border border-ink/15 bg-paper p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-xs border border-ink/15 bg-desk/70">
            <BatchKindIcon kind={item.kind} />
          </span>
          <span className="font-sans font-semibold text-ink">
            #{item.index + 1} {getBatchKindLabel(item.kind)}
          </span>
          {tokenCount > 0 ? (
            <span className="font-mono text-[10px] text-ink-muted">
              · {tokenCount} {tokenCount === 1 ? 'acct' : 'accts'}
            </span>
          ) : null}
          <span className="font-mono text-[10px] text-ink-muted">· {item.byteLength} B</span>
        </div>

        <span
          className={`inline-flex items-center gap-1 rounded-xs border px-1.5 py-0.5 font-sans text-[10px] font-semibold ${
            decodedSummary.allowed
              ? 'border-gain/35 bg-gain-tint text-gain'
              : 'border-stamp/45 bg-stamp-tint text-stamp'
          }`}
        >
          {decodedSummary.allowed ? (
            <ShieldCheck className="h-3 w-3" aria-hidden="true" />
          ) : (
            <ShieldAlert className="h-3 w-3" aria-hidden="true" />
          )}
          <span>{decodedSummary.allowed ? 'Allowlisted' : 'Blocked'}</span>
        </span>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
        {allCloseToOwner ? (
          <span className="inline-flex items-center gap-1 rounded-xs border border-ink/15 bg-desk/60 px-2 py-0.5 font-sans font-semibold text-ink">
            <UserCheck className="h-3 w-3 text-gain" aria-hidden="true" />
            <span>Close → You</span>
          </span>
        ) : closeCount > 0 ? (
          <span className="inline-flex items-center gap-1 rounded-xs border border-stamp/45 bg-stamp-tint px-2 py-0.5 font-semibold text-stamp">
            <span>Close → {decodedSummary.closeDestinations.map(truncateAddress).join(', ')}</span>
          </span>
        ) : null}

        {item.simulationUnitsConsumed !== null ? (
          <span className="rounded-xs border border-ink/15 bg-paper px-2 py-0.5 text-ink-muted">
            {item.simulationUnitsConsumed.toLocaleString('en-US')} CU
          </span>
        ) : null}

        {item.estimatedOutputUi ? (
          <span className="rounded-xs border border-gold/45 bg-gold-tint px-2 py-0.5 font-bold text-ink">
            ~{item.estimatedOutputUi} {targetStock}
          </span>
        ) : null}

        {item.priceImpactPct !== null ? (
          <span
            className={`rounded-xs border px-2 py-0.5 font-semibold ${
              item.priceImpactPct >= 1.5
                ? 'border-stamp/45 bg-stamp-tint text-stamp'
                : 'border-ink/15 bg-paper text-ink-muted'
            }`}
          >
            {item.priceImpactPct.toFixed(2)}% impact
          </span>
        ) : null}
      </div>

      {!decodedSummary.allowed && decodedSummary.violations.length > 0 ? (
        <p
          role="alert"
          className="mt-2 rounded-xs border border-stamp/45 bg-stamp-tint px-2.5 py-1.5 text-[11px] font-semibold text-stamp"
        >
          {decodedSummary.violations.join('; ')}
        </p>
      ) : null}

      <details className="mt-2 border-t border-dashed border-ink/15 pt-1.5">
        <summary className="cursor-pointer select-none font-sans text-[10px] font-semibold text-ink-muted hover:text-ink">
          Decoded wire details ({decodedSummary.instructions.length} ix · {decodedSummary.programIds.length} prog)
        </summary>
        <div className="mt-2 space-y-1.5 rounded-xs bg-desk/45 p-2 font-mono text-[10px]">
          <p className="font-semibold text-ink">{decodedSummary.humanSummary}</p>
          <p className="text-ink-muted">
            <span className="uppercase">Programs:</span>{' '}
            {decodedSummary.programIds.map((pid, idx) => (
              <span key={pid}>
                {idx > 0 ? ', ' : ''}
                <span className="text-ink">
                  {PROGRAM_LABELS[pid] ?? 'Unknown'} ({truncateAddress(pid)})
                </span>
              </span>
            ))}
          </p>
          {decodedSummary.closeDestinations.length > 0 ? (
            <p className="text-ink-muted">
              <span className="uppercase">Close Destinations:</span>{' '}
              <span className="font-semibold text-ink">
                {decodedSummary.closeDestinations.map(truncateAddress).join(', ')}
              </span>
            </p>
          ) : null}
          {decodedSummary.instructions.length > 0 ? (
            <ol className="space-y-0.5 border-t border-dashed border-ink/15 pt-1.5 text-ink-muted">
              {decodedSummary.instructions.map((ix, idx) => (
                <li key={`${ix.programId}_${idx}`} className="truncate" title={ix.description}>
                  <span className="font-semibold text-ink">{idx + 1}.</span> [{ix.programLabel}]{' '}
                  {ix.description}
                </li>
              ))}
            </ol>
          ) : null}
        </div>
      </details>
    </li>
  );
}

export function TransactionReviewModal({
  bundle,
  isOpen,
  isExecuting,
  onClose,
  onConfirmSign,
}: TransactionReviewModalProps) {
  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isExecuting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isExecuting, isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  const allAllowed =
    bundle.transactions.length > 0 &&
    !bundle.targetMintPaused &&
    bundle.transactions.every((tx) => tx.decodedSummary.allowed);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="wysiwys-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/55 p-4 backdrop-blur-[2px]"
    >
      <div className="surface-card flex max-h-[90vh] w-full max-w-2xl flex-col rounded-sm border border-ink/25 bg-paper">
        <header className="flex items-center justify-between gap-3 border-b border-ink/15 px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2
              id="wysiwys-modal-title"
              className="font-sans text-sm font-bold tracking-tight text-ink"
            >
              Review &amp; Sign · {bundle.transactions.length} Tx
            </h2>
            <span className="rounded-xs border border-ink/15 bg-desk px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider text-ink-muted">
              WYSIWYS Wire Decode
            </span>
          </div>
          <button
            type="button"
            disabled={isExecuting}
            onClick={onClose}
            aria-label="Close transaction review"
            className="inline-flex h-8 w-8 items-center justify-center rounded-xs border border-ink/15 bg-paper text-ink-muted transition-colors hover:border-ink/40 hover:text-ink focus-visible:outline-2 focus-visible:outline-ink disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
          {bundle.targetMintPaused ? (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xs border border-stamp/50 bg-stamp-tint px-3 py-2 text-xs font-semibold text-stamp"
            >
              <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{bundle.targetStock} mint paused on-chain — signing blocked.</span>
            </div>
          ) : null}

          {bundle.highPriceImpactWarning ? (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xs border border-stamp/40 bg-stamp-tint px-3 py-2 text-xs text-stamp"
            >
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="font-semibold">{bundle.highPriceImpactWarning}</span>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xs border border-gold/50 bg-gold-tint px-3.5 py-2.5 text-xs">
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="font-sans text-base font-bold text-ink tabular-nums">
                Est. ~{bundle.estimatedTotalOutputUi}{' '}
                <span className="text-gold">{bundle.targetStock}</span>
              </span>
              <span className="font-mono text-[10px] text-ink-muted">
                Scaled UI · +{formatSolFromLamports(bundle.estimatedReclaimedLamports)} SOL rent
              </span>
            </div>
            <span className="inline-flex items-center gap-1 rounded-xs bg-paper px-2 py-0.5 font-sans text-[10px] font-semibold text-gain">
              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
              <span>Simulated</span>
            </span>
          </div>

          {bundle.demoted.length > 0 ? (
            <details className="rounded-xs border border-gold/45 bg-gold-tint/45 px-3 py-2 text-[11px]">
              <summary className="cursor-pointer font-sans font-semibold text-gold">
                Skipped safely ({bundle.demoted.length})
              </summary>
              <ul className="mt-1.5 space-y-1 text-ink">
                {bundle.demoted.map((item) => (
                  <li key={item.tokenAccount}>
                    <strong className="font-mono">
                      {truncatePlainText(item.symbol, 12, 'TOKEN')}
                    </strong>
                    : <span className="text-ink-muted">{item.reason}</span>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}

          {bundle.transactions.length === 0 ? (
            <p className="text-xs font-semibold text-stamp">
              No executable transactions remained after simulation.
            </p>
          ) : (
            <ul className="space-y-2">
              {bundle.transactions.map((tx) => (
                <DecodedTxCard
                  key={tx.id}
                  item={tx}
                  walletAddress={bundle.walletAddress}
                  targetStock={bundle.targetStock}
                />
              ))}
            </ul>
          )}
        </div>

        <footer className="space-y-2 border-t border-ink/15 px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isExecuting}
              onClick={onClose}
              className="h-10 rounded-sm border border-ink/20 bg-paper px-4 font-sans text-xs font-semibold text-ink transition-colors hover:border-ink/40 hover:bg-desk focus-visible:outline-2 focus-visible:outline-ink disabled:opacity-50"
            >
              Cancel
            </button>

            <button
              type="button"
              disabled={!allAllowed || isExecuting}
              onClick={onConfirmSign}
              className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-sm bg-ink px-4 font-sans text-xs font-semibold text-paper transition-colors hover:bg-ink/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isExecuting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>Awaiting Signature…</span>
                </>
              ) : (
                <>
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Approve &amp; Sign ({bundle.transactions.length} Tx)</span>
                </>
              )}
            </button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-ink-muted">
            <span className="truncate" title={BACKED_LEGAL_NOTICE}>
              {BACKED_LEGAL_NOTICE}
            </span>
            <span className="shrink-0 font-semibold text-ink">{COINGECKO_ATTRIBUTION}</span>
          </div>
        </footer>
      </div>
    </div>
  );
}
