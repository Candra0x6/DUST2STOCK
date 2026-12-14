'use client';

import {
  ArrowRightLeft,
  CheckCircle2,
  Circle,
  Coins,
  ExternalLink,
  Flame,
  Inbox,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { COINGECKO_ATTRIBUTION } from '@/lib/sweep/constants';
import type {
  BuiltBundle,
  SweepBatchKind,
  SweepErrorCode,
  SweepEvent,
} from '@/lib/sweep/types';
import { getBatchKindLabel, truncateAddress } from '@/components/receipt-utils';

type StepStatus = 'pending' | 'sending' | 'sent' | 'confirmed' | 'failed';

interface DerivedTxStep {
  id: string;
  index: number;
  kind: SweepBatchKind;
  accountCount: number;
  status: StepStatus;
  signature: string | null;
  slot: number | null;
  errorMessage: string | null;
}

interface ExecutionStepperProps {
  bundle: BuiltBundle;
  events: SweepEvent[];
  isExecuting: boolean;
  isBuilding: boolean;
  onRebuildBundle: () => void;
  onRetrySign: () => void;
}

function StepKindIcon({ kind }: { kind: SweepBatchKind }) {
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

function getRecoveryBanner(events: SweepEvent[]): {
  tone: 'red' | 'gold';
  title: string;
  body: string;
  action: 'rebuild' | 'retry' | 'none';
  signature: string | null;
} | null {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const ev = events[i];
    if (ev.type === 'sweep_completed') {
      return null;
    }
    if (ev.type === 'signing_rejected') {
      return {
        tone: 'gold',
        title: 'Signature Declined',
        body: 'No further transactions submitted. Retry signing or edit receipt selection.',
        action: 'retry',
        signature: null,
      };
    }
    if (ev.type === 'tx_failed') {
      const code: SweepErrorCode = ev.errorCode;
      if (code === 'blockhash_expired') {
        return {
          tone: 'red',
          title: 'Blockhash Expired',
          body: 'Rebuild a fresh bundle with a new blockhash to continue.',
          action: 'rebuild',
          signature: ev.signature,
        };
      }
      if (code === 'rpc_rate_limited') {
        return {
          tone: 'gold',
          title: 'RPC Rate Limited (429)',
          body: 'Verify tx status on Solscan before retrying or rebuilding.',
          action: 'rebuild',
          signature: ev.signature,
        };
      }
      if (code === 'mint_paused') {
        return {
          tone: 'red',
          title: 'Target Mint Paused',
          body: 'Destination xStock mint is paused on-chain. Pick another target.',
          action: 'none',
          signature: ev.signature,
        };
      }
      return {
        tone: 'red',
        title: 'Execution Halted',
        body: ev.message,
        action: ev.recoverable ? 'rebuild' : 'none',
        signature: ev.signature,
      };
    }
  }
  return null;
}

function EventLogRow({ event }: { event: SweepEvent }) {
  const timeLabel = event.timestamp.slice(11, 19);
  switch (event.type) {
    case 'bundle_ready':
      return (
        <span>
          [{timeLabel}] Bundle simulated ({event.transactionCount} tx).
        </span>
      );
    case 'signing_requested':
      return (
        <span>
          [{timeLabel}] Awaiting signature ({event.transactionCount} tx).
        </span>
      );
    case 'signing_rejected':
      return (
        <span className="text-stamp">
          [{timeLabel}] Declined: {event.message}
        </span>
      );
    case 'tx_sending':
      return (
        <span>
          [{timeLabel}] Sending tx {event.index + 1}/{event.total} ({getBatchKindLabel(event.kind)}).
        </span>
      );
    case 'tx_sent':
      return (
        <span className="inline-flex flex-wrap items-center gap-1.5">
          <span>
            [{timeLabel}] Sent tx {event.index + 1}/{event.total}:
          </span>
          <a
            href={`https://solscan.io/tx/${event.signature}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 font-semibold text-ink underline hover:text-stamp"
          >
            <span>{truncateAddress(event.signature)}</span>
            <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
          </a>
        </span>
      );
    case 'tx_confirmed':
      return (
        <span className="inline-flex flex-wrap items-center gap-1.5 font-semibold text-ink">
          <span>
            [{timeLabel}] Confirmed {event.index + 1}/{event.total} (slot {event.slot}):
          </span>
          <a
            href={`https://solscan.io/tx/${event.signature}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 underline hover:text-stamp"
          >
            <span>{truncateAddress(event.signature)}</span>
            <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
          </a>
        </span>
      );
    case 'tx_failed':
      return (
        <span className="inline-flex flex-wrap items-center gap-1.5 text-stamp">
          <span>
            [{timeLabel}] Failed {event.index + 1}/{event.total} ({event.errorCode}): {event.message}
          </span>
          {event.signature ? (
            <a
              href={`https://solscan.io/tx/${event.signature}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-0.5 font-semibold text-ink underline hover:text-stamp"
            >
              <span>{truncateAddress(event.signature)}</span>
              <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
            </a>
          ) : null}
        </span>
      );
    case 'sweep_completed':
      return (
        <span className="font-bold text-gold">
          [{timeLabel}] Completed · Est. ~{event.receivedOutputUi} {event.targetStock}.
        </span>
      );
    case 'sweep_aborted':
      return (
        <span className="text-stamp">
          [{timeLabel}] Halted ({event.confirmedSignatures.length} confirmed): {event.message}
        </span>
      );
  }
}

export function ExecutionStepper({
  bundle,
  events,
  isExecuting,
  isBuilding,
  onRebuildBundle,
  onRetrySign,
}: ExecutionStepperProps) {
  const steps: DerivedTxStep[] = bundle.transactions.map((tx) => ({
    id: tx.id,
    index: tx.index,
    kind: tx.kind,
    accountCount: tx.tokenAccounts.length,
    status: 'pending',
    signature: null,
    slot: null,
    errorMessage: null,
  }));

  for (const ev of events) {
    if (
      ev.type === 'tx_sending' ||
      ev.type === 'tx_sent' ||
      ev.type === 'tx_confirmed' ||
      ev.type === 'tx_failed'
    ) {
      const target = steps.find((s) => s.id === ev.txId);
      if (!target) {
        continue;
      }
      if (ev.type === 'tx_sending') {
        target.status = 'sending';
      } else if (ev.type === 'tx_sent') {
        target.status = 'sent';
        target.signature = ev.signature;
      } else if (ev.type === 'tx_confirmed') {
        target.status = 'confirmed';
        target.signature = ev.signature;
        target.slot = ev.slot;
      } else if (ev.type === 'tx_failed') {
        target.status = 'failed';
        target.signature = ev.signature;
        target.errorMessage = ev.message;
      }
    }
  }

  const recovery = getRecoveryBanner(events);
  const confirmedCount = steps.filter((s) => s.status === 'confirmed').length;
  const pct = steps.length > 0 ? Math.round((confirmedCount / steps.length) * 100) : 0;

  return (
    <section
      aria-live="polite"
      aria-label="Sweep execution progress"
      className="surface-card w-full space-y-3 rounded-sm border border-ink/20 bg-paper p-4"
    >
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="font-sans text-xs font-bold uppercase tracking-wider text-ink">
              Execution · {confirmedCount}/{steps.length}
            </h3>
            <span className="rounded-xs border border-ink/15 bg-desk px-1.5 py-0.5 font-mono text-[10px] font-semibold text-ink tabular-nums">
              {pct}%
            </span>
          </div>
          <span className="text-[10px] text-ink-muted">{COINGECKO_ATTRIBUTION}</span>
        </div>

        <div aria-hidden="true" className="h-1.5 w-full overflow-hidden rounded-full bg-ink/10">
          <div
            className="h-full bg-gold transition-all"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      {recovery ? (
        <div
          role="alert"
          className={`space-y-2 rounded-xs border p-3 text-xs ${
            recovery.tone === 'red'
              ? 'border-stamp/40 bg-stamp-tint text-stamp'
              : 'border-gold/50 bg-gold-tint text-ink'
          }`}
        >
          <div className="flex items-start gap-2">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <p className="font-sans font-bold">{recovery.title}</p>
              <p className="mt-0.5 text-[11px] text-ink">{recovery.body}</p>
            </div>
          </div>

          {recovery.action !== 'none' || recovery.signature ? (
            <div className="flex flex-wrap items-center gap-2">
              {recovery.signature ? (
                <a
                  href={`https://solscan.io/tx/${recovery.signature}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-xs border border-ink/25 bg-paper px-2.5 py-1 font-mono text-[10px] font-semibold text-ink hover:border-ink focus-visible:outline-2 focus-visible:outline-ink"
                >
                  <span>Solscan ({truncateAddress(recovery.signature)})</span>
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              ) : null}
              {recovery.action === 'rebuild' ? (
                <button
                  type="button"
                  disabled={isBuilding || isExecuting}
                  onClick={onRebuildBundle}
                  className="inline-flex items-center gap-1.5 rounded-xs bg-ink px-2.5 py-1 font-sans text-[11px] font-semibold text-paper hover:bg-ink/90 focus-visible:outline-2 focus-visible:outline-ink disabled:opacity-50"
                >
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                  <span>{isBuilding ? 'Rebuilding…' : 'Rebuild Fresh Bundle'}</span>
                </button>
              ) : recovery.action === 'retry' ? (
                <button
                  type="button"
                  disabled={isExecuting}
                  onClick={onRetrySign}
                  className="inline-flex items-center gap-1.5 rounded-xs bg-ink px-2.5 py-1 font-sans text-[11px] font-semibold text-paper hover:bg-ink/90 focus-visible:outline-2 focus-visible:outline-ink disabled:opacity-50"
                >
                  <span>Retry Wallet Signature</span>
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      <ol className="space-y-1.5">
        {steps.map((step) => (
          <li
            key={step.id}
            className={`flex flex-wrap items-center justify-between gap-2 rounded-xs border px-3 py-2 text-xs ${
              step.status === 'confirmed'
                ? 'border-gold/50 bg-gold-tint/45'
                : step.status === 'failed'
                  ? 'border-stamp/45 bg-stamp-tint/60'
                  : 'border-ink/15 bg-paper'
            }`}
          >
            <div className="flex min-w-0 items-center gap-2">
              {step.status === 'confirmed' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-gold" aria-hidden="true" />
              ) : step.status === 'failed' ? (
                <XCircle className="h-4 w-4 shrink-0 text-stamp" aria-hidden="true" />
              ) : step.status === 'sending' || step.status === 'sent' ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-ink" aria-hidden="true" />
              ) : (
                <Circle className="h-4 w-4 shrink-0 text-rule" aria-hidden="true" />
              )}

              <StepKindIcon kind={step.kind} />

              <span className="font-sans font-semibold text-ink">
                #{step.index + 1} {getBatchKindLabel(step.kind)}
              </span>

              {step.accountCount > 0 ? (
                <span className="font-mono text-[10px] text-ink-muted">
                  ({step.accountCount})
                </span>
              ) : null}
            </div>

            <div className="flex items-center gap-2 text-[10px]">
              {step.signature ? (
                <a
                  href={`https://solscan.io/tx/${step.signature}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-0.5 font-mono font-semibold text-ink underline hover:text-stamp"
                >
                  <span>{truncateAddress(step.signature)}</span>
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              ) : null}

              <span
                className={`rounded-xs border px-1.5 py-0.5 font-sans text-[10px] font-semibold ${
                  step.status === 'confirmed'
                    ? 'border-gold/50 bg-paper text-gold'
                    : step.status === 'failed'
                      ? 'border-stamp/45 bg-paper text-stamp'
                      : 'border-ink/15 bg-desk text-ink-muted'
                }`}
              >
                {step.status === 'confirmed'
                  ? 'Confirmed'
                  : step.status === 'sent'
                    ? 'Confirming'
                    : step.status === 'sending'
                      ? 'Signing'
                      : step.status === 'failed'
                        ? 'Failed'
                        : 'Queued'}
              </span>
            </div>

            {step.errorMessage ? (
              <p className="w-full pl-6 text-[10px] font-semibold text-stamp">
                {step.errorMessage}
              </p>
            ) : null}
          </li>
        ))}
      </ol>

      <details className="border-t border-dashed border-ink/15 pt-2">
        <summary className="cursor-pointer select-none font-sans text-[10px] font-semibold text-ink-muted hover:text-ink">
          Event log ({events.length})
        </summary>
        <ul className="mt-2 space-y-1 font-mono text-[10px] text-ink-muted">
          {events.map((ev, idx) => (
            <li key={`${ev.type}_${ev.timestamp}_${idx}`}>
              <EventLogRow event={ev} />
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
