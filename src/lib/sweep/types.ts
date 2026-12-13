export type TargetStockSymbol = 'SPYx' | 'GLDx' | 'NVDAx';

export type TokenProgramKind = 'spl-token' | 'token-2022';

export type HoldingBucket =
  | 'swappable'
  | 'dead_confirmed'
  | 'unknown_protected'
  | 'empty';

export type PlannedAction =
  | 'swap_and_close'
  | 'burn_and_close'
  | 'close_only'
  | 'unwrap_wsol'
  | 'skip';

export type PriceSource =
  | 'coingecko_wallet_balances'
  | 'coingecko_onchain_tokens'
  | 'coingecko_simple_price'
  | 'geckoterminal_public'
  | 'none';

export type CoingeckoTier =
  | 'demo'
  | 'paid'
  | 'geckoterminal_fallback'
  | 'unknown';

export interface WalletDataSources {
  holdings: 'coingecko_balances' | 'solana_rpc';
  prices:
    | 'coingecko_balances'
    | 'coingecko_tokens_multi'
    | 'coingecko_simple_price'
    | 'geckoterminal_public'
    | 'none';
  pnl: 'coingecko_pnl' | 'computed_fallback' | 'unavailable';
  rwa: 'coingecko_rwa_markets' | 'coingecko_token_price' | 'unavailable';
}

export interface WalletPnlSummary {
  mode: 'coingecko_live' | 'graveyard_estimate' | 'unavailable';
  totalRealizedPnlUsd: number | null;
  totalUnrealizedPnlUsd: number | null;
  graveyardEstimatedLossUsd: number | null;
  note: string;
}

export interface TokenHolding {
  tokenAccount: string;
  mint: string;
  program: TokenProgramKind;
  programId: string;
  decimals: number;
  balanceRaw: string;
  balanceUi: string;
  scaledUiMultiplier: string | null;
  name: string | null;
  symbol: string | null;
  logoUri: string | null;
  rentLamports: number;
  isFrozen: boolean;
  isNativeWrappedSol: boolean;
  isNftLike: boolean;
  hasDelegate: boolean;
  hasCustomCloseAuthority: boolean;
  hasPermanentDelegate: boolean;
  hasWithheldTransferFee: boolean;
  hasTransferHook: boolean;
  mintSupplyRaw: string | null;
  coingeckoCoinId: string | null;
  priceUsd: number | null;
  valueUsd: number | null;
  totalReserveInUsd: number | null;
  priceSource: PriceSource;
}

export interface WalletSnapshot {
  walletAddress: string;
  cluster: 'mainnet-beta';
  scannedAt: string;
  solBalanceLamports: number;
  holdings: TokenHolding[];
  coingeckoTier: CoingeckoTier;
  dataSources: WalletDataSources;
  pnlSummary: WalletPnlSummary | null;
  warnings: string[];
  attribution: 'Data by Coingecko API';
}

export interface SweepPlanOptions {
  targetStock?: TargetStockSymbol;
  selectedTokenAccounts?: string[];
  swapFloorUsd?: number;
  reserveFloorUsd?: number;
  valueCeilingUsd?: number;
  reclaimRentIntoTarget?: boolean;
  cleanupBatchSize?: number;
  feeReserveLamports?: number;
}

export interface PlannedHolding {
  holding: TokenHolding;
  bucket: HoldingBucket;
  action: PlannedAction;
  preselected: boolean;
  burnable: boolean;
  requiresHoldToConfirm: boolean;
  reason: string;
  estimatedRentLamports: number;
  estimatedSwapValueUsd: number | null;
}

export type SweepBatchKind =
  | 'cleanup_burn_close'
  | 'cleanup_close_only'
  | 'swap_and_close'
  | 'unwrap_wsol'
  | 'rent_buy';

export interface SweepBatch {
  batchId: string;
  kind: SweepBatchKind;
  tokenAccounts: string[];
  mints: string[];
  estimatedReclaimedLamports: number;
  estimatedInputUsd: number | null;
  estimatedOutputSymbol: TargetStockSymbol | 'SOL' | null;
}

export interface SweepPlanSummary {
  swappableCount: number;
  deadCount: number;
  emptyCount: number;
  unknownProtectedCount: number;
  selectedBurnCount: number;
  selectedSwapCount: number;
  selectedCloseCount: number;
  estimatedReclaimedLamports: number;
  estimatedNetworkFeesLamports: number;
  estimatedTargetAtaRentLamports: number;
  estimatedNetRentForBuyLamports: number;
  estimatedSwapInputUsd: number;
  requiresBurnHoldConfirm: boolean;
}

export interface SweepPlan {
  planId: string;
  walletAddress: string;
  targetStock: TargetStockSymbol;
  targetMint: string;
  createdAt: string;
  items: PlannedHolding[];
  buckets: {
    swappable: PlannedHolding[];
    deadConfirmed: PlannedHolding[];
    unknownProtected: PlannedHolding[];
    empty: PlannedHolding[];
  };
  batches: SweepBatch[];
  summary: SweepPlanSummary;
}

