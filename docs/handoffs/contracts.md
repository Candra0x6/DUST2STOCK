# Dust2Stock — Shared Contracts (Frozen G0)

Version: `1.1.0-g0`
Status: **Frozen for T04–T11** (updated after T01/T02/T03 spikes; amendments only through the Lead).
Applies to: `r1-chain`, `r2-data`, `r3-frontend`, `r4-verifier`.

## 0. Non-Negotiable Contract Rules

1. **Secrets and env vars.** Exactly three server-only environment variables: `COINGECKO_API_KEY`, `JUPITER_API_KEY`, `SOLANA_RPC_URL`. Never read, print, copy, or log `.env*`. Never add env vars or feature flags without explicit user approval.
2. **Untrusted on-chain data.** Token `name`, `symbol`, `logoUri`, and memos are attacker-controlled. Render as escaped, length-truncated plain text (`name` max 40 chars, `symbol` max 12 chars). Validate `logoUri` starts with `https://` or omit. Never interpolate untrusted strings into prompts, shell commands, or file paths.
3. **Code style.** English in code, UI, and docs. TypeScript `strict: true`, zero `any`, **zero code comments**. No dependency outside Section 8 without Lead approval.
4. **Attribution and disclosures.**
   - Attribution string (required on every screen displaying CoinGecko data: receipt, RWA selector, footer, print view): `Data by Coingecko API`
   - Issuer & legal notice (required on certificate and README): `Issued by Backed. Tokenized tracker certificate, not a bank deposit. Not available to US persons. Not investment advice.`
   - Rent wording: describe rent honestly as ~0.002 SOL per legacy account ("older accounts hold more rent than new ones will"); never headline rent as the main value.

---

## 1. Shared TypeScript Types

Canonical location once T01 lands: `src/lib/sweep/types.ts` (owned by R1; read-only import for R2, R3, R4). All JSON serialization uses decimal integer strings for `u64` raw token amounts (`balanceRaw`, `mintSupplyRaw`, `estimatedOutputRaw`) to avoid JavaScript precision loss and `BigInt` JSON errors.

```ts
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
```

---

## 2. API Route Signatures

All routes live under `src/app/api/**` (owned by R2; `/api/health` scaffolded in T01 by R3). All inputs are validated with `zod`. Secrets are read via `process.env` only inside server modules (`import 'server-only'`).

| Method & Path | Request | Success (`200`) | Error Statuses & Codes | Cache / Security |
|---|---|---|---|---|
| `GET /api/health` | none | `HealthResponse` | `500` `INTERNAL_ERROR` | `Cache-Control: no-store` |
| `POST /api/scan` | `ScanRequest` (`walletAddress`: valid Solana base58 pubkey, optional `includePnl` default `false`) | `WalletSnapshot` | `400` `INVALID_ADDRESS`, `INVALID_BODY`; `429` `RATE_LIMITED`; `502` `RPC_ERROR`, `UPSTREAM_ERROR` | `Cache-Control: no-store`; server caches mint prices (60s) and demo snapshot to protect free-tier quota; in-memory IP rate limit |
| `POST /api/plan` | `PlanRequest` (`snapshot`, optional `options`) | `SweepPlan` | `400` `INVALID_BODY`, `INVALID_TARGET`; `429` `RATE_LIMITED` | Pure deterministic server call over `planSweep()`; `Cache-Control: no-store` |
| `POST /api/build` | `BuildRequest` (`plan`) | `BuiltBundle` | `400` `INVALID_PLAN`, `EMPTY_PLAN`, `MINT_PAUSED`; `422` `ALLOWLIST_VIOLATION`, `ALL_ITEMS_DEMOTED`; `429` `RATE_LIMITED`; `502` `JUPITER_ERROR`, `RPC_ERROR` | Builds unsigned v0 txs, simulates every tx (`sigVerify: false`), decodes every tx to generate `decodedSummary`, enforces allowlist before returning; `Cache-Control: no-store` |
| `GET /api/rwa` | none | `RwaMarketsResponse` | `429` `RATE_LIMITED`; `502` `UPSTREAM_ERROR` | Server in-memory cache 60s; returns all three pinned targets (`SPYx` default, `GLDx` with thin-liquidity note, `NVDAx`) |

