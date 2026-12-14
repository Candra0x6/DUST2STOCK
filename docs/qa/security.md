# Dust2Stock — Gate G3 Security Review, Key-Leak Scan & Hardening Report

Date: `2026-12-13`
Role: `r4-verifier` (Read-only audit of product code; tests written under `tests/**`)
Contracts version: `1.1.0-g0` (`docs/handoffs/contracts.md`)
Build artifact audited: Fresh `pnpm build` (`Next.js 16.5.1` Turbopack) + live `next start -p 3103`

---

## Executive Summary

| Gate G3 Check | Status | Evidence Summary |
|---|---|---|
| Adversarial Tx-Safety & Hostile-Input Suite (`pnpm test`) | **PASS** | `94/94` tests passing across `4` files (`plan.test.ts` 47, `decode.test.ts` 33, `tx-safety.test.ts` 7, `hostile-input.test.ts` 7); `tsc --noEmit` green |
| Key-Leak Scan (Repo + `.next/static` + `.next/server`) | **PASS** | `0` matches for `COINGECKO_API_KEY`, `JUPITER_API_KEY`, private RPC URLs, `CG-*`, `NEXT_PUBLIC_*KEY`, PEM keys, or 64-byte keypair arrays across `237` scanned files; `0` secret identifiers in `.next/static/` |
| Git History Key-Leak Scan | **N/A (Pre-Init)** | Workspace is not yet a git repository (`git rev-parse` reports not a git repo); `.gitignore` verified to ignore `.env*`, `*.keypair`, `*-keypair.json`, `id.json` |
| Personal Name / Email Scan (Rule 14) | **PASS** | `0` matches across `src/`, `scripts/`, `fixtures/`, `docs/`, `tests/`, `README.md`, `package.json`, `next.config.ts`, `.next/static/`, `.next/server/` |
| Security Headers & CSP (`GET /`, `GET /receipt/print`) | **PASS** | `200`, strict CSP, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`; no `Access-Control-Allow-Origin` |
| API Security (`/api/health`, `/api/rwa`, `/api/scan`, `/api/plan`, `/api/build`) | **PASS** | `Cache-Control: no-store`, zero wildcard CORS, sanitized `400` Zod errors with zero stack traces, `429 RATE_LIMITED` triggered on all data/action routes |
| CoinGecko Attribution & Backed Legal Notice | **PASS** | `"Data by Coingecko API"` and Backed/US-persons legal notice present on `/`, `/receipt/print`, `GraveyardReceipt`, `RwaSelector`, `TransactionReviewModal`, `ReceiptTearCertificate`, `ExecutionStepper`, and `README.md` |
| Zero `any`, Zero Code Comments, Zero Dangerous DOM Sinks | **PASS** | `0` `any` types, `0` code comments across `36` source/script/config files + `2` test files, `0` `dangerouslySetInnerHTML`/`innerHTML`/`eval`/`new Function` |
| Pre-Approved Dependency Compliance (`contracts.md` Sec 8) | **PASS** | Exact 1:1 match (`15` runtime deps, `11` dev deps); zero disallowed packages (`@solana/web3.js`, `bs58`, `gsap`, third-party CG/Jupiter SDKs) |
| Server-Only Secret Isolation | **PASS** | All `process.env.{COINGECKO_API_KEY,JUPITER_API_KEY,SOLANA_RPC_URL}` reads reside exclusively inside `import 'server-only'` modules or CLI `scripts/` |
| Findings Summary | **0 HIGH, 5 MEDIUM, 5 LOW** | Zero blocking HIGH findings; 5 MEDIUM findings documented below for Lead dispatch |

---

## 1. Findings Ordered by Severity

### HIGH Findings

None (`0` open HIGH findings).

---

### MEDIUM Findings

#### [M-01] `pollSignatureConfirmation` treats 5 consecutive RPC polling errors as `tx_confirmed`, allowing the receipt tear to fire without verified on-chain confirmation

- **Severity:** `MEDIUM`
- **Owner:** `r3-frontend`
- **Location:** `src/components/SweepTerminal.tsx:176-182`, `src/components/SweepTerminal.tsx:603-621`, `src/components/SweepTerminal.tsx:649-667`
- **Failure Scenario:** During a public mainnet RPC `429` burst, `pollSignatureConfirmation` catches 5 consecutive RPC exceptions and returns `{ slot: 0, unverifiedWarning: '...' }` instead of throwing. `handleSignAndExecute` then pushes `sigStr` into `confirmed[]` and emits `tx_confirmed` with `slot: 0`. If this occurs on the final transaction in the bundle, `confirmed.length === total` evaluates to `true`, emitting `sweep_completed` and triggering `<ReceiptTearCertificate />` (the tear animation and "CONFIRMED" stock certificate) even when the transaction may have dropped or failed on-chain. This violates the T09/G5 invariant that the tear fires only after confirmed finality of the last transaction.
- **Suggested Fix:** Throw a recoverable `rpc_rate_limited` error after 5 consecutive RPC polling errors (preserving the broadcast `signature` so `ExecutionStepper` renders the Solscan link and a recovery CTA) rather than returning a synthetic confirmed slot `0`. Emit `tx_confirmed` and `sweep_completed` strictly when `getSignatureStatuses` returns `confirmationStatus` in `['confirmed', 'finalized']` with `err === null`.

#### [M-02] `resolveScaledUiMultiplier` ignores `@solana/kit` `bigint` timestamps, causing `/api/rwa` to serve stale xStock multipliers

- **Severity:** `MEDIUM`
- **Owner:** `r2-data`
- **Location:** `src/lib/coingecko/scan.ts:256-264`
- **Failure Scenario:** `@solana/kit` `getMultipleAccounts(..., { encoding: 'jsonParsed' })` deserializes `scaledUiAmountConfig.newMultiplierEffectiveTimestamp` as a `bigint` (`1793454300n` for `SPYx`, `1796175000n` for `NVDAx`). Line 257 checks `typeof state.newMultiplierEffectiveTimestamp === 'number'`, which evaluates to `false`, forcing `effectiveTs = 0` and returning the expired `multiplier` instead of `newMultiplier`. Live Gate G4 verification on `2026-12-13` confirmed `/api/rwa` returned stale `SPYx = 1.0057321559499792` and `NVDAx = 1.001701196801074`, whereas `/api/build` (via `@solana-program/token-2022` `fetchMint`) correctly returned `SPYx = 1.007474126658766` and `NVDAx = 1.0028200945446666`.
- **Suggested Fix:** Parse `bigint`, `number`, and numeric `string` timestamps safely:
  ```ts
  const rawTs = state.newMultiplierEffectiveTimestamp;
  const effectiveTs =
    typeof rawTs === 'bigint'
      ? Number(rawTs)
      : typeof rawTs === 'number'
        ? rawTs
        : typeof rawTs === 'string' && /^\d+$/.test(rawTs)
          ? Number(rawTs)
          : 0;
  ```

#### [M-03] `buildSweepTransactions` `unsafeBurn` defense-in-depth guard omits economic and data-source never-burn checks on client-supplied `SweepPlan`

- **Severity:** `MEDIUM`
- **Owner:** `r1-chain`
- **Location:** `src/lib/sweep/build.ts:562-587`
- **Failure Scenario:** `POST /api/build` receives a `SweepPlan` payload from the client. For `cleanup_burn_close` batches, `buildSweepTransactions` re-checks `isFrozen`, `isNftLike`, `isNativeWrappedSol`, `hasPermanentDelegate`, `hasWithheldTransferFee`, `hasCustomCloseAuthority`, `hasTransferHook`, and `PINNED_RWA_MINT_SET`, but omits checks on `priceSource`, `totalReserveInUsd`, `coingeckoCoinId`, `valueUsd`, and `decimals === 0 && mintSupplyRaw === null`. A forged or stale client payload marking `bucket: 'dead_confirmed'` and `burnable: true` for a `$25` CoinGecko-listed token or an unverified `priceSource: 'none'` token would bypass the server-side burn guard and assemble a `burnChecked + closeAccount` transaction (mitigated only by user wallet review).
- **Suggested Fix:** Add the remaining `dead_confirmed` criteria from `contracts.md` Section 5 to `unsafeBurn` in `src/lib/sweep/build.ts:565-577`: reject when `h.coingeckoCoinId !== null`, `h.totalReserveInUsd !== 0`, `(h.priceSource !== 'coingecko_onchain_tokens' && h.priceSource !== 'geckoterminal_public')`, `(h.valueUsd !== null && h.valueUsd >= DEAD_VALUE_CEILING_USD)`, or `(h.decimals === 0 && (h.mintSupplyRaw === null || BigInt(h.mintSupplyRaw) <= 1n))`.

#### [M-04] `buildJupiterSwap` does not assert returned `inputMint`, `outputMint`, and `inAmount` match the requested swap parameters

- **Severity:** `MEDIUM`
- **Owner:** `r1-chain`
- **Location:** `src/lib/jupiter/client.ts:171-183, 288`
- **Failure Scenario:** `validateJupiterSwapResponse` validates the JSON schema and program ID allowlist (`assertJupiterAllowlist`), but does not verify that `parsed.inputMint === input.inputMint`, `parsed.outputMint === input.outputMint`, and `parsed.inAmount === input.amount`. An upstream routing anomaly or tampered response returning instructions for a different output mint or wrong input amount would pass `buildJupiterSwap` validation.
- **Suggested Fix:** Verify `parsed.inputMint === input.inputMint`, `parsed.outputMint === input.outputMint`, and `parsed.inAmount === input.amount` immediately after `validateJupiterSwapResponse(jsonBody)` and throw `JupiterClientError('UPSTREAM_ERROR', ..., 502, false)` on mismatch.

#### [M-05] Unbounded `batches` and `holdings` array lengths on `/api/build` and `/api/plan` allow free-tier quota amplification in a single request

- **Severity:** `MEDIUM`
- **Owner:** `r2-data`
- **Location:** `src/app/api/build/route.ts:97, 127-134` and `src/app/api/plan/route.ts:57`
- **Failure Scenario:** Neither `SweepPlanSchema` (`/api/build`) nor `WalletSnapshotSchema` (`/api/plan`) imposes `.max()` caps on array lengths (`plan.batches`, `batch.tokenAccounts`, `plan.items`, `snapshot.holdings`). A single HTTP request with 100 `swap_and_close` batches passes Zod validation and forces `/api/build` to issue 100 sequential Jupiter `/swap/v2/build` and Solana RPC simulation calls, exhausting the free-tier Jupiter (60 RPM) and RPC quotas despite the 15 req/min IP rate limit.
- **Suggested Fix:** Add explicit Zod `.max()` bounds (`batches.max(30)`, `tokenAccounts.max(CLOSE_ONLY_MAX_PER_TX)`, `items.max(250)`, `holdings.max(250)`) and refine `cleanup_burn_close` batches to `tokenAccounts.length <= CLEANUP_MAX_PAIRS_PER_TX` (`8`).

---

### LOW Findings

#### [L-01] `getClientIp` prefers leftmost `X-Forwarded-For` over `X-Real-IP`, allowing header-spoofed rate-limit bypass

- **Severity:** `LOW`
- **Owner:** `r2-data`
- **Location:** `src/lib/coingecko/rate-limit.ts:13-26`
- **Failure Scenario:** `getClientIp` reads the leftmost value of `x-forwarded-for` before checking `x-real-ip` or `x-vercel-forwarded-for`. Behind proxies that append rather than overwrite `x-forwarded-for`, a caller can vary `X-Forwarded-For` per request to reset the per-IP bucket.
- **Suggested Fix:** Prefer `x-vercel-forwarded-for` / `x-real-ip` first, falling back to `x-forwarded-for`.

#### [L-02] `GET /api/health` omits rate limiting and `POST /api/plan` omits `isAddress` check on `walletAddress`

- **Severity:** `LOW`
- **Owner:** `r2-data`
- **Location:** `src/app/api/health/route.ts:5-18`, `src/app/api/plan/route.ts:53`
- **Failure Scenario:** `/api/health` has no in-memory rate limiter (zero upstream cost, so impact is minimal). `/api/plan` checks `walletAddress: z.string().min(1)` rather than `isAddress(value)` (unlike `/api/scan` and `/api/build`), permitting non-base58 strings in pure plan calls.
- **Suggested Fix:** Add `.refine((value) => isAddress(value))` to `WalletSnapshotSchema.walletAddress` in `/api/plan`, and optionally apply a generous rate limit (e.g. `60/min`) on `/api/health`.

#### [L-03] `ReceiptTearCertificate` renders estimated output without an `"Est."` qualifier or post-sweep on-chain balance delta

- **Severity:** `LOW`
- **Owner:** `r3-frontend`
- **Location:** `src/components/SweepTerminal.tsx:662`, `src/components/ReceiptTearCertificate.tsx:117-122`
- **Failure Scenario:** `SweepTerminal` populates `sweep_completed.receivedOutputUi` from `bundle.estimatedTotalOutputUi` rather than reading the post-sweep target ATA balance delta. Because Jupiter quotes allow up to `100 bps` (1%) slippage, actual received xStock amount may differ slightly from the displayed figure.
- **Suggested Fix:** Label the certificate display as `Est. Fractional Equity Credited (~...)` or query the post-sweep target ATA balance delta on final confirmation.

#### [L-04] `.gitignore` does not ignore `.scratch/` or `.gemini/` prior to public GitHub repo initialization

- **Severity:** `LOW`
- **Owner:** `r3-frontend` / Lead
- **Location:** `.gitignore:1-8`
- **Failure Scenario:** When initializing the public repository for T15, `.scratch/` (which holds internal swarm planning files and is the default mainnet manifest path `.scratch/seed-manifest.json` for `scripts/seed-demo-wallet.ts`) and `.gemini/` are not excluded by `.gitignore`.
- **Suggested Fix:** Add `.scratch/` and `.gemini/` to `.gitignore` before running `git init` and pushing publicly at T15.

#### [L-05] Missing `vitest.config.ts` `@/*` alias requires module re-export mocks when testing `@/`-importing components

- **Severity:** `LOW`
- **Owner:** `r3-frontend`
- **Location:** Root config (`tsconfig.json:21-23` defines `@/*`, no `vitest.config.ts`)
- **Failure Scenario:** Importing `src/components/receipt-utils.ts` from `tests/hostile-input.test.ts` initially threw `Cannot find package '@/lib/sweep/constants'` under Vitest (resolved in `tests/hostile-input.test.ts` via real-module `vi.mock` re-exports without touching product files).
- **Suggested Fix:** Add a minimal `vitest.config.ts` resolving `@` to `./src` if future Vitest suites import additional `@/` modules.

---

## 2. Detailed Verification Evidence

### 2.1 Key-Leak & Personal Info Scan (Safe Non-Printing Scan)

Executed via `node --env-file=.env.local -e ...` (never reading `.env*` directly or printing any secret value):

- **Environment variables verified present:** `COINGECKO_API_KEY_SET: true`, `JUPITER_API_KEY_SET: true`, `SOLANA_RPC_URL_SET: true` (`SOLANA_RPC_IS_PUBLIC_DEFAULT: true`, `SOLANA_RPC_HAS_EMBEDDED_KEY: false`).
- **Scope scanned:** `src/`, `scripts/`, `fixtures/`, `docs/`, `tests/`, `README.md`, `next.config.ts`, `package.json`, `.next/static/`, `.next/server/` (`237` text/JS/JSON/MD files).
- **Exact secret matches:**
  - `COINGECKO_API_KEY`: `0` matches
  - `JUPITER_API_KEY`: `0` matches
  - `SOLANA_RPC_URL_PRIVATE`: `0` matches
- **Static secret pattern matches:**
  - `CG-[A-Za-z0-9_-]{16,}`: `0` matches
  - `NEXT_PUBLIC_[A-Z0-9_]*KEY`: `0` matches
  - `-----BEGIN .*PRIVATE KEY-----`: `0` matches
  - 64-byte Solana CLI keypair JSON arrays: `0` matches
- **Client bundle identifier check (`.next/static/`):**
  - `grep -rnE 'COINGECKO_API_KEY|JUPITER_API_KEY|SOLANA_RPC_URL|x-cg-demo-api-key|x-cg-pro-api-key|x-api-key' .next/static/` -> `ZERO_SECRET_IDENTIFIERS_IN_CLIENT_BUNDLE`
- **Personal name & email scan (Rule 14):**
  - Regex `kurniawan|candra|mahardika|l200240210|@gmail\.com|@yahoo\.|@outlook\.|@hotmail\.` across all `237` files -> `0` matches (`userFacing: []`, `docs: []`).
- **Allowed `process.env` references in `src/`:**
  - `src/lib/coingecko/client.ts:210` (`COINGECKO_API_KEY`, `import 'server-only'`)
  - `src/lib/coingecko/scan.ts:117` (`SOLANA_RPC_URL`, `import 'server-only'`)
  - `src/lib/jupiter/client.ts:215` (`JUPITER_API_KEY`, `import 'server-only'`)
  - `src/lib/sweep/build.ts:463, 543` (`SOLANA_RPC_URL`, `JUPITER_API_KEY`, `import 'server-only'`)
  - Zero feature flags or unapproved env vars exist anywhere in the codebase.

### 2.2 Live HTTP Headers, Attribution, CORS & Rate-Limit Verification (`next start -p 3103`)

| Endpoint | HTTP | `Cache-Control` | `Access-Control-Allow-Origin` | Security Headers / Verification |
|---|---|---|---|---|
| `GET /` | `200` (`113 ms`) | default static | `null` (omitted) | `CSP` set (`default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://coin-images.coingecko.com https://xstocks-metadata.backed.fi; connect-src 'self' https://api.mainnet-beta.solana.com wss://api.mainnet-beta.solana.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`); `X-Content-Type-Options: nosniff`; `X-Frame-Options: DENY`; `Referrer-Policy: strict-origin-when-cross-origin`; `Permissions-Policy: camera=(), microphone=(), geolocation=()`. Body contains `"Data by Coingecko API"` and Backed legal notice. Hostile `<script>alert(1)</script>` rendered HTML-escaped (`&lt;script&gt;alert(1)&lt;/script&gt;`, `hasRawUnescapedScriptTag: false`). |
| `GET /receipt/print` | `200` (`15 ms`) | default static | `null` (omitted) | Same CSP & security headers; body contains `"Data by Coingecko API"` and Backed/US-persons legal notice. |
| `GET /api/health` | `200` | `no-store` | `null` (omitted) | Returns `{"ok":true,"cluster":"mainnet-beta","timestamp":"..."}`. |
| `GET /api/rwa` | `200` (`591 ms`) | `no-store` | `null` (omitted) | Returns all 3 pinned targets (`SPYx` default, `GLDx`, `NVDAx`), `"Data by Coingecko API"`, and Backed/US-persons disclaimer. Rate limit triggers `429 RATE_LIMITED` on request #31 (`30/min`). |
| `POST /api/scan` | `400` / `200` / `429` | `no-store` | `null` (omitted) | Malformed JSON -> `400 INVALID_BODY`; invalid address -> `400 INVALID_ADDRESS` (zero stack trace). Rate limit triggers `429 RATE_LIMITED` on request #21 (`20/min`). |
| `POST /api/plan` | `400` / `200` / `429` | `no-store` | `null` (omitted) | Invalid `targetStock: "FAKE"` -> `400 INVALID_TARGET` (zero stack trace). Rate limit triggers `429 RATE_LIMITED` on request #31 (`30/min`). |
| `POST /api/build` | `400` / `200` / `429` | `no-store` | `null` (omitted) | Malformed plan -> `400 INVALID_PLAN` (zero stack trace). Rate limit triggers `429 RATE_LIMITED` on request #16 (`15/min`). |

### 2.3 Code Quality & Static Audit (`36` product files + `2` new test files)

- **Code comments:** `0` across all `36` files in `src/`, `scripts/`, `next.config.ts` and `2` files in `tests/`. (5 JSX strings containing `//` in `GraveyardReceipt.tsx` are visual section labels, not comments.)
- **TypeScript `any`:** `0` occurrences (`tsc --noEmit` strict passes cleanly).
- **Dangerous DOM / eval sinks:** `0` occurrences of `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `eval(`, `new Function(`, `document.write(`.
- **Dependencies (`package.json` vs `contracts.md` Section 8):** Exact 1:1 match. No `@solana/web3.js`, `bs58`, `gsap`, or CoinGecko/Jupiter SDK wrappers installed.

### 2.4 Adversarial Test Suite (`T12`)

- `src/lib/sweep/plan.test.ts`: `47/47` passed
- `src/lib/sweep/decode.test.ts`: `33/33` passed
- `tests/tx-safety.test.ts`: `7/7` passed (pinned mints parity, never-burn forced selection guards, all 5 tx kinds allowlist + owner `closeAccount` proof, third-party SOL/SPL/Token-2022 transfer rejection, Jupiter rogue program + `tipInstruction` `ALLOWLIST_VIOLATION`, Token-2022 `PausableConfig.paused === true` `MINT_PAUSED` for `SPYx`/`GLDx`/`NVDAx`, GLDx `>1.5%` warn and `>5.0%` demote)
- `tests/hostile-input.test.ts`: `7/7` passed (fixture adversarial payloads, `sanitizeUntrustedText`, `sanitizeLogoUri`, `truncatePlainText`, print payload caps, zero dangerous sinks, zero client secret env refs, `ReceiptTearCertificate` strict `sweep_completed` render gate)
- **Total:** `94/94` passed (`pnpm test`).
