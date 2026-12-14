'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  getBase64EncodedWireTransaction,
  getBase64Encoder,
  getTransactionDecoder,
  type Signature,
} from '@solana/kit';
import { type WalletSession } from '@solana/client';
import {
  useSolanaClient,
  useWalletConnection,
  useWalletSession,
} from '@solana/react-hooks';
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  EyeOff,
  FileText,
  Flame,
  Info,
  Landmark,
  Loader2,
  RefreshCw,
  Skull,
  Sparkles,
  Unlock,
  Wallet,
  Zap,
} from 'lucide-react';
import { ExecutionStepper } from '@/components/ExecutionStepper';
import { GraveyardReceipt } from '@/components/GraveyardReceipt';
import { HoldToConfirmButton } from '@/components/HoldToConfirmButton';
import { ReceiptTearCertificate } from '@/components/ReceiptTearCertificate';
import { RwaSelector } from '@/components/RwaSelector';
import { TransactionReviewModal } from '@/components/TransactionReviewModal';
import {
  buildPrintPayloadFromSweep,
  formatSolFromLamports,
  formatUsd,
  getDemoFixtureSnapshot,
  parseApiError,
  savePrintPayload,
  truncateAddress,
} from '@/components/receipt-utils';
import { COINGECKO_ATTRIBUTION, PINNED_RWAS } from '@/lib/sweep/constants';
import { planSweep } from '@/lib/sweep/plan';
import type {
  BuiltBundle,
  RwaMarketItem,
  SweepErrorCode,
  SweepEvent,
  SweepPlan,
  TargetStockSymbol,
  WalletSnapshot,
} from '@/lib/sweep/types';

type WalletSessionTransaction = Parameters<NonNullable<WalletSession['signTransaction']>>[0];

function decodeUnsignedWireTransaction(serializedBase64: string): WalletSessionTransaction {
  const bytes = getBase64Encoder().encode(serializedBase64);
  const decoded = getTransactionDecoder().decode(bytes);
  return decoded as unknown as WalletSessionTransaction;
}

function classifyExecutionError(err: unknown): {
  code: SweepErrorCode;
  message: string;
  recoverable: boolean;
  isUserRejection: boolean;
} {
  const message = err instanceof Error ? err.message : String(err);
  const lower = message.toLowerCase();
  if (
    lower.includes('reject') ||
    lower.includes('cancel') ||
    lower.includes('declined') ||
    lower.includes('denied') ||
    lower.includes('user refused')
  ) {
    return {
      code: 'wallet_error',
      message: message.slice(0, 200),
      recoverable: true,
      isUserRejection: true,
    };
  }
  if (lower.includes('blockhash') || lower.includes('expired')) {
    return {
      code: 'blockhash_expired',
      message: message.slice(0, 200),
      recoverable: true,
      isUserRejection: false,
    };
  }
  if (lower.includes('429') || lower.includes('rate')) {
    return {
      code: 'rpc_rate_limited',
      message: message.slice(0, 200),
      recoverable: true,
      isUserRejection: false,
    };
  }
  if (lower.includes('paused')) {
    return {
      code: 'mint_paused',
      message: message.slice(0, 200),
      recoverable: false,
      isUserRejection: false,
    };
  }
  if (lower.includes('on-chain transaction error')) {
    return {
      code: 'simulation_failed',
      message: message.slice(0, 200),
      recoverable: false,
      isUserRejection: false,
    };
  }
  return {
    code: 'unknown',
    message: message.slice(0, 200),
    recoverable: true,
    isUserRejection: false,
  };
}

function sleepWithAbort(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('Aborted'));
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('Aborted'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

async function pollSignatureConfirmation(
  rpc: ReturnType<typeof useSolanaClient>['runtime']['rpc'],
  sig: Signature,
  signal: AbortSignal,
): Promise<{ slot: number }> {
  const maxAttempts = 30;
  let consecutiveRpcErrors = 0;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    if (signal.aborted) {
      throw new Error('Confirmation aborted');
    }

    try {
      const response = await rpc
        .getSignatureStatuses([sig], { searchTransactionHistory: true })
        .send({ abortSignal: signal });
      consecutiveRpcErrors = 0;
      const status = response.value[0];
      if (status) {
        if (status.err !== null) {
          const errText = JSON.stringify(status.err, (_k, v) =>
            typeof v === 'bigint' ? v.toString() : v,
          );
          throw new Error(`On-chain transaction error: ${errText}`);
        }
        if (
          status.err === null &&
          (status.confirmationStatus === 'confirmed' ||
            status.confirmationStatus === 'finalized')
        ) {
          return { slot: Number(status.slot) };
        }
      }
    } catch (err) {
      if (signal.aborted) {
        throw err;
      }
      if (err instanceof Error && err.message.startsWith('On-chain transaction error:')) {
        throw err;
      }
      consecutiveRpcErrors += 1;
      if (consecutiveRpcErrors >= 5) {
        throw new Error(
          'RPC rate limit (429) while confirming transaction; verify status on Solscan before retrying.',
        );
      }
    }

    await sleepWithAbort(1500, signal);
  }

  throw new Error('Confirmation timed out on public RPC; check Solscan for status.');
}

