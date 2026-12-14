'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Flame } from 'lucide-react';

interface HoldToConfirmButtonProps {
  disabled?: boolean;
  label: string;
  holdDurationMs?: number;
  burnCount: number;
  onConfirm: () => void;
}

export function HoldToConfirmButton({
  disabled = false,
  label,
  holdDurationMs = 1500,
  burnCount,
  onConfirm,
}: HoldToConfirmButtonProps) {
  const [progress, setProgress] = useState(0);
  const [isHolding, setIsHolding] = useState(false);
  const [assistiveChecked, setAssistiveChecked] = useState(false);

  const rafRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);
  const confirmedRef = useRef(false);
  const onConfirmRef = useRef(onConfirm);

  useEffect(() => {
    onConfirmRef.current = onConfirm;
  }, [onConfirm]);

  const stopHold = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setIsHolding(false);
    setProgress(0);
  }, []);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const tick = useCallback(
    (now: number) => {
      const elapsed = now - startTimeRef.current;
      const ratio = Math.min(1, elapsed / holdDurationMs);
      setProgress(ratio);

      if (ratio >= 1) {
        if (!confirmedRef.current) {
          confirmedRef.current = true;
          stopHold();
          onConfirmRef.current();
        }
        return;
      }

      rafRef.current = requestAnimationFrame(tick);
    },
    [holdDurationMs, stopHold],
  );

  const startHold = useCallback(() => {
    if (disabled || isHolding) {
      return;
    }
    confirmedRef.current = false;
    startTimeRef.current = performance.now();
    setIsHolding(true);
    setProgress(0);
    rafRef.current = requestAnimationFrame(tick);
  }, [disabled, isHolding, tick]);

  const holdSeconds = (holdDurationMs / 1000).toFixed(1);
  const pct = Math.round(progress * 100);

  return (
    <div className="space-y-2">
      <button
        type="button"
        disabled={disabled}
        aria-label={`${label}. Hold for ${holdSeconds} seconds to permanently burn ${burnCount} dead tokens.`}
        onPointerDown={(e) => {
          if (e.button !== 0 && e.pointerType === 'mouse') {
            return;
          }
          startHold();
        }}
        onPointerUp={stopHold}
        onPointerLeave={stopHold}
        onPointerCancel={stopHold}
        onKeyDown={(e) => {
          if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
            e.preventDefault();
            startHold();
          }
        }}
        onKeyUp={(e) => {
          if (e.key === ' ' || e.key === 'Enter') {
            e.preventDefault();
            stopHold();
          }
        }}
        onBlur={stopHold}
        className={`relative flex h-11 w-full select-none items-center justify-center overflow-hidden rounded-sm border border-ink bg-ink px-4 font-sans text-xs font-semibold tracking-wide text-paper shadow-xs transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-50 ${
          isHolding ? 'scale-[0.99]' : 'hover:bg-ink/92'
        }`}
      >
        <span
          aria-hidden="true"
          className="absolute inset-y-0 left-0 bg-stamp transition-none"
          style={{ width: `${pct}%` }}
        />
        <span className="relative z-10 inline-flex items-center justify-center gap-2">
          <Flame className="h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
          <span>
            {isHolding
              ? `Burning ${burnCount} Dead · ${pct}%`
              : `Hold ${holdSeconds}s · ${label}`}
          </span>
          <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        </span>
      </button>

      <div className="flex items-center justify-between gap-2 px-0.5 text-[10px] text-ink-muted">
        <label className="inline-flex cursor-pointer items-center gap-1.5 hover:text-ink">
          <input
            type="checkbox"
            checked={assistiveChecked}
            disabled={disabled}
            onChange={(e) => setAssistiveChecked(e.target.checked)}
            className="h-3 w-3 accent-stamp"
          />
          <span>Assistive confirm ({burnCount} burn)</span>
        </label>
        {assistiveChecked ? (
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              setAssistiveChecked(false);
              onConfirm();
            }}
            className="rounded-xs border border-stamp/50 bg-stamp-tint px-2 py-0.5 font-sans text-[10px] font-semibold text-stamp transition-colors hover:bg-stamp hover:text-paper focus-visible:outline-2 focus-visible:outline-ink disabled:opacity-50"
          >
            Confirm
          </button>
        ) : (
          <span>Space / Enter</span>
        )}
      </div>
    </div>
  );
}