Common API rules:
- No wildcard CORS headers (`Access-Control-Allow-Origin` omitted; same-origin App Router calls only).
- Error responses always use `ApiErrorResponse` and never include stack traces, API keys, RPC URLs with embedded keys, or raw upstream headers.
- R3 builds UI against static `fixtures/wallet-12-dead.json` during T08 without adding any mock/fixture query parameter or feature flag; switches to `POST /api/scan` and `POST /api/plan` when T04/T06 land.

---

## 3. Pinned xStocks Mints & Program Allowlist

### 3.1 Pinned Target Mints (Mainnet-Beta)

`/rwas/markets` does not return token addresses or Solana mints; target mints are pinned here and cross-checked on-chain.

| Symbol | Name | Mint Address (Solana Mainnet) | Program | Decimals | CoinGecko Coin ID | CoinGecko RWA ID | Observed Scaled UI Multiplier (2026-12-13) | Mint Status | Verification Status |
|---|---|---|---|---|---|---|---|---|---|
| **SPYx** (P0 default) | SP500 xStock | `XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W` | Token-2022 (`TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb`) | 8 | `sp500-xstock` | `spdr-s-p-500-etf-trust` | `1.0057321559499792` (scheduled `1.007474126658766` at ts `1793454300`) | `paused: false`, `permanentDelegate`, `freezeAuthority`, `confidentialTransferMint`, `transferHook` | **Verified** — matched across CoinGecko `/coins/sp500-xstock`, `/rwas/issuers/xstocks-ecosystem`, `/onchain/networks/solana/tokens/multi`, mainnet RPC `getMultipleAccounts`, and Backed metadata URI `https://xstocks-metadata.backed.fi/tokens/Solana/SPYx/metadata.json` |
| **GLDx** (P1 only, never default) | Gold xStock | `Xsv9hRk1z5ystj9MhnA7Lq4vjSsLwzL2nxrwmwtD3re` | Token-2022 (`TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb`) | 8 | `gold-xstock` | `spdr-gold-shares` (do NOT map aggregated `gold` spot price as GLDx ETF price) | `1` | `paused: false`, `permanentDelegate`, `freezeAuthority`, `confidentialTransferMint`, `transferHook` | **Verified** — matched across CoinGecko `/coins/gold-xstock`, `/rwas/issuers/xstocks-ecosystem`, `/onchain/networks/solana/tokens/multi`, mainnet RPC `getMultipleAccounts`, and Backed metadata URI `https://xstocks-metadata.backed.fi/tokens/Solana/GLDx/metadata.json` |
| **NVDAx** (P1 only) | NVIDIA xStock | `Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh` | Token-2022 (`TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb`) | 8 | `nvidia-xstock` | `nvidia` | `1.001701196801074` (scheduled `1.0028200945446666` at ts `1796175000`) | `paused: false`, `permanentDelegate`, `freezeAuthority`, `confidentialTransferMint`, `transferHook` | **Verified** — matched across CoinGecko `/coins/nvidia-xstock` (`200`), `/rwas/issuers/xstocks-ecosystem`, `/onchain/networks/solana/tokens/multi`, mainnet RPC `getMultipleAccounts`, and Backed metadata URI `https://xstocks-metadata.backed.fi/tokens/Solana/NVDAx/metadata.json` |

xStocks mandatory handling rules:
- Always read live `scaledUiAmountConfig` and `pausableConfig` from on-chain mint account (cached short-term on server).
- Certificate and previews MUST display the **UI amount** (applying `scaledUiMultiplier`), never `balanceRaw`.
- If `pausableConfig.paused === true`, `/api/build` rejects with `400 MINT_PAUSED` and surfaces a clear message.
- GLDx carries a thin-liquidity note and warns/blocks on high quote price impact.

### 3.2 Native / Special Mints and Transaction Program Allowlist

