import demoFixtureJson from '../../fixtures/wallet-12-dead.json';
import {
  PINNED_RWAS,
  PINNED_RWA_MINT_SET,
  POOL_RESERVE_FLOOR_USD,
  PROTECTED_VALUE_CEILING_USD,
  SWAP_VALUE_FLOOR_USD,
} from '@/lib/sweep/constants';
import { planSweep } from '@/lib/sweep/plan';
import type {
  ApiErrorResponse,
  PlannedHolding,
  SweepBatchKind,
  SweepEvent,
  SweepPlan,
  TargetStockSymbol,
  TokenProgramKind,
  WalletSnapshot,
} from '@/lib/sweep/types';

export const PRINT_PAYLOAD_STORAGE_KEY = 'dust2stock:print-payload';

export interface PrintDeadItem {
  symbol: string;
  name: string;
  balanceUi: string;
  rentLamports: number;
  program: TokenProgramKind;
}

export interface PrintSwappableItem {
  symbol: string;
  name: string;
  balanceUi: string;
  valueUsd: number | null;
  rentLamports: number;
}

export interface PrintEmptyItem {
  symbol: string;
  name: string;
  rentLamports: number;
}

export interface PrintReceiptPayload {
  mode: 'live' | 'demo';
  walletAddress: string;
  cluster: 'mainnet-beta';
  timestamp: string;
  targetStock: TargetStockSymbol;
  targetStockName: string;
  targetMint: string;
  receivedOutputUi: string;
  sweptTokenCount: number;
  deadCount: number;
  swappableCount: number;
  emptyCount: number;
  reclaimedLamports: number;
  estimatedSwapInputUsd: number;
  finalSignature: string | null;
  signatures: string[];
  deadItems: PrintDeadItem[];
  swappableItems: PrintSwappableItem[];
  emptyItems: PrintEmptyItem[];
  pnlNote: string | null;
}

export function truncatePlainText(
  value: string | null | undefined,
  maxLength: number,
  fallback: string,
): string {
  if (!value) {
    return fallback;
  }
  const normalized = value.replace(/[\u0000-\u001F\u007F]/g, ' ').trim();
  if (!normalized) {
    return fallback;
  }
  if (normalized.length <= maxLength) {
    return normalized;
  }
  return `${normalized.slice(0, Math.max(1, maxLength - 3))}...`;
}

export function truncateAddress(addr: string): string {
  if (addr.length <= 10) {
    return addr;
  }
  return `${addr.slice(0, 4)}...${addr.slice(-4)}`;
}

export function formatSolFromLamports(lamports: number): string {
  return (lamports / 1_000_000_000).toFixed(4);
}

export function formatUsd(value: number | null): string {
  if (value === null || !Number.isFinite(value)) {
    return '—';
  }
  return `$${value.toFixed(2)}`;
}

export function formatTokenPrice(value: number | null): string {
  if (value === null || !Number.isFinite(value)) {
    return '—';
  }
  if (value >= 1) {
    return `$${value.toFixed(2)}`;
  }
  if (value >= 0.01) {
    return `$${value.toFixed(4)}`;
  }
  return `$${value.toFixed(6)}`;
}

export function formatCompactUsd(value: number | null): string {
  if (value === null || !Number.isFinite(value)) {
    return 'n/a';
  }
  if (value >= 1_000_000) {
    return `$${(value / 1_000_000).toFixed(2)}M`;
  }
  if (value >= 1_000) {
    return `$${(value / 1_000).toFixed(1)}K`;
  }
  return `$${value.toFixed(0)}`;
}

