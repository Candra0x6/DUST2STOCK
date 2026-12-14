# Dust2Stock — Gate G4 Integration Simulation Report & Mainnet Rehearsal Runbook (G1 / G5)

Date: `2026-12-13`
Role: `r4-verifier` (Simulation & public reads only; zero private keys touched, zero mainnet transactions signed or broadcast)
Contracts version: `1.1.0-g0` (`docs/handoffs/contracts.md`)
Server under test: `pnpm exec next start -p 3103` (fresh `pnpm build`) + local Surfpool fork (`http://127.0.0.1:18899`)

---

## 1. Gate G4 Integration Simulation Evidence

### 1.1 Full 12-Dead + 4-Swappable Fixture Plan Pass (`POST /api/plan`, all 3 RWA Targets)

Input: `fixtures/wallet-12-dead.json` (`12` dead confirmed [10 SPL + 2 Token-2022], `4` swappable, `1` empty, `3` unknown/protected [frozen+permanentDelegate+withheldFee, NFT-like, wSOL]).

| Target Stock | Pinned Target Mint | HTTP | Plan Latency | Dead / Swap / Empty / Protected | Burn Batches (`<= 8`) | Close-Only Batches (`<= 12`) | Swap Batches (`1` ea) | Rent-Buy Batch | Total Txs | Est. Reclaimed Rent | Est. Net Rent Buy |
|---|---|---|---|---|---|---|---|---|---|---|---|
| **SPYx** (default) | `XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W` | `200` | `39 ms` | `12 / 4 / 1 / 3` | `2` (`8`, `4`) | `1` (`1`) | `4` (`1` ea) | `1` (`SPYx`) | `8` | `34,737,360` lamports (`0.0347 SOL`) | `33,546,835` lamports |
| **GLDx** | `Xsv9hRk1z5ystj9MhnA7Lq4vjSsLwzL2nxrwmwtD3re` | `200` | `8 ms` | `12 / 4 / 1 / 3` | `2` (`8`, `4`) | `1` (`1`) | `4` (`1` ea) | `1` (`GLDx`) | `8` | `34,737,360` lamports (`0.0347 SOL`) | `33,546,835` lamports |
| **NVDAx** | `Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh` | `200` | `6 ms` | `12 / 4 / 1 / 3` | `2` (`8`, `4`) | `1` (`1`) | `4` (`1` ea) | `1` (`NVDAx`) | `8` | `34,737,360` lamports (`0.0347 SOL`) | `33,546,835` lamports |

All three plans enforced `requiresBurnHoldConfirm: true`, `estimatedTargetAtaRentLamports: 790,525`, and `0` protected items selected.

---

### 1.2 Live Mainnet End-to-End Pipeline (`POST /api/scan` -> `POST /api/plan` -> `POST /api/build` via Mainnet `simulateTransaction`)

Target public wallet: `Bv35b964aQLuHiHHMpKxjUwQ2WMGVF4R3LpCpjeYfiLY` (`48` on-chain token accounts, `8.8930 SOL`)

#### Step 1: `POST /api/scan` (`includePnl: true`)
- **HTTP:** `200` (`Cache-Control: no-store`, no `Access-Control-Allow-Origin`)
- **Scan Latency:** `1,025 ms` (`1.03 s`, well under the `< 5 s` G5 budget)
- **CoinGecko Tier & Data Sources:** `coingeckoTier: "demo"`, `holdings: "solana_rpc"`, `prices: "coingecko_tokens_multi"`, `pnl: "computed_fallback"`, `rwa: "coingecko_token_price"`
- **Attribution:** `"Data by Coingecko API"`
- **Buckets Classified:** `1` dead confirmed, `28` empty, `19` unknown/protected, `0` swappable (high-value tokens properly protected above `$5.00` ceiling)

#### Step 2 & 3: `POST /api/plan` -> `POST /api/build` (All 3 RWA Targets, Live Jupiter `/swap/v2/build` + Mainnet `simulateTransaction`)

| Target | Plan ms | Build ms | HTTP | Target Mint Verified | Live Scaled UI Multiplier | Mint Paused | Tx Count | Demoted | Est. Output (UI) | All `decodedSummary.allowed` | All `closeDestinations === owner` |
|---|---|---|---|---|---|---|---|---|---|---|---|
| **SPYx** | `9 ms` | `796 ms` | `200` | `XsoCS1...F2W` | `1.007474126658766` | `false` | `3` | `0` | `0.00101553 SPYx` | `true` | `true` |
| **GLDx** | `9 ms` | `611 ms` | `200` | `Xsv9hR...3re` | `1` | `false` | `3` | `0` | `0.00211054 GLDx` | `true` | `true` |
| **NVDAx** | `8 ms` | `454 ms` | `200` | `Xsc9qv...qEh` | `1.0028200945446666` | `false` | `3` | `0` | `0.00562693 NVDAx` | `true` | `true` |