| Constant | Address | Role |
|---|---|---|
| `NATIVE_WSOL_MINT` | `So11111111111111111111111111111111111111112` | Never burned; unwrapped via `closeAccount` (returns balance + rent to owner) |
| `SYSTEM_PROGRAM_ID` | `11111111111111111111111111111111` | Allowed for ATA rent / wrapped SOL funding to user's own accounts only |
| `TOKEN_PROGRAM_ID` | `TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA` | Allowed for `burnChecked`, `closeAccount`, `syncNative` |
| `TOKEN_2022_PROGRAM_ID` | `TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb` | Allowed for `burnChecked`, `closeAccount`, ATA creation |
| `ASSOCIATED_TOKEN_PROGRAM_ID` | `ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL` | Allowed for creating user's own target ATA / wSOL ATA |
| `COMPUTE_BUDGET_PROGRAM_ID` | `ComputeBudget111111111111111111111111111111` | Allowed for CU limit and priority fee |
| `JUPITER_SWAP_PROGRAM_ID` | `JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4` | Allowed ONLY in `swap_and_close` and `rent_buy` transactions (verified in `swapInstruction` across SPYx, GLDx, NVDAx in T03; `setupInstructions` / `cleanupInstruction` / `computeBudgetInstructions` use only the already-allowlisted System, Token, ATA, and Compute Budget programs) |

Hard decoder / allowlist invariants (enforced in `/api/build` and tested in T12):
- Every instruction's `programId` MUST be in the allowlist above.
- Every `closeAccount` instruction's destination account MUST equal `walletAddress` (the connected owner).
- No instruction may transfer SOL or tokens to any third-party address other than the user's own accounts or the verified Jupiter swap instruction accounts.
- UI signing review ("what you sign is what you see") MUST render `BuiltTransactionItem.decodedSummary` computed from decoding `serializedBase64`, not from `SweepPlan`.

---

## 4. Batch Caps & Economics Constants (Frozen After Spike T03)

Measured in Spike T03 (`docs/handoffs/STATUS.md`, Surfpool + mainnet `simulateTransaction` + `getMinimumBalanceForRentExemption`).

| Constant | Value | Status | Notes |
|---|---|---|---|
| `TRANSACTION_VERSION` | `0` | **Frozen** | v1 (4096 B, 803 B measured sample without ALTs) recorded for reference only; off critical path |
| `TX_MAX_BYTES_V0` | `1232` | **Protocol limit** | Hard Solana v0 limit |
| `TX_MAX_ACCOUNTS_V0` | `64` | **Protocol limit** | Account lock cap per v0 tx |
| `TX_MAX_CU` | `1_400_000` | **Protocol limit** | Compute unit cap per tx |
| `CLEANUP_MAX_PAIRS_PER_TX` | `8` | **Frozen (T03)** | Max `burnChecked + closeAccount` pairs per v0 cleanup tx (measured `948` B / `52,129` CU for 8 pairs; hard cap `11` pairs at `1,209` B) |
| `CLOSE_ONLY_MAX_PER_TX` | `12` | **Frozen (T03)** | Max empty-account `closeAccount` instructions per v0 tx (measured `720` B / `31,768` CU; hard cap `25` at `1,227` B) |
| `SWAPS_PER_TX` | `1` | **Frozen (Q7)** | One Jupiter `/swap/v2/build` full-balance swap + `closeAccount` on source account per v0 tx |
| `JUPITER_MAX_BYTES_BUDGET` | `1100` | **Frozen (T03)** | `maxBytes` passed to `/swap/v2/build`, leaving `132` B headroom below `1232` B for `SetComputeUnitLimit` + `closeAccount` (`+46` B measured delta) |
| `JUPITER_MAX_ACCOUNTS_BUDGET` | `58` | **Frozen (T03)** | `maxAccounts` passed to `/swap/v2/build`, leaving `6` accounts below `64` for `closeAccount` |
| `CU_PER_BURN_CLOSE_PAIR` | `8_000` | **Frozen (T03)** | Measured `7,819` CU (SPL Token) and `3,220` CU (Token-2022) |
| `CU_PER_SWAP_AND_CLOSE` | `350_000` | **Frozen (T03)** | Measured `264,588` CU (swap+close) and `296,338` CU (WSOL→SPYx); builder uses `1.2x` simulation buffer |
| `SPYX_ATA_RENT_LAMPORTS` | `790_525` | **Frozen (T03)** | Live mainnet `getMinimumBalanceForRentExemption(179n)` for Token-2022 ATA (`immutableOwner`, `pausableAccount`, `transferHookAccount`); new 165 B legacy ATAs cost `754,475` lamports post-rent-reduction |
| `LEGACY_TOKEN_ACCOUNT_RENT_LAMPORTS` | `2_039_280` | **Measured baseline** | Pre-reduction 165 B account balance; always sum actual `holding.rentLamports` from RPC |
| `FEE_RESERVE_PER_TX_LAMPORTS` | `50_000` | **Frozen (T03)** | Held back from rent-buy calculation per tx (`5,000` base + priority fee buffer) |
| `SWAP_VALUE_FLOOR_USD` | `0.25` | **Default constant** | Skip swap if USD value below fee + slippage floor |
| `POOL_RESERVE_FLOOR_USD` | `500` | **Default constant** | Minimum `totalReserveInUsd` for automatic swappable classification |
| `PROTECTED_VALUE_CEILING_USD` | `5.00` | **Default constant** | Holdings above this value are never auto-burned; protected if not cleanly swappable |
| `GLDX_PRICE_IMPACT_WARN_PCT` | `1.5` | **Default constant** | Show visible warning when quote impact exceeds threshold |
| `GLDX_PRICE_IMPACT_BLOCK_PCT` | `5.0` | **Default constant** | Block automatic inclusion when quote impact exceeds threshold |
| `TEST_ORACLE` | `'mainnet_rpc_simulate'` | **Frozen (T03)** | Mainnet `simulateTransaction` (`sigVerify: false, replaceRecentBlockhash: true`); Surfpool fails Jupiter ALT/multi-hop routes with `InvalidProgramForExecution`, though Surfpool works for local `burnChecked + closeAccount` and seeding dry-runs |
| `JUPITER_PUBLIC_KEY_NEEDED` | `false` | **Frozen (T03)** | Calls originate server-side via `/api/build` using `JUPITER_API_KEY` (`1` RPS / `60` RPM free tier; keyless `0.5` RPS) |