export function formatReceiptTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mm = String(date.getUTCMinutes()).padStart(2, '0');
  const ss = String(date.getUTCSeconds()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}:${ss} UTC`;
}

export function getTargetStockCtaLabel(symbol: TargetStockSymbol): string {
  switch (symbol) {
    case 'SPYx':
      return 'S&P 500 (SPYx)';
    case 'GLDx':
      return 'Gold (GLDx)';
    case 'NVDAx':
      return 'NVIDIA (NVDAx)';
  }
}

export function getTargetStockFullTitle(symbol: TargetStockSymbol): string {
  switch (symbol) {
    case 'SPYx':
      return 'S&P 500 xStock';
    case 'GLDx':
      return 'Gold xStock';
    case 'NVDAx':
      return 'NVIDIA xStock';
  }
}

export function parseApiError(payload: unknown, fallback: string): string {
  if (
    typeof payload === 'object' &&
    payload !== null &&
    'error' in payload &&
    typeof (payload as ApiErrorResponse).error?.message === 'string'
  ) {
    return (payload as ApiErrorResponse).error.message;
  }
  return fallback;
}

export function getDemoFixtureSnapshot(): WalletSnapshot {
  return demoFixtureJson as unknown as WalletSnapshot;
}

export function buildPrintPayloadFromSweep(
  snapshot: WalletSnapshot,
  plan: SweepPlan,
  completedEvent: Extract<SweepEvent, { type: 'sweep_completed' }> | null,
  mode: 'live' | 'demo',
  estimatedUiOverride?: string,
): PrintReceiptPayload {
  const deadItems: PrintDeadItem[] = plan.buckets.deadConfirmed.map((item) => ({
    symbol: truncatePlainText(item.holding.symbol, 12, 'DEAD'),
    name: truncatePlainText(item.holding.name, 40, 'Unknown Token'),
    balanceUi: truncatePlainText(item.holding.balanceUi, 18, '0'),
    rentLamports: item.holding.rentLamports,
    program: item.holding.program,
  }));

  const swappableItems: PrintSwappableItem[] = plan.buckets.swappable.map((item) => ({
    symbol: truncatePlainText(item.holding.symbol, 12, 'DUST'),
    name: truncatePlainText(item.holding.name, 40, 'Unknown Token'),
    balanceUi: truncatePlainText(item.holding.balanceUi, 18, '0'),
    valueUsd: item.holding.valueUsd,
    rentLamports: item.holding.rentLamports,
  }));

  const emptyItems: PrintEmptyItem[] = plan.buckets.empty.map((item) => ({
    symbol: truncatePlainText(item.holding.symbol, 12, 'EMPTY'),
    name: truncatePlainText(item.holding.name, 40, 'Empty Account'),
    rentLamports: item.holding.rentLamports,
  }));

  const targetStock = completedEvent?.targetStock ?? plan.targetStock;
  const targetMint = completedEvent?.targetMint ?? plan.targetMint;

  return {
    mode,
    walletAddress: snapshot.walletAddress,
    cluster: snapshot.cluster,
    timestamp: completedEvent?.timestamp ?? snapshot.scannedAt,
    targetStock,
    targetStockName: getTargetStockFullTitle(targetStock),
    targetMint,
    receivedOutputUi: completedEvent?.receivedOutputUi ?? estimatedUiOverride ?? '0.014820',
    sweptTokenCount: completedEvent?.sweptTokenCount ?? plan.summary.selectedCloseCount,
    deadCount: plan.summary.deadCount,
    swappableCount: plan.summary.swappableCount,
    emptyCount: plan.summary.emptyCount,
    reclaimedLamports: completedEvent?.reclaimedLamports ?? plan.summary.estimatedReclaimedLamports,
    estimatedSwapInputUsd: plan.summary.estimatedSwapInputUsd,
    finalSignature: completedEvent?.finalSignature ?? null,
    signatures: completedEvent?.signatures ?? [],
    deadItems,
    swappableItems,
    emptyItems,
    pnlNote: snapshot.pnlSummary?.note ?? null,
  };
}

export function buildDemoPrintPayload(targetStock: TargetStockSymbol = 'SPYx'): PrintReceiptPayload {
  const snapshot = getDemoFixtureSnapshot();
  const plan = planSweep(snapshot, { targetStock });
  const rwa = PINNED_RWAS[targetStock];
  const sampleOutputs: Readonly<Record<TargetStockSymbol, string>> = {
    SPYx: '0.015420',
    NVDAx: '0.068140',
    GLDx: '0.031250',
  };
  return buildPrintPayloadFromSweep(
    snapshot,
    { ...plan, targetMint: rwa.mint },
    null,
    'demo',
    sampleOutputs[targetStock],
  );
}

export function savePrintPayload(payload: PrintReceiptPayload): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.sessionStorage.setItem(PRINT_PAYLOAD_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    return;
  }
}

export function loadPrintPayload(): PrintReceiptPayload | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    const raw = window.sessionStorage.getItem(PRINT_PAYLOAD_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'walletAddress' in parsed &&
      'targetStock' in parsed &&
      'deadItems' in parsed &&
      Array.isArray((parsed as PrintReceiptPayload).deadItems)
    ) {
      return parsed as PrintReceiptPayload;
    }
    return null;
  } catch {
    return null;
  }
}

export function getSafeHttpsLogoUri(uri: string | null | undefined): string | null {
  if (!uri) {
    return null;
  }
  const trimmed = uri.trim();
  if (!trimmed || trimmed.length > 512) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || !parsed.hostname) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function formatCompactBalance(balanceUi: string): string {
  const num = Number(balanceUi);
  if (!Number.isFinite(num)) {
    return truncatePlainText(balanceUi, 10, '0');
  }
  if (num === 0) {
    return '0';
  }
  const abs = Math.abs(num);
  if (abs >= 1_000_000_000) {
    return `${(num / 1_000_000_000).toFixed(1)}B`;
  }
  if (abs >= 1_000_000) {
    return `${(num / 1_000_000).toFixed(1)}M`;
  }
  if (abs >= 10_000) {
    return `${(num / 1_000).toFixed(1)}K`;
  }
  if (abs >= 100) {
    return num.toFixed(1);
  }
  if (abs >= 1) {
    return num.toFixed(2).replace(/\.?0+$/, '');
  }
  if (abs >= 0.001) {
    return num.toFixed(4).replace(/\.?0+$/, '');
  }
  return '<0.001';
}

export function getShortProtectedChip(item: PlannedHolding): string {
  const { holding } = item;
  if (item.action === 'unwrap_wsol' || holding.isNativeWrappedSol) {
    return 'wSOL';
  }
  if (holding.isNftLike || (holding.decimals === 0 && holding.mintSupplyRaw === '1')) {
    return 'NFT';
  }
  if (holding.isFrozen) {
    return 'Frozen';
  }
  if (holding.hasPermanentDelegate) {
    return 'Delegate';
  }
  if (holding.hasWithheldTransferFee) {
    return 'Fee Held';
  }
  if (holding.hasCustomCloseAuthority) {
    return 'Custom Auth';
  }
  if (holding.hasTransferHook) {
    return 'Hook';
  }
  if (PINNED_RWA_MINT_SET.has(holding.mint)) {
    return 'xStock';
  }
  if (holding.valueUsd !== null && holding.valueUsd > PROTECTED_VALUE_CEILING_USD) {
    return `>$${PROTECTED_VALUE_CEILING_USD} Safe`;
  }
  if (holding.totalReserveInUsd === null || holding.priceSource === 'none') {
    return 'No Pool';
  }
  if (holding.totalReserveInUsd > 0 && holding.totalReserveInUsd < POOL_RESERVE_FLOOR_USD) {
    return 'Low Liq';
  }
  if (holding.valueUsd !== null && holding.valueUsd < SWAP_VALUE_FLOOR_USD) {
    return `<$${SWAP_VALUE_FLOOR_USD}`;
  }
  return 'Protected';
}

export function getBatchKindLabel(kind: SweepBatchKind): string {
  switch (kind) {
    case 'cleanup_burn_close':
      return 'Burn & Close';
    case 'cleanup_close_only':
      return 'Close Empty';
    case 'swap_and_close':
      return 'Swap & Close';
    case 'unwrap_wsol':
      return 'Unwrap wSOL';
    case 'rent_buy':
      return 'Rent Buy';
  }
}
