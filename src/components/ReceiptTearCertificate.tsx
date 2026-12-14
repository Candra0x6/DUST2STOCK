'use client';

import {
  ArrowRightLeft,
  CheckCircle2,
  ExternalLink,
  Flame,
  Printer,
  Scissors,
  Unlock,
} from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { BACKED_LEGAL_NOTICE, COINGECKO_ATTRIBUTION } from '@/lib/sweep/constants';
import type { SweepEvent } from '@/lib/sweep/types';
import {
  formatReceiptTimestamp,
  formatSolFromLamports,
  getTargetStockFullTitle,
  truncateAddress,
} from '@/components/receipt-utils';
import { SerratedEdge } from '@/components/ReceiptDecoration';

interface ReceiptTearCertificateProps {
  completedEvent: Extract<SweepEvent, { type: 'sweep_completed' }>;
  walletAddress: string;
  burnedCount?: number;
  swappedCount?: number;
  onPrintCertificate: () => void;
}

function GoldCertificateSeal({ ticker }: { ticker: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 80 80"
      className="mx-auto h-14 w-14 text-gold"
    >
      <circle
        cx="40"
        cy="40"
        r="36"
        fill="#fbf6e8"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeDasharray="4 2"
      />
      <circle
        cx="40"
        cy="40"
        r="29"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
      />
      <polygon
        points="40,14 44,24 55,24 46,31 49,42 40,35 31,42 34,31 25,24 36,24"
        fill="currentColor"
        opacity="0.18"
      />
      <text
        x="40"
        y="44"
        textAnchor="middle"
        fill="#171614"
        fontSize="11"
        fontWeight="700"
        letterSpacing="0.8"
      >
        {ticker}
      </text>
      <text
        x="40"
        y="55"
        textAnchor="middle"
        fill="currentColor"
        fontSize="6"
        fontWeight="700"
        letterSpacing="1.5"
      >
        CERTIFIED
      </text>
    </svg>
  );
}