---

## 5. Token Classification Table (`planSweep` Contract)

Source: `research.md` Section 4 + `decisions.md` Q8 + `dust2stock-guardrails`. Evaluated in strict top-to-bottom priority order so safety rules always win over economic heuristics. `planSweep(snapshot, options)` MUST be 100% pure (no network, no clock, deterministic).

| Priority | Bucket | Rule | Default Action | Pre-selected | Burnable | UI Requirement |
|---|---|---|---|---|---|---|
| 1 | `empty` | `balanceRaw === '0'` AND not frozen AND not custom close authority AND not withheld transfer fee | `close_only` | **Yes** | No (zero balance) | Standard confirm; reclaims `rentLamports` |
| 2 | `unknown_protected` | **Never-burn / special guard**: any of: (a) `isNativeWrappedSol` (handled as `unwrap_wsol`, never burned), (b) `isNftLike` (`decimals === 0` and `mintSupplyRaw === '1'`), (c) `isFrozen`, (d) `hasPermanentDelegate`, (e) `hasWithheldTransferFee`, (f) `hasCustomCloseAuthority`, (g) `mint` is one of the pinned target xStocks (`SPYx`, `GLDx`, `NVDAx`), (h) `valueUsd !== null && valueUsd > valueCeilingUsd` (when not eligible as swappable, or flagged as high-value holding), (i) `coingeckoCoinId !== null && priceUsd !== null && priceUsd > 0` with `valueUsd < swapFloorUsd` or thin reserve | `unwrap_wsol` (for wSOL only) or `skip` | **No** | **NEVER** | Unchecked; explicit human `reason` shown; cannot be auto-burned |
| 3 | `swappable` | `balanceRaw > '0'` AND none of Priority 2 exclusions (except `coingeckoCoinId` is allowed here and `valueUsd <= valueCeilingUsd`) AND `valueUsd !== null && valueUsd >= swapFloorUsd` AND `totalReserveInUsd !== null && totalReserveInUsd >= reserveFloorUsd` | `swap_and_close` | **Yes** | No (swapped, then closed) | Pre-checked; swap full balance → target xStock + close source account in 1 tx. If Jupiter quote fails at `/api/build`, demote item with reason |
| 4 | `dead_confirmed` | `balanceRaw > '0'` AND none of Priority 2 exclusions AND plain fungible (`decimals > 0` or (`mintSupplyRaw !== null && BigInt(mintSupplyRaw) > 1n`)) AND (`priceUsd === null || priceUsd === 0 || (valueUsd !== null && valueUsd < 0.01)`) AND `totalReserveInUsd === 0` AND `coingeckoCoinId === null` AND `priceSource === 'coingecko_onchain_tokens' \| 'geckoterminal_public'` (the CoinGecko/GeckoTerminal batch returned HTTP `200`, confirming either `"0.0"` reserve or zero indexed pools for the mint) | `burn_and_close` | **Yes** | **Yes** | Pre-checked; **hold-to-confirm** required before any burn tx is signed |
| 5 | `unknown_protected` (fallback) | Everything else (including `totalReserveInUsd === null` or `priceSource === 'none'` when upstream lookup failed/rate-limited, positive reserve below `reserveFloorUsd`, priced dust below `swapFloorUsd`, unknown transfer hook) | `skip` | **No** | No (never auto-burned) | Unchecked; explained with `reason`. "Unpriced" alone is NEVER sufficient for `dead_confirmed` |