function getDefaultSelectedAccounts(plan: SweepPlan): string[] {
  return plan.items
    .filter((item) => item.action !== 'skip' && item.preselected)
    .map((item) => item.holding.tokenAccount);
}

function formatCompactSol(lamports: number): string {
  return (lamports / 1_000_000_000).toFixed(3);
}

function estimateTargetStockUi(
  snapshot: WalletSnapshot | null,
  plan: SweepPlan | null,
  targetPriceUsd: number | null,
): string | null {
  if (!snapshot || !plan || targetPriceUsd === null || targetPriceUsd <= 0) {
    return null;
  }
  const wsolHolding = snapshot.holdings.find(
    (h) => h.isNativeWrappedSol && h.priceUsd !== null && h.priceUsd > 0,
  );
  const solPriceUsd = wsolHolding?.priceUsd ?? 140;
  const netRentSol = Math.max(0, plan.summary.estimatedNetRentForBuyLamports) / 1_000_000_000;
  const totalEstUsd = plan.summary.estimatedSwapInputUsd + netRentSol * solPriceUsd;
  if (totalEstUsd <= 0) {
    return '0.000';
  }
  const qty = totalEstUsd / targetPriceUsd;
  return qty >= 0.01 ? qty.toFixed(3) : qty.toFixed(4);
}

function MiniCertificateCrest({ ticker }: { ticker: TargetStockSymbol }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 64 64"
      className="mx-auto h-11 w-11 text-gold"
    >
      <circle
        cx="32"
        cy="32"
        r="29"
        fill="#fbf6e8"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeDasharray="3 2"
      />
      <circle
        cx="32"
        cy="32"
        r="23"
        fill="none"
        stroke="currentColor"
        strokeWidth="1"
      />
      <polygon
        points="32,12 35,20 44,20 37,25 39,34 32,29 25,34 27,25 20,20 29,20"
        fill="currentColor"
        opacity="0.16"
      />
      <text
        x="32"
        y="36"
        textAnchor="middle"
        fill="#171614"
        fontSize="10"
        fontWeight="700"
        letterSpacing="0.5"
      >
        {ticker}
      </text>
      <text
        x="32"
        y="46"
        textAnchor="middle"
        fill="currentColor"
        fontSize="5"
        fontWeight="700"
        letterSpacing="1.2"
      >
        XSTOCK
      </text>
    </svg>
  );
}