export function ReceiptTearCertificate({
  completedEvent,
  walletAddress,
  burnedCount,
  swappedCount,
  onPrintCertificate,
}: ReceiptTearCertificateProps) {
  const prefersReducedMotion = useReducedMotion();
  const stockTitle = getTargetStockFullTitle(completedEvent.targetStock);
  const displayBurned = burnedCount ?? completedEvent.sweptTokenCount;
  const displaySwapped = swappedCount ?? completedEvent.confirmedCount;

  return (
    <section
      aria-label="Receipt tear and fractional stock certificate"
      className="mx-auto w-full max-w-2xl"
    >
      <div className="relative overflow-hidden py-1">
        <motion.div
          initial={prefersReducedMotion ? { opacity: 1 } : { y: 0, rotate: 0, opacity: 1 }}
          animate={
            prefersReducedMotion
              ? { opacity: 1 }
              : { y: -10, rotate: -1, opacity: 0.96 }
          }
          transition={
            prefersReducedMotion
              ? { duration: 0 }
              : { type: 'spring', stiffness: 180, damping: 20, delay: 0.08 }
          }
          className="border-x border-t border-paper-edge bg-paper px-5 pt-3.5 pb-1.5 font-mono"
        >
          <div className="flex items-center justify-between gap-2 text-[10px]">
            <span className="font-medium uppercase tracking-[0.16em] text-ink-muted">
              GRAVEYARD STUB · {truncateAddress(walletAddress)}
            </span>
            <span className="rubber-stamp -rotate-2 rounded-xs border-stamp/70 bg-stamp-tint px-2 py-0 text-[9px] text-stamp">
              SWEPT
            </span>
          </div>
          <div className="-mx-5 mt-2">
            <SerratedEdge position="bottom" />
          </div>
        </motion.div>

        <div
          className="my-2 flex items-center justify-center gap-2 font-mono text-[9px] font-bold uppercase tracking-[0.2em] text-gold"
          aria-hidden="true"
        >
          <span className="h-px flex-1 border-t border-dashed border-gold/70" />
          <Scissors className="h-3 w-3" />
          <span>CONFIRMED · DETACHED</span>
          <span className="h-px flex-1 border-t border-dashed border-gold/70" />
        </div>

        <motion.div
          initial={
            prefersReducedMotion
              ? { opacity: 0, y: 8 }
              : { opacity: 0, y: 24, rotate: 1.2, scale: 0.98 }
          }
          animate={
            prefersReducedMotion
              ? { opacity: 1, y: 0 }
              : { opacity: 1, y: 4, rotate: 0, scale: 1 }
          }
          transition={
            prefersReducedMotion
              ? { duration: 0.25 }
              : { type: 'spring', stiffness: 150, damping: 18, delay: 0.16 }
          }
          className="cert-guilloche surface-card rounded-sm border border-gold/80 p-2"
        >
          <div className="relative rounded-xs border border-gold/55 bg-paper/95 p-5 sm:p-6">
            <span
              aria-hidden="true"
              className="rubber-stamp absolute top-4 right-4 inline-flex rotate-2 items-center gap-1 rounded-xs border-gold/75 bg-gold-tint px-2 py-0.5 font-mono text-[9px] text-gold"
            >
              <CheckCircle2 className="h-3 w-3" />
              <span>SETTLED</span>
            </span>

            <div className="space-y-2 text-center">
              <GoldCertificateSeal ticker={completedEvent.targetStock} />
              <p className="font-sans text-[11px] font-semibold uppercase tracking-[0.18em] text-gold">
                Fractional Stock Certificate · {stockTitle}
              </p>
              <p className="font-sans text-3xl font-bold tracking-tight text-ink tabular-nums sm:text-4xl">
                Est. ~{completedEvent.receivedOutputUi}{' '}
                <span className="text-gold">{completedEvent.targetStock}</span>
              </p>
              <p className="font-mono text-[10px] text-ink-muted">
                Scaled UI · Mint {truncateAddress(completedEvent.targetMint)} ·{' '}
                {formatReceiptTimestamp(completedEvent.timestamp).slice(0, 16)} UTC
              </p>
            </div>

            <div className="mt-5 grid grid-cols-3 gap-2">
              <div className="rounded-xs border border-gold/35 bg-gold-tint/50 px-2.5 py-2 text-center">
                <div className="inline-flex items-center gap-1 font-sans text-[10px] font-semibold text-stamp">
                  <Flame className="h-3 w-3" aria-hidden="true" />
                  <span>Burned</span>
                </div>
                <p className="mt-0.5 font-mono text-sm font-bold text-ink tabular-nums">
                  {displayBurned}
                </p>
              </div>

              <div className="rounded-xs border border-gold/35 bg-gold-tint/50 px-2.5 py-2 text-center">
                <div className="inline-flex items-center gap-1 font-sans text-[10px] font-semibold text-ink">
                  <ArrowRightLeft className="h-3 w-3" aria-hidden="true" />
                  <span>Swapped</span>
                </div>
                <p className="mt-0.5 font-mono text-sm font-bold text-ink tabular-nums">
                  {displaySwapped}
                </p>
              </div>

              <div className="rounded-xs border border-gold/35 bg-gold-tint/50 px-2.5 py-2 text-center">
                <div className="inline-flex items-center gap-1 font-sans text-[10px] font-semibold text-gold">
                  <Unlock className="h-3 w-3" aria-hidden="true" />
                  <span>Rent</span>
                </div>
                <p className="mt-0.5 font-mono text-sm font-bold text-ink tabular-nums">
                  +{formatSolFromLamports(completedEvent.reclaimedLamports)} SOL
                </p>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2.5">
              <a
                href={`https://solscan.io/tx/${completedEvent.finalSignature}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-sm border border-gold/60 bg-paper px-4 font-sans text-xs font-semibold text-ink transition-colors hover:bg-gold-tint focus-visible:outline-2 focus-visible:outline-gold"
              >
                <span>Solscan</span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>

              <button
                type="button"
                onClick={onPrintCertificate}
                className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-sm bg-ink px-4 font-sans text-xs font-semibold text-paper transition-colors hover:bg-ink/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
              >
                <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Print 80 mm</span>
              </button>
            </div>

            {completedEvent.signatures.length > 1 ? (
              <details className="mt-3 border-t border-dashed border-gold/40 pt-2 text-[10px] text-ink-muted">
                <summary className="cursor-pointer font-sans font-semibold hover:text-ink">
                  All {completedEvent.signatures.length} confirmed transactions
                </summary>
                <ul className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 font-mono">
                  {completedEvent.signatures.map((sig, idx) => (
                    <li key={sig}>
                      <a
                        href={`https://solscan.io/tx/${sig}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-0.5 text-ink underline hover:text-stamp"
                      >
                        <span>
                          #{idx + 1} {truncateAddress(sig)}
                        </span>
                        <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                      </a>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}

            <footer className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-gold/45 pt-2.5 text-[10px] text-ink-muted">
              <p className="leading-snug">{BACKED_LEGAL_NOTICE}</p>
              <span className="shrink-0 font-semibold text-ink">{COINGECKO_ATTRIBUTION}</span>
            </footer>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