T02 Scan Rule for Omitted Unindexed Mints: `/onchain/networks/solana/tokens/multi/{addresses}` omits unindexed/self-minted mints from `data[]` even on HTTP `200`. Therefore, `/api/scan` MUST set `totalReserveInUsd: 0` and `priceSource: 'coingecko_onchain_tokens'` (or `'geckoterminal_public'`) ONLY when the batch request returned HTTP `200` and omitted the mint; if the batch request failed (`429`/`5xx`), `/api/scan` MUST leave `totalReserveInUsd: null` and `priceSource: 'none'` so `planSweep` keeps unverified tokens safely in `unknown_protected`.

---

## 6. Free-Tier Adaptation & CoinGecko Endpoint Status (Updated After T02)

Source: `decisions.md` Free-tier adaptation table + `docs/research/07-coingecko-probe.md`.

| Data Need | Preferred Endpoint (if key allows) | Free Fallback | T02 HTTP Status | Selected Route |
|---|---|---|---|---|
| Key tier & auth header | Paid (`pro-api.coingecko.com`, `x-cg-pro-api-key`) or Demo (`api.coingecko.com`, `x-cg-demo-api-key`) | Demo (`api.coingecko.com`) or keyless GeckoTerminal (`api.geckoterminal.com/api/v2`) | Demo `200` (`/ping`) / Pro `400` (`10011`) | **Demo (`api.coingecko.com`, `x-cg-demo-api-key`)** |
| Wallet holdings | `GET /onchain/wallets/{addr}/balances?networks=solana` | Solana RPC `getTokenAccountsByOwner` (Token + Token-2022, `jsonParsed`). RPC is always required for token account addresses, extensions, frozen/delegate state, and empty accounts | `401` (Analyst+ only) | **Solana RPC `getTokenAccountsByOwner` (Token + Token-2022)** |
| Token price & pool reserve | Balances response (`price_usd`, `total_reserve_in_usd`) | `GET /onchain/networks/solana/tokens/multi/{addresses}` (<= 30/req) or `GET /onchain/simple/networks/solana/token_price/{addresses}` (or public GeckoTerminal `tokens/multi`) | `200` (<= 30 mints); `401` at `31` mints | **`GET /onchain/networks/solana/tokens/multi/{addresses}` (chunks <= 30, 60s server cache)**, keyless `api.geckoterminal.com` backup |
| Wallet PnL recap (P1) | `GET /onchain/wallets/{addr}/pnl?networks=solana` | Drop live PnL; display honest "value left in the graveyard" computed from read balances. Never fabricate PnL | `401` (Analyst+ only) | **`computed_fallback` (`graveyard_estimate` mode)** |
| RWA target markets (P1) | `GET /rwas/markets` (with `/rwas/list` ID mapping) | Pinned mints + `/simple/price` + `/onchain/networks/solana/tokens/multi` | `/rwas/markets` `200`; `/simple/price` `200`; `/rwas/issuers/xstocks-ecosystem` `200` | **`/onchain/networks/solana/tokens/multi/{3_mints}` + `/simple/price?ids=sp500-xstock,gold-xstock,nvidia-xstock&include_24hr_change=true`** (optional `/rwas/markets` underlying reference) |

Rate-limit hygiene (mandatory for R2):
- Batch Solana token addresses in groups of at most 30 per request.
- Cache per-mint price/reserve data in server memory (TTL 60s) and cache the demo wallet snapshot briefly so rehearsals do not exhaust free-tier quotas.
- Report immediately if free-tier limits reduce CoinGecko to a minor role.

---

## 7. Test Seams (Decision Q15)