export function SweepTerminal() {
  const router = useRouter();
  const session = useWalletSession();
  const client = useSolanaClient();
  const { connectors, connect, connecting } = useWalletConnection();

  const walletAddress = session?.account.address.toString() ?? null;

  const [targetStock, setTargetStock] = useState<TargetStockSymbol>('SPYx');
  const [rwaMarkets, setRwaMarkets] = useState<RwaMarketItem[]>([]);
  const [showDemoReceipt, setShowDemoReceipt] = useState(false);
  const [demoSelectedAccounts, setDemoSelectedAccounts] = useState<string[] | undefined>(
    undefined,
  );

  const [liveSnapshot, setLiveSnapshot] = useState<WalletSnapshot | null>(null);
  const [livePlan, setLivePlan] = useState<SweepPlan | null>(null);
  const [liveSelectedAccounts, setLiveSelectedAccounts] = useState<string[]>([]);

  const [bundle, setBundle] = useState<BuiltBundle | null>(null);
  const [isReviewModalOpen, setIsReviewModalOpen] = useState(false);
  const [events, setEvents] = useState<SweepEvent[]>([]);

  const [isScanning, setIsScanning] = useState(false);
  const [isPlanning, setIsPlanning] = useState(false);
  const [isBuilding, setIsBuilding] = useState(false);
  const [isExecuting, setIsExecuting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const planSeqRef = useRef(0);
  const executionAbortRef = useRef<AbortController | null>(null);

  const isDemoMode = !walletAddress;

  const demoSnapshot = useMemo(() => getDemoFixtureSnapshot(), []);
  const demoPlan = useMemo(
    () =>
      planSweep(demoSnapshot, {
        targetStock,
        ...(demoSelectedAccounts !== undefined
          ? { selectedTokenAccounts: demoSelectedAccounts }
          : {}),
      }),
    [demoSelectedAccounts, demoSnapshot, targetStock],
  );

  const activeSnapshot = isDemoMode ? (showDemoReceipt ? demoSnapshot : null) : liveSnapshot;
  const activePlan = isDemoMode ? (showDemoReceipt ? demoPlan : null) : livePlan;

  const activeSelectedAccounts = useMemo(() => {
    if (isDemoMode) {
      return demoSelectedAccounts ?? getDefaultSelectedAccounts(demoPlan);
    }
    return liveSelectedAccounts;
  }, [demoPlan, demoSelectedAccounts, isDemoMode, liveSelectedAccounts]);

  const selectedSet = useMemo(() => new Set(activeSelectedAccounts), [activeSelectedAccounts]);

  const appendEvent = useCallback((event: SweepEvent) => {
    setEvents((prev) => [...prev, event]);
  }, []);

  const requestPlan = useCallback(
    async (
      targetSnapshot: WalletSnapshot,
      nextTarget: TargetStockSymbol,
      selectedTokenAccounts?: string[],
    ): Promise<SweepPlan | null> => {
      const seq = planSeqRef.current + 1;
      planSeqRef.current = seq;
      setIsPlanning(true);
      setErrorMessage(null);

      try {
        const res = await fetch('/api/plan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            snapshot: targetSnapshot,
            options: {
              targetStock: nextTarget,
              ...(selectedTokenAccounts !== undefined ? { selectedTokenAccounts } : {}),
            },
          }),
        });

        const payload: unknown = await res.json();
        if (seq !== planSeqRef.current) {
          return null;
        }
        if (!res.ok) {
          throw new Error(parseApiError(payload, `Plan failed with HTTP ${res.status}`));
        }

        const nextPlan = payload as SweepPlan;
        setLivePlan(nextPlan);
        if (selectedTokenAccounts === undefined) {
          setLiveSelectedAccounts(getDefaultSelectedAccounts(nextPlan));
        }
        return nextPlan;
      } catch (err) {
        if (seq === planSeqRef.current) {
          setErrorMessage(err instanceof Error ? err.message : 'Unable to plan sweep.');
        }
        return null;
      } finally {
        if (seq === planSeqRef.current) {
          setIsPlanning(false);
        }
      }
    },
    [],
  );

  const handleScanWallet = useCallback(
    async (overrideAddress?: string, overrideTarget?: TargetStockSymbol) => {
      const addr = overrideAddress ?? walletAddress;
      if (!addr) {
        return;
      }
      const planTarget = overrideTarget ?? targetStock;

      setIsScanning(true);
      setErrorMessage(null);
      setBundle(null);
      setIsReviewModalOpen(false);
      setEvents([]);

      try {
        const res = await fetch('/api/scan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            walletAddress: addr,
            includePnl: true,
          }),
        });
        const payload: unknown = await res.json();
        if (!res.ok) {
          throw new Error(parseApiError(payload, `Scan failed with HTTP ${res.status}`));
        }
        const scannedSnapshot = payload as WalletSnapshot;
        setLiveSnapshot(scannedSnapshot);
        await requestPlan(scannedSnapshot, planTarget);
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'Unable to scan wallet.');
      } finally {
        setIsScanning(false);
      }
    },
    [requestPlan, targetStock, walletAddress],
  );

  useEffect(() => {
    executionAbortRef.current?.abort();
    executionAbortRef.current = null;
    setLiveSnapshot(null);
    setLivePlan(null);
    setLiveSelectedAccounts([]);
    setBundle(null);
    setIsReviewModalOpen(false);
    setEvents([]);
    setErrorMessage(null);
    setIsScanning(false);
    setIsPlanning(false);
    setIsBuilding(false);
    setIsExecuting(false);

    if (walletAddress) {
      void handleScanWallet(walletAddress, targetStock);
    }
  }, [walletAddress]);

  const handleSelectTarget = useCallback(
    (nextTarget: TargetStockSymbol) => {
      if (isBuilding || isExecuting || nextTarget === targetStock) {
        return;
      }
      setTargetStock(nextTarget);
      setBundle(null);
      setIsReviewModalOpen(false);
      setEvents([]);
      setErrorMessage(null);

      if (!isDemoMode && liveSnapshot) {
        void requestPlan(liveSnapshot, nextTarget, liveSelectedAccounts);
      }
    },
    [
      isBuilding,
      isDemoMode,
      isExecuting,
      liveSelectedAccounts,
      liveSnapshot,
      requestPlan,
      targetStock,
    ],
  );

  const handleToggleAccount = useCallback(
    (tokenAccount: string) => {
      if (!activePlan || isExecuting || isBuilding) {
        return;
      }
      const targetItem = activePlan.items.find((i) => i.holding.tokenAccount === tokenAccount);
      if (!targetItem || targetItem.action === 'skip') {
        return;
      }

      const nextSet = new Set(activeSelectedAccounts);
      if (nextSet.has(tokenAccount)) {
        nextSet.delete(tokenAccount);
      } else {
        nextSet.add(tokenAccount);
      }
      const nextSelected = Array.from(nextSet);

      if (isDemoMode) {
        setDemoSelectedAccounts(nextSelected);
        return;
      }

      setLiveSelectedAccounts(nextSelected);
      setBundle(null);
      setIsReviewModalOpen(false);
      setEvents([]);
      if (liveSnapshot) {
        void requestPlan(liveSnapshot, targetStock, nextSelected);
      }
    },
    [
      activePlan,
      activeSelectedAccounts,
      isBuilding,
      isDemoMode,
      isExecuting,
      liveSnapshot,
      requestPlan,
      targetStock,
    ],
  );

  const handleBuildBundle = useCallback(async () => {
    if (!livePlan || isDemoMode || isBuilding || isExecuting) {
      return;
    }
    setIsBuilding(true);
    setErrorMessage(null);
    setBundle(null);
    setEvents([]);

    try {
      const res = await fetch('/api/build', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan: livePlan }),
      });
      const payload: unknown = await res.json();
      if (!res.ok) {
        throw new Error(parseApiError(payload, `Build failed with HTTP ${res.status}`));
      }
      const built = payload as BuiltBundle;
      setBundle(built);
      appendEvent({
        type: 'bundle_ready',
        bundleId: built.bundleId,
        transactionCount: built.transactions.length,
        timestamp: new Date().toISOString(),
      });
      setIsReviewModalOpen(true);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to build transactions.');
    } finally {
      setIsBuilding(false);
    }
  }, [appendEvent, isBuilding, isDemoMode, isExecuting, livePlan]);

  const handleSignAndExecute = useCallback(async () => {
    if (!bundle || !session || isExecuting) {
      return;
    }
    if (session.account.address.toString() !== bundle.walletAddress) {
      setErrorMessage('Connected wallet does not match the built bundle owner.');
      return;
    }
    if (bundle.targetMintPaused) {
      setErrorMessage(
        `Target stock mint (${bundle.targetStock}) is paused on-chain. Execution blocked.`,
      );
      return;
    }
    const disallowedTx = bundle.transactions.find((t) => !t.decodedSummary.allowed);
    if (disallowedTx) {
      setErrorMessage(
        `Transaction #${disallowedTx.index + 1} failed allowlist validation and cannot be signed.`,
      );
      return;
    }

    setIsReviewModalOpen(false);
    const abortController = new AbortController();
    executionAbortRef.current = abortController;
    setIsExecuting(true);
    setErrorMessage(null);

    const total = bundle.transactions.length;
    const confirmed: string[] = [];

    appendEvent({
      type: 'signing_requested',
      bundleId: bundle.bundleId,
      mode: 'sequential',
      transactionCount: total,
      timestamp: new Date().toISOString(),
    });

    try {
      for (const txItem of bundle.transactions) {
        if (abortController.signal.aborted) {
          break;
        }

        appendEvent({
          type: 'tx_sending',
          bundleId: bundle.bundleId,
          txId: txItem.id,
          index: txItem.index,
          total,
          kind: txItem.kind,
          timestamp: new Date().toISOString(),
        });

        const decodedTx = decodeUnsignedWireTransaction(txItem.serializedBase64);
        let signature: Signature;

        try {
          if (session.sendTransaction) {
            signature = await session.sendTransaction(decodedTx, {
              commitment: 'confirmed',
            });
          } else if (session.signTransaction) {
            const signedTx = await session.signTransaction(decodedTx);
            const wireBase64 = getBase64EncodedWireTransaction(signedTx);
            signature = await client.runtime.rpc
              .sendTransaction(wireBase64, {
                encoding: 'base64',
                preflightCommitment: 'confirmed',
              })
              .send({ abortSignal: abortController.signal });
          } else {
            throw new Error(
              'Connected wallet session supports neither signAndSendTransaction nor signTransaction.',
            );
          }
        } catch (walletErr) {
          const classified = classifyExecutionError(walletErr);
          if (classified.isUserRejection) {
            appendEvent({
              type: 'signing_rejected',
              bundleId: bundle.bundleId,
              message: classified.message,
              timestamp: new Date().toISOString(),
            });
          } else {
            appendEvent({
              type: 'tx_failed',
              bundleId: bundle.bundleId,
              txId: txItem.id,
              index: txItem.index,
              total,
              signature: null,
              errorCode: classified.code,
              message: classified.message,
              recoverable: classified.recoverable,
              timestamp: new Date().toISOString(),
            });
          }
          appendEvent({
            type: 'sweep_aborted',
            bundleId: bundle.bundleId,
            confirmedSignatures: [...confirmed],
            failedTxId: txItem.id,
            message: classified.message,
            timestamp: new Date().toISOString(),
          });
          setErrorMessage(classified.message);
          return;
        }

        const sigStr = signature.toString();
        appendEvent({
          type: 'tx_sent',
          bundleId: bundle.bundleId,
          txId: txItem.id,
          index: txItem.index,
          total,
          signature: sigStr,
          timestamp: new Date().toISOString(),
        });

        try {
          const { slot } = await pollSignatureConfirmation(
            client.runtime.rpc,
            signature,
            abortController.signal,
          );
          confirmed.push(sigStr);
          appendEvent({
            type: 'tx_confirmed',
            bundleId: bundle.bundleId,
            txId: txItem.id,
            index: txItem.index,
            total,
            signature: sigStr,
            slot,
            timestamp: new Date().toISOString(),
          });
        } catch (confirmErr) {
          const classified = classifyExecutionError(confirmErr);
          appendEvent({
            type: 'tx_failed',
            bundleId: bundle.bundleId,
            txId: txItem.id,
            index: txItem.index,
            total,
            signature: sigStr,
            errorCode: classified.code,
            message: classified.message,
            recoverable: classified.recoverable,
            timestamp: new Date().toISOString(),
          });
          appendEvent({
            type: 'sweep_aborted',
            bundleId: bundle.bundleId,
            confirmedSignatures: [...confirmed],
            failedTxId: txItem.id,
            message: classified.message,
            timestamp: new Date().toISOString(),
          });
          setErrorMessage(classified.message);
          return;
        }
      }

      if (confirmed.length === total && total > 0) {
        const sweptCount = bundle.transactions.reduce(
          (sum, tx) => sum + tx.tokenAccounts.length,
          0,
        );
        appendEvent({
          type: 'sweep_completed',
          bundleId: bundle.bundleId,
          signatures: [...confirmed],
          confirmedCount: confirmed.length,
          failedCount: 0,
          targetStock: bundle.targetStock,
          targetMint: bundle.targetMint,
          receivedOutputUi: bundle.estimatedTotalOutputUi,
          reclaimedLamports: bundle.estimatedReclaimedLamports,
          sweptTokenCount: sweptCount,
          finalSignature: confirmed[confirmed.length - 1],
          timestamp: new Date().toISOString(),
        });
      }
    } finally {
      setIsExecuting(false);
    }
  }, [appendEvent, bundle, client.runtime.rpc, isExecuting, session]);

  const sweepCompletedEvent = useMemo(() => {
    for (let i = events.length - 1; i >= 0; i -= 1) {
      if (events[i].type === 'sweep_completed') {
        return events[i] as Extract<SweepEvent, { type: 'sweep_completed' }>;
      }
    }
    return null;
  }, [events]);

  const selectedBurnCount = useMemo(() => {
    if (!activePlan) {
      return 0;
    }
    return activePlan.items.filter(
      (item) =>
        item.action === 'burn_and_close' && selectedSet.has(item.holding.tokenAccount),
    ).length;
  }, [activePlan, selectedSet]);

  const requiresBurnHoldConfirm = Boolean(
    activePlan && (activePlan.summary.requiresBurnHoldConfirm || selectedBurnCount > 0),
  );

  const selectedMarket = useMemo(
    () => rwaMarkets.find((m) => m.symbol === targetStock) ?? null,
    [rwaMarkets, targetStock],
  );

  const estimatedTargetUi = useMemo(
    () =>
      estimateTargetStockUi(activeSnapshot, activePlan, selectedMarket?.priceUsd ?? null),
    [activePlan, activeSnapshot, selectedMarket?.priceUsd],
  );

  const handleOpenPrintPage = useCallback(() => {
    if (activeSnapshot && activePlan) {
      const payload = buildPrintPayloadFromSweep(
        activeSnapshot,
        activePlan,
        sweepCompletedEvent,
        isDemoMode ? 'demo' : 'live',
      );
      savePrintPayload(payload);
    }
    router.push('/receipt/print');
  }, [activePlan, activeSnapshot, isDemoMode, router, sweepCompletedEvent]);

  const handleDemoConnectClick = useCallback(() => {
    if (connectors.length > 0) {
      void connect(connectors[0].id);
      return;
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [connect, connectors]);

  const ctaLabel = isBuilding ? 'Simulating…' : `Sweep to ${targetStock}`;
  const isDisconnectedEmpty = isDemoMode && !showDemoReceipt;

  return (
    <div className="space-y-6">
      {errorMessage ? (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-sm border border-stamp/40 bg-stamp-tint px-3.5 py-2.5 text-xs text-stamp"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="font-semibold">{errorMessage}</span>
        </div>
      ) : null}

      {sweepCompletedEvent && activeSnapshot ? (
        <ReceiptTearCertificate
          completedEvent={sweepCompletedEvent}
          walletAddress={activeSnapshot.walletAddress}
          burnedCount={activePlan?.summary.selectedBurnCount}
          swappedCount={activePlan?.summary.selectedSwapCount}
          onPrintCertificate={handleOpenPrintPage}
        />
      ) : null}

      {bundle && events.length > 0 ? (
        <ExecutionStepper
          bundle={bundle}
          events={events}
          isExecuting={isExecuting}
          isBuilding={isBuilding}
          onRebuildBundle={() => void handleBuildBundle()}
          onRetrySign={() => setIsReviewModalOpen(true)}
        />
      ) : null}

      {isDisconnectedEmpty ? (
        <section className="surface-card mx-auto flex w-full max-w-2xl flex-col items-center gap-6 rounded-sm border border-ink/15 bg-paper px-6 py-10 text-center">
          <div className="flex w-full max-w-lg flex-col items-center gap-3 sm:flex-row sm:justify-center">
            <div className="flex w-full flex-1 items-center gap-3 rounded-sm border border-stamp/25 bg-stamp-tint/50 px-4 py-3.5 text-left">
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-sm bg-stamp/10 text-stamp">
                <Skull className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="font-sans text-sm font-bold text-ink">12 Dead + 4 Dust</p>
                <p className="font-mono text-[11px] text-ink-muted">Burn · Swap · +Rent</p>
              </div>
            </div>

            <span
              aria-hidden="true"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-ink/15 bg-desk text-ink-muted"
            >
              <ArrowRight className="h-4 w-4 rotate-90 sm:rotate-0" />
            </span>

            <div className="flex w-full flex-1 items-center gap-3 rounded-sm border border-gold/45 bg-gold-tint/70 px-4 py-3.5 text-left">
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-sm bg-gold/15 text-gold">
                <Landmark className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="font-sans text-sm font-bold text-ink">
                  {targetStock} Certificate
                </p>
                <p className="font-mono text-[11px] text-ink-muted">
                  Backed · Token-2022
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-col items-center gap-2.5">
            <button
              type="button"
              disabled={connecting}
              onClick={handleDemoConnectClick}
              className="inline-flex h-11 items-center gap-2 rounded-sm bg-ink px-7 font-sans text-xs font-semibold tracking-wide text-paper transition-colors hover:bg-ink/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:opacity-50"
            >
              <Wallet className="h-4 w-4" aria-hidden="true" />
              <span>{connecting ? 'Connecting…' : 'Connect Wallet'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowDemoReceipt(true)}
              className="inline-flex items-center gap-1 font-mono text-[11px] text-ink-muted underline-offset-4 hover:text-ink hover:underline focus-visible:outline-2 focus-visible:outline-ink"
            >
              <FileText className="h-3 w-3" aria-hidden="true" />
              <span>Preview 12-Dead Demo</span>
            </button>
          </div>

          <p className="font-mono text-[10px] text-ink-muted">{COINGECKO_ATTRIBUTION}</p>
        </section>
      ) : (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[1.06fr_0.94fr] lg:gap-8">
          <div className="min-w-0">
            {isScanning && !activeSnapshot ? (
              <div className="surface-card flex flex-col items-center justify-center gap-3 rounded-sm border border-ink/15 bg-paper px-6 py-16 text-center">
                <Loader2 className="h-6 w-6 animate-spin text-ink" aria-hidden="true" />
                <p className="font-sans text-sm font-semibold text-ink">
                  Scanning Token Accounts…
                </p>
                <p className="font-mono text-[10px] text-ink-muted">
                  {COINGECKO_ATTRIBUTION}
                </p>
              </div>
            ) : activeSnapshot && activePlan ? (
              <GraveyardReceipt
                snapshot={activeSnapshot}
                plan={activePlan}
                isDemoMode={isDemoMode}
                selectedSet={selectedSet}
                disabled={isPlanning || isBuilding || isExecuting}
                onToggleAccount={handleToggleAccount}
                onOpenPrintPreview={handleOpenPrintPage}
                onHideDemo={isDemoMode ? () => setShowDemoReceipt(false) : undefined}
              />
            ) : (
              <div className="surface-card flex flex-col items-center justify-center gap-3 rounded-sm border border-ink/15 bg-paper px-6 py-14 text-center">
                <Skull className="h-6 w-6 text-ink-muted" aria-hidden="true" />
                <p className="font-sans text-sm font-semibold text-ink">
                  Ready to scan connected wallet
                </p>
                <p className="font-mono text-[10px] text-ink-muted">
                  {COINGECKO_ATTRIBUTION}
                </p>
              </div>
            )}
          </div>

          <aside className="space-y-4 lg:sticky lg:top-6">
            <RwaSelector
              selectedTarget={targetStock}
              disabled={isBuilding || isExecuting || isPlanning}
              highPriceImpactWarning={bundle?.highPriceImpactWarning ?? null}
              onSelectTarget={handleSelectTarget}
              onMarketsLoaded={setRwaMarkets}
            />

            <section
              aria-label="Live fractional stock certificate preview"
              className="cert-guilloche surface-card rounded-sm border border-gold/75 p-1.5"
            >
              <div className="rounded-xs border border-gold/45 bg-paper/95 p-4 sm:p-5">
                {walletAddress ? (
                  <div className="mb-4 flex items-center justify-between gap-2 border-b border-dashed border-gold/35 pb-3">
                    <div className="flex min-w-0 items-center gap-2 font-mono text-[11px]">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full bg-gain"
                        aria-hidden="true"
                      />
                      <span className="truncate font-semibold text-ink">
                        {truncateAddress(walletAddress)}
                      </span>
                      {liveSnapshot ? (
                        <span className="shrink-0 text-ink-muted">
                          · {formatCompactSol(liveSnapshot.solBalanceLamports)} SOL
                        </span>
                      ) : null}
                      {liveSnapshot && liveSnapshot.warnings.length > 0 ? (
                        <span
                          title={liveSnapshot.warnings.join(' ')}
                          className="inline-flex cursor-help text-gold"
                        >
                          <Info className="h-3 w-3" aria-hidden="true" />
                        </span>
                      ) : null}
                    </div>

                    <button
                      type="button"
                      disabled={isScanning || isExecuting || isBuilding}
                      onClick={() => void handleScanWallet()}
                      className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-xs border border-ink/20 bg-paper px-2.5 font-sans text-[11px] font-semibold text-ink transition-colors hover:border-ink/45 hover:bg-desk focus-visible:outline-2 focus-visible:outline-ink disabled:opacity-50"
                    >
                      {isScanning ? (
                        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                      ) : (
                        <RefreshCw className="h-3 w-3" aria-hidden="true" />
                      )}
                      <span>{liveSnapshot ? 'Rescan' : 'Scan'}</span>
                    </button>
                  </div>
                ) : null}

                <div className="space-y-3 text-center">
                  <MiniCertificateCrest ticker={targetStock} />

                  {activePlan ? (
                    <div className="grid grid-cols-3 gap-1.5 pt-1">
                      <div className="flex items-center justify-center gap-1 rounded-xs border border-stamp/20 bg-stamp-tint/55 px-2 py-1.5 font-mono text-[11px] font-semibold text-stamp tabular-nums">
                        <Flame className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>{selectedBurnCount} Dead</span>
                      </div>
                      <div className="flex items-center justify-center gap-1 rounded-xs border border-ink/15 bg-desk/50 px-2 py-1.5 font-mono text-[11px] font-semibold text-ink tabular-nums">
                        <Zap className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>{formatUsd(activePlan.summary.estimatedSwapInputUsd)}</span>
                      </div>
                      <div
                        title={`~0.002 SOL per legacy account (+${formatSolFromLamports(activePlan.summary.estimatedReclaimedLamports)} SOL)`}
                        className="flex cursor-help items-center justify-center gap-1 rounded-xs border border-gold/35 bg-gold-tint/70 px-1.5 py-1.5 font-mono text-[10px] font-semibold text-gold tabular-nums"
                      >
                        <Unlock className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span className="truncate">
                          +{formatCompactSol(activePlan.summary.estimatedReclaimedLamports)} SOL
                        </span>
                      </div>
                    </div>
                  ) : null}

                  <div className="flex items-center justify-center py-0.5" aria-hidden="true">
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-gold/45 bg-gold-tint text-gold">
                      <ArrowDown className="h-3.5 w-3.5" />
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    {estimatedTargetUi ? (
                      <p className="font-sans text-3xl font-bold tracking-tight text-ink tabular-nums sm:text-[34px]">
                        ~{estimatedTargetUi}{' '}
                        <span className="text-gold">{targetStock}</span>
                      </p>
                    ) : (
                      <p className="font-sans text-2xl font-bold tracking-tight text-ink">
                        {PINNED_RWAS[targetStock].name}
                      </p>
                    )}

                    <div className="flex items-center justify-center gap-2">
                      <span className="inline-flex items-center rounded-full border border-gold/40 bg-gold-tint px-2.5 py-0.5 font-sans text-[10px] font-semibold text-gold">
                        Backed · Token-2022
                      </span>
                      {activePlan ? (
                        <span className="font-mono text-[10px] text-ink-muted tabular-nums">
                          {activePlan.summary.selectedCloseCount} accts ·{' '}
                          {activePlan.batches.length} tx
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>

                <div className="mt-5 border-t border-dashed border-gold/35 pt-4">
                  {isDemoMode ? (
                    <div className="space-y-2">
                      <button
                        type="button"
                        disabled={connecting}
                        onClick={handleDemoConnectClick}
                        title={
                          connectors.length === 0
                            ? 'Install Phantom, Backpack, or Solflare to connect.'
                            : 'Connect Solana wallet to sweep'
                        }
                        className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-sm bg-ink px-4 font-sans text-xs font-semibold tracking-wide text-paper transition-colors hover:bg-ink/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:opacity-60"
                      >
                        <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {connecting ? 'Connecting…' : 'Connect Wallet to Sweep'}
                        </span>
                      </button>

                      <div className="flex justify-center">
                        <button
                          type="button"
                          onClick={() => setShowDemoReceipt(false)}
                          className="inline-flex items-center gap-1 rounded-xs px-2 py-0.5 font-sans text-[10px] font-medium text-ink-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-ink"
                        >
                          <EyeOff className="h-3 w-3" aria-hidden="true" />
                          <span>Hide Demo</span>
                        </button>
                      </div>
                    </div>
                  ) : !activePlan ? (
                    <button
                      type="button"
                      disabled={isScanning}
                      onClick={() => void handleScanWallet()}
                      className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-sm bg-ink px-4 font-sans text-xs font-semibold tracking-wide text-paper transition-colors hover:bg-ink/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:opacity-50"
                    >
                      {isScanning ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>{isScanning ? 'Scanning Wallet…' : 'Scan Wallet'}</span>
                    </button>
                  ) : selectedMarket?.paused ? (
                    <p
                      role="alert"
                      className="rounded-xs border border-stamp/40 bg-stamp-tint px-3 py-2 text-center text-xs font-semibold text-stamp"
                    >
                      {targetStock} paused on-chain — switch target above.
                    </p>
                  ) : activePlan.summary.selectedCloseCount === 0 ||
                    activePlan.batches.length === 0 ? (
                    <p className="py-2 text-center text-xs text-ink-muted">
                      Select at least one token account on the receipt.
                    </p>
                  ) : requiresBurnHoldConfirm ? (
                    <HoldToConfirmButton
                      disabled={isPlanning || isBuilding || isExecuting}
                      burnCount={selectedBurnCount}
                      label={ctaLabel}
                      onConfirm={() => void handleBuildBundle()}
                    />
                  ) : (
                    <button
                      type="button"
                      disabled={isPlanning || isBuilding || isExecuting}
                      onClick={() => void handleBuildBundle()}
                      className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-sm bg-ink px-4 font-sans text-xs font-semibold tracking-wide text-paper transition-colors hover:bg-ink/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
                      <span>{ctaLabel}</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            </section>
          </aside>
        </div>
      )}

      {bundle ? (
        <TransactionReviewModal
          bundle={bundle}
          isOpen={isReviewModalOpen}
          isExecuting={isExecuting}
          onClose={() => setIsReviewModalOpen(false)}
          onConfirmSign={() => void handleSignAndExecute()}
        />
      ) : null}
    </div>
  );
}