#### Per-Transaction Wire Size, CU, Allowlist & Price Impact Breakdown (Live Mainnet Simulation)

| Target | Tx ID | Kind | Version | Bytes (`<= 1232`) | CU Consumed | Price Impact % | Close Destinations | Programs Allowlisted |
|---|---|---|---|---|---|---|---|---|
| **SPYx** | `cleanup_burn_close_1` | `cleanup_burn_close` (1 pair) | `v0` | `307 B` | `558` | `n/a` | `1` (owner) | ComputeBudget, SPL Token |
| **SPYx** | `cleanup_close_only_1` | `cleanup_close_only` (12 accounts) | `v0` | `688 B` | `1,740` | `n/a` | `12` (owner) | ComputeBudget, SPL Token |
| **SPYx** | `rent_buy_1` | `rent_buy` (SOL -> SPYx) | `v0` | `984 B` | `353,783` | `0.0164%` | `1` (owner) | ComputeBudget, ATA, System, SPL Token, Jupiter v6 |
| **GLDx** | `cleanup_burn_close_1` | `cleanup_burn_close` (1 pair) | `v0` | `307 B` | `558` | `n/a` | `1` (owner) | ComputeBudget, SPL Token |
| **GLDx** | `cleanup_close_only_1` | `cleanup_close_only` (12 accounts) | `v0` | `688 B` | `1,740` | `n/a` | `12` (owner) | ComputeBudget, SPL Token |
| **GLDx** | `rent_buy_1` | `rent_buy` (SOL -> GLDx) | `v0` | `993 B` | `369,483` | `0.1075%` | `1` (owner) | ComputeBudget, ATA, System, SPL Token, Jupiter v6 |
| **NVDAx** | `cleanup_burn_close_1` | `cleanup_burn_close` (1 pair) | `v0` | `307 B` | `558` | `n/a` | `1` (owner) | ComputeBudget, SPL Token |
| **NVDAx** | `cleanup_close_only_1` | `cleanup_close_only` (12 accounts) | `v0` | `688 B` | `1,740` | `n/a` | `12` (owner) | ComputeBudget, SPL Token |
| **NVDAx** | `rent_buy_1` | `rent_buy` (SOL -> NVDAx) | `v0` | `975 B` | `340,297` | `0.0000%` | `1` (owner) | ComputeBudget, ATA, System, SPL Token, Jupiter v6 |

> **Discrepancy caught during G4 (logged as Finding M-02 in `docs/qa/security.md`):** `/api/rwa` returned stale `scaledUiMultiplier` values (`SPYx: 1.0057321559499792`, `NVDAx: 1.001701196801074`) because `src/lib/coingecko/scan.ts:257` checked `typeof newMultiplierEffectiveTimestamp === 'number'` instead of handling `@solana/kit` `bigint`. `/api/build` returned the exact active on-chain multipliers (`1.007474126658766` and `1.0028200945446666`).

---

### 1.3 Item Demotion Resilience Pass (Mainnet `simulateTransaction`)

Injected `1` intentionally invalid token account (`11111111111111111111111111111111`, symbol `FAILSIM`) alongside `1` real live dead token account (`4NuwHku4wvzxdBDYd3awP8gq6Qta1ZeamFFbQovNt5zY`) inside a single `cleanup_burn_close` batch, plus `2` real empty accounts in `cleanup_close_only`:

- **HTTP:** `200` (`537 ms`)
- **Result:** Builder detected batch failure, isolated each item individually, demoted ONLY `FAILSIM` (`Simulation failed: {"InstructionError":["2","InvalidAccountData"]}`), and rebuilt `2` valid simulated transactions (`cleanup_burn_close` with the `1` surviving real account + `cleanup_close_only` with `2` empty accounts), both `decodedSummary.allowed === true`.

---

### 1.4 Full 12-Dead (10 SPL + 2 Token-2022) Seeding & Cleanup Simulation on Local Surfpool

Executed `scripts/seed-demo-wallet.ts --local --seed-only --count 12` against `NO_DNA=1 surfpool start --no-tui -p 18899` (ephemeral generated local keypair `DAqeD8VSFZPrtTG2HTcruCVb2VNnkfx4DPyjX6HEiZ9E`), then ran `planSweep` -> `buildSweepTransactions` against Surfpool:

- **Seeded Tokens:** `12` (`10` SPL Token + `2` Token-2022 with `metadataPointer`, `tokenMetadata`, and `mintCloseAuthority`)
- **Plan Latency:** `3 ms` | **Build + Simulate Latency:** `363 ms`
- **Demoted:** `0` | **Transactions:** `2`
  - `cleanup_burn_close_1`: `8` pairs (SPL Token), **`916 B`** (`<= 1232 B`), **`61,284 CU`**, `simulated: true`, `allowed: true`, `8/8` `closeDestinations === owner`
  - `cleanup_burn_close_2`: `4` pairs (`2` SPL Token + `2` Token-2022 mixed), **`600 B`** (`<= 1232 B`), **`21,616 CU`**, `simulated: true`, `allowed: true`, `4/4` `closeDestinations === owner`

> **Unverified by simulation alone (requires human wallet on mainnet in Gate G1/G5):**
> - Live `swap_and_close` simulation for a wallet actively holding `$1–$2` of liquid dust (verified via mocked RPC/Jupiter in `tests/tx-safety.test.ts` and `src/lib/sweep/decode.test.ts`, and live Jupiter `rent_buy` SOL -> SPYx/GLDx/NVDAx simulated on mainnet above; real multi-token `swap_and_close` on mainnet awaits the user's funded throwaway demo wallet).
> - Real browser wallet signing prompts (Phantom/Backpack sequential prompts) and physical 80 mm thermal print check.

---

## 2. Ready-to-Run Gate G1 & Gate G5 Mainnet Rehearsal Runbook (User Execution)

> **Safety reminder:** Only the user holds the throwaway demo wallet keypair and signs mainnet transactions. Never commit keypair JSON files, `.env.local`, or `.scratch/seed-manifest.json`. Recommended funding: `~0.15 SOL` (`0.10 SOL` is tight before rent returns).

### Phase A — Pre-Flight Checks (Before Seeding)

1. Confirm the 5 MEDIUM findings in `docs/qa/security.md` (especially **M-01** tear confirmation guard and **M-02** `/api/rwa` scaled multiplier) are resolved by R1/R2/R3 and re-verified with:
   ```bash
   pnpm typecheck && pnpm test && pnpm build
   ```
2. Verify `.env.local` has valid `COINGECKO_API_KEY`, `JUPITER_API_KEY`, and `SOLANA_RPC_URL` (a free Helius/QuickNode mainnet RPC key is strongly recommended over the public mainnet endpoint to prevent HTTP `429` during live demos).
3. Fund your **throwaway** Solana wallet with `~0.15 SOL`. Export its 64-byte Solana CLI keypair JSON to a private path outside the repo (e.g., `~/.config/solana/dust2stock-throwaway.json`, `chmod 600`), and import the same throwaway wallet into Phantom or Backpack.

---

### Phase B — Gate G1 Tracer Bullet Rehearsal (1 Dead + 1 Swappable Dust -> SPYx)

1. **Seed 1 dead token** (dry-run cost preview first, then execute with `--confirm-mainnet`):
   ```bash
   pnpm exec tsx scripts/seed-demo-wallet.ts --mainnet --keypair ~/.config/solana/dust2stock-throwaway.json --count 1
   pnpm exec tsx scripts/seed-demo-wallet.ts --mainnet --keypair ~/.config/solana/dust2stock-throwaway.json --count 1 --confirm-mainnet
   ```
2. **Acquire 1 small liquid dust position** (`~$1.00–$1.50` of `BONK` or `JUP` via Phantom/Jupiter swap on the throwaway wallet).
3. **Run the app locally:**
   ```bash
   pnpm dev
   ```
   Open `http://localhost:3000`.
4. **Execute tracer sweep:**
   - Connect throwaway wallet -> verify scan finishes `< 5 s`, showing `1` dead confirmed (`BSOUP`) and `1` swappable dust token.
   - Verify `"Data by Coingecko API"` is visible on RWA selector, receipt, and footer.
   - Hold-to-confirm **Sweep to S&P 500 (SPYx)** -> inspect **What You Sign Is What You See** modal (every tx `ALLOWLIST VERIFIED`, `closeDestinations === owner`, simulated CU & byte size).
   - Approve transactions in wallet -> watch `ExecutionStepper` confirm each tx -> verify receipt tears ONLY on confirmation of the final transaction.
   - Capture the 3 Solscan transaction links (cleanup burn+close, swap+close, rent buy) and verify SPYx **Scaled UI Amount** increased on Solscan. Record them in `docs/qa/tracer.md`.

---

### Phase C — Full 12-Dead + 4-Swappable Demo Seeding & Deploy (T15 -> Gate G5)

1. **Seed 12 dead tokens (10 SPL + 2 Token-2022):**
   ```bash
   pnpm exec tsx scripts/seed-demo-wallet.ts --mainnet --keypair ~/.config/solana/dust2stock-throwaway.json --count 12 --confirm-mainnet
   ```
   Manifest saves to `.scratch/seed-manifest.json` (public addresses only; no private keys).
2. **Acquire 4 real swappable dust positions** (`~$1.00–$2.00` each of liquid Solana tokens such as `BONK`, `WIF`, `POPCAT`, `JUP`).
3. **Public Deploy & Pre-Deploy PII/Key Check (Vercel `dust2stock`):**
   - Set `COINGECKO_API_KEY`, `JUPITER_API_KEY`, `SOLANA_RPC_URL` as server-only Vercel Project Environment Variables.
   - Verify `.gitignore` excludes `.env*`, `*.keypair`, `.scratch/`, `.gemini/` before pushing to the public repo (org/account without personal name).
   - After deploying to `https://dust2stock.vercel.app`, verify headers & zero console errors:
     ```bash
     curl -sSI https://dust2stock.vercel.app | grep -iE 'content-security-policy|x-frame-options|x-content-type-options|referrer-policy|access-control-allow-origin'
     curl -sSI https://dust2stock.vercel.app/api/health | grep -iE 'cache-control|access-control-allow-origin'
     ```
     Confirm CSP/security headers are present, `Cache-Control: no-store` on `/api/*`, and NO `Access-Control-Allow-Origin: *`.

---

### Phase D — Gate G5 Mainnet Rehearsal Checklist (Deployed URL)

Execute every item on `https://dust2stock.vercel.app` (NOT `localhost`):

- [ ] **1. Clean browser profile:** Fresh browser profile, wallet extension initially locked, DevTools console open (confirm zero errors / zero CSP violations).
- [ ] **2. Connect & Scan (`< 5 s`):** Connect throwaway wallet; verify 12 dead tokens (10 SPL + 2 Token-2022) and 4 swappable dust tokens appear with accurate totals and rent (`~0.002 SOL` per legacy account).
- [ ] **3. Attribution & Legal Notice:** Confirm `"Data by Coingecko API"` appears on the RWA selector, receipt, and footer, and `"Issued by Backed... Not available to US persons. Not investment advice."` appears on the page/certificate.
- [ ] **4. Target Selector (P1):** Toggle `SPYx` -> `NVDAx` -> `GLDx` (verify GLDx thin-liquidity notice appears; switch back to `SPYx` default before sweeping).
- [ ] **5. Hold-to-Confirm & WYSIWYS Review:** Hold 1.5s to burn & build -> verify `TransactionReviewModal` lists decoded instructions, program allowlist badges, owner close destinations, and scaled UI output.
- [ ] **6. Sign, Confirm & Tear Timing:** Approve wallet prompts (note exact prompt count aloud if sequential) -> confirm `ExecutionStepper` tracks every tx -> verify **Receipt Tear & Stock Certificate** fires ONLY after the final transaction confirms on-chain.
- [ ] **7. Certificate & Solscan Proof:** Verify certificate displays **Scaled UI Amount** (not raw integer units), swept account count, reclaimed rent, and a working Solscan link.
- [ ] **8. Reset & Take 2 Repeatability:**
  ```bash
  pnpm exec tsx scripts/seed-demo-wallet.ts --reset --mainnet --keypair ~/.config/solana/dust2stock-throwaway.json --manifest .scratch/seed-manifest.json --confirm-mainnet
  ```
  Re-seed and confirm a second take behaves identically.
- [ ] **9. Failure Drills:**
  - Reject a wallet signature -> verify yellow `"Wallet Signature Declined"` banner with `"Retry Wallet Signature"` button and zero tear animation.
  - Simulate/observe RPC `429` or expired blockhash -> verify `"Rebuild Fresh Bundle"` banner and Solscan links for any already-sent transactions (no stranded half-done state).
  - Verify demoted-item banner appears cleanly if a single swap quote fails.
- [ ] **10. Physical 80 mm Thermal Print (`/receipt/print`):** Open `/receipt/print`, trigger browser Print Preview -> confirm `80 mm` monochrome strip layout, crisp QR code pointing to Solscan tx URL, `"Data by Coingecko API"`, and legal disclaimer; print 1 primary + 1 backup physical strip for the pitch video.
- [ ] **11. Post-Rehearsal Balance Check:** Confirm remaining SOL balance covers fees for the final recording take.
- [ ] **12. Recording & Pitch Fact Check (`<= 3 min` video, `60 s` pitch):**
  - Keep `53.2%` stat with its definition (do NOT claim `"69% of Pump.fun"`).
  - Frame rent honestly (`"older accounts hold more rent than new ones will, about 0.002 SOL each"`).
  - Live URL `dust2stock.vercel.app`, physical receipt tear moment, and on-screen certificate with Solscan link clearly visible.