export type DecodedInstructionKind =
  | 'burn_checked'
  | 'close_account'
  | 'create_ata'
  | 'compute_budget'
  | 'jupiter_swap'
  | 'system_transfer'
  | 'unknown';

export interface DecodedInstructionSummary {
  programId: string;
  programLabel: string;
  kind: DecodedInstructionKind;
  description: string;
  sourceAccount: string | null;
  destinationAccount: string | null;
  mint: string | null;
  amountRaw: string | null;
}

export interface DecodedTransactionSummary {
  allowed: boolean;
  violations: string[];
  programIds: string[];
  closeDestinations: string[];
  instructions: DecodedInstructionSummary[];
  humanSummary: string;
}

export interface BuiltTransactionItem {
  id: string;
  index: number;
  kind: SweepBatchKind;
  transactionVersion: 0;
  serializedBase64: string;
  byteLength: number;
  recentBlockhash: string;
  lastValidBlockHeight: number;
  tokenAccounts: string[];
  simulated: boolean;
  simulationUnitsConsumed: number | null;
  simulationError: string | null;
  estimatedOutputRaw: string | null;
  estimatedOutputUi: string | null;
  priceImpactPct: number | null;
  decodedSummary: DecodedTransactionSummary;
}

export interface DemotedItem {
  tokenAccount: string;
  mint: string;
  symbol: string | null;
  reason: string;
}

export interface BuiltBundle {
  bundleId: string;
  walletAddress: string;
  targetStock: TargetStockSymbol;
  targetMint: string;
  targetScaledUiMultiplier: string;
  builtAt: string;
  transactions: BuiltTransactionItem[];
  demoted: DemotedItem[];
  estimatedTotalOutputRaw: string;
  estimatedTotalOutputUi: string;
  estimatedReclaimedLamports: number;
  highPriceImpactWarning: string | null;
  targetMintPaused: boolean;
}

export type SweepErrorCode =
  | 'blockhash_expired'
  | 'rpc_rate_limited'
  | 'simulation_failed'
  | 'mint_paused'
  | 'wallet_error'
  | 'unknown';

export type SweepEvent =
  | {
      type: 'bundle_ready';
      bundleId: string;
      transactionCount: number;
      timestamp: string;
    }
  | {
      type: 'signing_requested';
      bundleId: string;
      mode: 'batch_all' | 'sequential';
      transactionCount: number;
      timestamp: string;
    }
  | {
      type: 'signing_rejected';
      bundleId: string;
      message: string;
      timestamp: string;
    }
  | {
      type: 'tx_sending';
      bundleId: string;
      txId: string;
      index: number;
      total: number;
      kind: SweepBatchKind;
      timestamp: string;
    }
  | {
      type: 'tx_sent';
      bundleId: string;
      txId: string;
      index: number;
      total: number;
      signature: string;
      timestamp: string;
    }
  | {
      type: 'tx_confirmed';
      bundleId: string;
      txId: string;
      index: number;
      total: number;
      signature: string;
      slot: number;
      timestamp: string;
    }
  | {
      type: 'tx_failed';
      bundleId: string;
      txId: string;
      index: number;
      total: number;
      signature: string | null;
      errorCode: SweepErrorCode;
      message: string;
      recoverable: boolean;
      timestamp: string;
    }
  | {
      type: 'sweep_completed';
      bundleId: string;
      signatures: string[];
      confirmedCount: number;
      failedCount: number;
      targetStock: TargetStockSymbol;
      targetMint: string;
      receivedOutputUi: string;
      reclaimedLamports: number;
      sweptTokenCount: number;
      finalSignature: string;
      timestamp: string;
    }
  | {
      type: 'sweep_aborted';
      bundleId: string;
      confirmedSignatures: string[];
      failedTxId: string | null;
      message: string;
      timestamp: string;
    };

export interface RwaMarketItem {
  symbol: TargetStockSymbol;
  name: string;
  issuer: 'Backed';
  mint: string;
  decimals: 8;
  tokenProgram: 'token-2022';
  coingeckoCoinId: string;
  coingeckoRwaId: string | null;
  priceUsd: number | null;
  priceChange24hPct: number | null;
  marketCapUsd: number | null;
  totalReserveInUsd: number | null;
  scaledUiMultiplier: string;
  paused: boolean;
  isDefault: boolean;
  liquidityNote: string | null;
  priceSource:
    | 'coingecko_rwa_markets'
    | 'coingecko_onchain_tokens'
    | 'geckoterminal_public'
    | 'unavailable';
}

export interface RwaMarketsResponse {
  updatedAt: string;
  targets: RwaMarketItem[];
  attribution: 'Data by Coingecko API';
  disclaimer: string;
}

export interface ApiErrorResponse {
  error: {
    code: string;
    message: string;
    retryable: boolean;
  };
}

export interface HealthResponse {
  ok: true;
  cluster: 'mainnet-beta';
  timestamp: string;
}

export interface ScanRequest {
  walletAddress: string;
  includePnl?: boolean;
}

export interface PlanRequest {
  snapshot: WalletSnapshot;
  options?: SweepPlanOptions;
}

export interface BuildRequest {
  plan: SweepPlan;
}