Exactly two core test seams plus transaction-safety tests (no UI component unit tests):
1. **`planSweep(snapshot, options): SweepPlan`** — pure, table-driven unit tests covering every classification bucket, never-burn guard, hostile token name preservation, economics floor, and batching caps.
2. **`buildSweepTransactions(plan)` + simulation** — integration tests against Surfpool or mainnet `simulateTransaction` verifying transaction size, CU, demotion of a failing item without failing the sweep, and program allowlist + `closeAccount` destination invariants via transaction decoding.

---

## 8. Pre-Approved Dependency List

Only R3 edits `package.json` (starting at T01). No role may install any package outside this list without requesting a contract amendment from the Lead.

### Runtime Dependencies

| Package | Purpose | Used By |
|---|---|---|
| `next` | App Router framework (read `node_modules/next/dist/docs/` before writing routes) | R2, R3 |
| `react`, `react-dom` | UI runtime | R3 |
| `server-only` | Compile-time guard preventing server clients/env access from entering client bundles | R1, R2 |
| `zod` | Runtime validation for API inputs and CoinGecko/Jupiter external responses | R1, R2 |
| `@solana/kit` | Core Solana v2/Kit RPC, codecs, addresses, transaction message building & decoding | R1, R2, R3 |
| `@solana/client` | Framework-kit wallet-standard client (`autoDiscover`, `createClient`) | R3 |
| `@solana/react-hooks` | Framework-kit React hooks (`SolanaProvider`, `useWalletConnection`) | R3 |
| `@solana-program/token` | SPL Token instruction builders (`burnChecked`, `closeAccount`, ATA) | R1, R2 |
| `@solana-program/token-2022` | Token-2022 instruction builders (`burnChecked`, `closeAccount`, ATA, extension checks) | R1, R2 |
| `@solana-program/compute-budget` | Compute unit limit and priority fee instructions | R1 |
| `@solana-program/system` | System program instructions (used by ATA/seed scripts) | R1, R2 |
| `motion` | Single animation library for receipt tear & certificate reveal (honours `prefers-reduced-motion`; do NOT also install GSAP) | R3 |
| `qrcode` | Monochrome QR code generation for `/receipt/print` explorer link (P1) | R3 |
| `lucide-react` | Minimal UI icons | R3 |

### Dev / Script Dependencies

| Package | Purpose | Used By |
|---|---|---|
| `typescript` | Strict TypeScript compiler | All |
| `@types/node`, `@types/react`, `@types/react-dom`, `@types/qrcode` | Type definitions | All |
| `tailwindcss`, `@tailwindcss/postcss` | Styling (thermal-paper palette, 80 mm `@page` print CSS) | R3 |
| `vitest` | Test runner for `planSweep`, tx safety, and simulation tests | R1, R4 |
| `tsx` | Running TypeScript scripts (`scripts/probe.ts`, `scripts/seed-demo-wallet.ts`, spike scripts) | R1, R2 |
| `@solana/kit-plugin-rpc`, `@solana/kit-plugin-signer` | Local Surfpool dry-run helpers for `scripts/seed-demo-wallet.ts` and spike scripts | R1, R2 |

### Explicitly Disallowed Dependencies

- `@solana/web3.js` / `@solana/web3-compat` (not needed unless Spike T03 proves a hard boundary incompatibility and Lead amends this list)
- `bs58` (use `@solana/kit` native base58 codecs)
- `gsap` (only one animation library: `motion`)
- Any CoinGecko or Jupiter SDK wrapper (use direct `fetch` + `zod` schemas)

---

## 9. Path Ownership Matrix

| Role | Owned Paths (Write) | Read-Only |
|---|---|---|
| Lead | `docs/handoffs/**`, `docs/research/CORRECTIONS.md` | Everything else; never writes product code |
| `r1-chain` | `src/lib/sweep/**`, `src/lib/jupiter/**` | Everything else |
| `r2-data` | `src/lib/coingecko/**`, `src/app/api/**`, `fixtures/**`, `scripts/**`, `docs/research/07-coingecko-probe.md` | Everything else |
| `r3-frontend` | `src/app/(site)/**`, `src/app/layout.tsx`, `src/app/globals.css`, `src/app/api/health/route.ts` (T01 only), `src/components/**`, `src/styles/**`, `package.json`, `tsconfig.json`, `next.config.*`, `postcss.config.*`, `README.md` | Everything else |
| `r4-verifier` | `tests/**`, `docs/qa/**` (dispatched ONLY after all P0 and P1 features are complete) | Everything else |
