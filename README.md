# Dust2Stock

**Sweep your Solana memecoin graveyard into fractional tokenized stocks (`SPYx`, `NVDAx`, `GLDx`) in one receipt-tear flow.**

- **Live App:** https://dust2stock.vercel.app
- **80 mm Thermal Print View:** https://dust2stock.vercel.app/receipt/print
- **Cluster:** Solana `mainnet-beta`
- **Track:** Consumer Apps · Powered by **Data by Coingecko API**

---

## The Problem & Solution

CoinGecko's GeckoTerminal research (July 2021 – December 2025) found that **53.2% of all tracked tokens** traded at least once and are now inactive, leaving Solana wallets cluttered with dead memecoins, scattered liquid dust, and locked account rent (older token accounts hold ~`0.00204 SOL` each, more than new post-reduction accounts).

Existing Solana cleaners only burn accounts for a fee. **Dust2Stock** combines dead-token burning, empty-account rent reclamation, live dust swaps via Jupiter v2, and fractional **Backed xStocks** acquisition (`SPYx` S&P 500 xStock by default, plus `NVDAx` and `GLDx`) into a single verified flow:

```text
Connect Wallet (Wallet Standard)
        │
        ▼
POST /api/scan  ──► Solana RPC (SPL + Token-2022) + CoinGecko Demo API (tokens/multi, <=30/batch)
        │
        ▼
POST /api/plan  ──► Pure 4-Bucket Classifier (Empty · Swappable · Dead Confirmed · Unknown/Protected)
        │
        ▼
Hold-to-Confirm (1.5s for any burn)
        │
        ▼
POST /api/build ──► Jupiter /swap/v2/build + Mainnet simulateTransaction + Wire Decoder & Allowlist
        │
        ▼
WYSIWYS Decoded Review ──► Wallet Sign & Confirm ──► Receipt Tears on Final Confirmation
                                                              │
                                                              ▼
                                            Gold SPYx Certificate + Solscan + 80 mm Print QR
```

---

## Verified Mainnet Proof (Gate G1)

Executed end-to-end on Solana `mainnet-beta` using throwaway wallet `7RtBcet2t9mpTi8GNzEPNJrmtCM2PdAotPs45u32rWza` (`SPYx` scaled UI balance increased from `0.00048255` → **`0.0034674`**):

| Step | Action | Slot | Mainnet Solscan Proof |
|---|---|---|---|
| 1 | `cleanup_burn_close` (dead SPL token) | `481288068` | https://solscan.io/tx/5knSLk3rUTViZtRS3AvG6Q6vBwF2UFGHm9MtU5RsQDvh3LivkYoxucPMJnYoJP9r1HDhaycPpve4qqAprCiSP6wv |
| 2 | `cleanup_close_only` (empty `USDC` account) | `481288075` | https://solscan.io/tx/5kbUChPhxKGwxiUqtQSYZ3iyhL32UrrjCmsCxRTesE7zGRJQ6QqeiAKj3ZJwin4Ap71YmEKZDfvBvs2NTe7DPX3j |
| 3 | `swap_and_close` (`USDT` → `SPYx` + close) | `481288082` | https://solscan.io/tx/4jFQwkqjgRnQ5HpAoFbN2tuBZZDqZRfoMCUzTWnRY6F7otRhUQr1gHq5incviyxNd5febZbVTYNpihTkjj2GJfE9 |
| 4 | `rent_buy` (reclaimed SOL rent → `SPYx`) | `481288090` | https://solscan.io/tx/2EdtapZQFR6x3BQrxjNXh92eZKaPXEnueUDF3ATfs2eo9eTmgpfV637C87454A7d5ouzeb5JDcyUNVL9xQAFijcC |

*(In the same run, a thin-pool token exceeding the 5% price-impact guard was safely demoted without failing the remaining transactions, and sub-floor tokens remained protected.)*

---

## Architecture & CoinGecko API Integration

Dust2Stock is engineered for the **CoinGecko Demo (free) API tier** with server-side batching (max 30 mints/request), 60-second in-memory caching, and per-IP rate limiting. All keys stay strictly server-side (`import 'server-only'`).

| Data Need | CoinGecko Endpoint / Source | Free-Tier Architecture Notes |
|---|---|---|
| Token Prices & Pool Liquidity | `GET /onchain/networks/solana/tokens/multi/{addresses}` | Batched in chunks of `<= 30` mints (`x-cg-demo-api-key`). Separates liquid dust from confirmed zero-reserve dead tokens. Distinguishes verified HTTP `200` omitted mints (`0` reserve) from transient errors (`null` → protected). Keyless GeckoTerminal backup on transient errors. |
| RWA Market Quotes & 24h Change | `GET /simple/price` (`sp500-xstock`, `gold-xstock`, `nvidia-xstock`), `GET /rwas/markets`, `GET /rwas/issuers/xstocks-ecosystem` | Powers live USD price, 24h change %, and pool liquidity for the `SPYx` / `NVDAx` / `GLDx` selector. Pinned mainnet Token-2022 mints are cross-verified on-chain for live `scaledUiAmountConfig` and `pausableConfig`. |
| Wallet Token Accounts | Solana RPC `getTokenAccountsByOwner` (SPL Token + Token-2022) | CoinGecko `/onchain/wallets/{addr}/balances` returns HTTP `401` on Demo tier (Analyst+ only). RPC is also authoritative for token account addresses, rent lamports, frozen/delegate flags, extensions, and empty accounts. |
| Graveyard Recap / PnL | Honest `graveyard_estimate` fallback | CoinGecko `/onchain/wallets/{addr}/pnl` returns HTTP `401` on Demo tier (Analyst+ only). Rather than fabricating historical PnL, the receipt displays verified dead-token counts and live current valuations. |

> **Data by Coingecko API**

---

## API Routes

All routes enforce `zod` schema validation, bounded array limits, per-IP rate limiting, same-origin responses (no wildcard CORS), and `Cache-Control: no-store`:

| Method & Route | Purpose | Key Guards |
|---|---|---|
| `GET /api/health` | Health & cluster probe (`mainnet-beta`) | `Cache-Control: no-store` |
| `POST /api/scan` | Scans SPL + Token-2022 accounts via RPC and overlays CoinGecko price/reserve | `isAddress` validation, 20 req/60s IP limit, 20s snapshot cache |
| `POST /api/plan` | Pure deterministic 4-bucket classification & v0 batching | `isAddress` check, max `250` holdings, 30 req/60s IP limit |
| `POST /api/build` | Builds unsigned v0 txs, simulates via mainnet RPC, decodes wire bytes | Max `30` batches / `8` burn pairs, server-side never-burn check, Jupiter mint/amount & program allowlist validation, 15 req/60s IP limit |
| `GET /api/rwa` | Returns live `SPYx`, `NVDAx`, `GLDx` prices, 24h change, reserves, and live on-chain scaling/pause state | 60s market cache, 30s mint-state cache, 30 req/60s IP limit |

---

## Transaction Engine & Measured Mainnet Caps

Measured via Surfpool + live mainnet `simulateTransaction` and frozen in `docs/handoffs/contracts.md`:

- **Cleanup Burn + Close (`cleanup_burn_close`):** Max **`8`** `burnChecked + closeAccount` pairs per v0 transaction (`948` B / `~52k` CU; protocol hard limit 11 pairs at 1,209 B). Supports mixed SPL Token and Token-2022 accounts.
- **Empty Close-Only (`cleanup_close_only`):** Max **`12`** `closeAccount` instructions per v0 transaction (`720` B / `~31.8k` CU).
- **Swap + Close (`swap_and_close`):** **`1`** Jupiter `/swap/v2/build` full-balance swap (`maxBytes: 1100`, `maxAccounts: 58`) + source `closeAccount` per v0 transaction.
- **Rent Buy (`rent_buy`):** Converts exact net reclaimed lamports (minus `50,000` lamports/tx fee reserve and `790,525` lamports Token-2022 SPYx ATA rent if missing) into the selected xStock.
- **Fault Isolation:** Every built transaction is simulated (`sigVerify: false`); a single failing item is demoted to `demoted[]` with a human reason without failing the sweep.

---

## Safety, Security & Verification (`102/102` Tests Passing)

- **Client-Only Signing via Wallet Standard:** Built with `@solana/client`, `@solana/react-hooks`, and `@solana/kit`. Users sign directly in Phantom, Backpack, or Solflare.
- **Strict 4-Bucket Classifier (`planSweep`):**
  1. `empty` — zero-balance accounts (`close_only`, pre-selected).
  2. `swappable` — liquid dust (`$0.25 <= value <= $5.00`, `reserve >= $500`, `swap_and_close`).
  3. `dead_confirmed` — confirmed zero-reserve, zero-value plain fungible tokens (`burn_and_close`, gated by **1.5s Hold-to-Confirm**).
  4. `unknown_protected` — NFT-like (`decimals: 0`, supply `1`), frozen accounts, permanent-delegate mints, withheld transfer fees, custom close authority, transfer hooks, pinned xStocks, holdings `> $5.00`, unverified/rate-limited lookups, and wrapped SOL (`wSOL` may only be unwrapped, never burned). Unpriced alone never triggers a burn.
- **What You Sign Is What You See (WYSIWYS):** Every transaction's signing summary is generated strictly by decoding `serializedBase64` wire bytes, enforcing the static program allowlist (`System`, `SPL Token`, `Token-2022`, `Associated Token`, `Compute Budget`, and `Jupiter v6` `JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4`) and verifying every `closeAccount` destination equals the connected wallet owner.
- **Token-2022 xStocks Scaling & Pause Protection:** Displays live **scaled UI amounts** (never raw integer units), blocks execution if `pausableConfig.paused` is `true`, and enforces price-impact warnings (`> 1.5%`) and demotion (`> 5.0%`).
- **Receipt Tear Confirmation Gate:** The `motion` tear animation fires **strictly** on `sweep_completed` after verified `confirmed`/`finalized` on-chain status (`err: null`), honoring `prefers-reduced-motion`.
- **Untrusted Metadata & HTTP Security Headers:** Token names/symbols are truncated (`<= 40` / `<= 12` chars) and rendered strictly as escaped React text; logo URIs require `https://`. `next.config.ts` enforces strict `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `Permissions-Policy`.
- **Test & Audit Coverage:** `102/102` passing Vitest tests (`src/lib/sweep/plan.test.ts`, `src/lib/sweep/decode.test.ts`, `tests/tx-safety.test.ts`, `tests/hostile-input.test.ts`) and security review (`docs/qa/security.md`: `0 HIGH`, `0 open MEDIUM`, zero secret leaks across repo and `.next/static/`).

---

## Project Structure

```text
src/
  app/
    (site)/page.tsx               Main 2-column split-stage receipt & certificate app
    (site)/receipt/print/page.tsx 80 mm monochrome thermal print view + QR code
    api/{health,scan,plan,build,rwa}/route.ts
  components/                     Thermal receipt, RWA selector, hold-to-confirm, WYSIWYS modal, stepper, tear certificate
  lib/
    coingecko/                    Server-only Demo API client, Solana RPC scanner, IP rate limiter
    jupiter/                      Server-only Jupiter /swap/v2/build client & allowlist validator
    sweep/                        Pure planSweep, wire v0 decoder, transaction builder, constants, types
scripts/
  probe.ts                        CoinGecko tier & endpoint probe
  seed-demo-wallet.ts             Seeds 12 worthless tokens (10 SPL + 2 Token-2022) + --reset cleanup
fixtures/
  wallet-12-dead.json             Static 12-dead + 4-swappable + hostile-input demo fixture
tests/                            Adversarial tx-safety & hostile-input verification suites
docs/                             Frozen contracts, CoinGecko probe report, security & integration QA reports
```

---

## Local Setup & Commands

### Prerequisites
- Node.js 20+
- `pnpm`

### Environment Variables
Create `.env.local` in the project root (git-ignored; never commit or expose to client bundles):

```bash
COINGECKO_API_KEY=your_coingecko_demo_api_key
JUPITER_API_KEY=your_jupiter_free_api_key
SOLANA_RPC_URL=https://api.mainnet-beta.solana.com
```

### Run & Verify

```bash
pnpm install
pnpm dev
```

Open `http://localhost:3000` (connect a wallet or click **Preview 12-Dead Demo**) and `http://localhost:3000/receipt/print` for the 80 mm thermal print layout.

```bash
pnpm typecheck
pnpm test
pnpm build
```

### Demo Wallet Seeding & Reset

```bash
# Local Surfpool dry-run (ephemeral local keypair, seeds 12 tokens + verifies + resets)
pnpm exec tsx scripts/seed-demo-wallet.ts --local

# Mainnet cost preview (read-only)
node --env-file=.env.local scripts/seed-demo-wallet.ts --mainnet --keypair /path/to/throwaway.json --count 12

# Mainnet seed & reset (throwaway wallet only)
node --env-file=.env.local scripts/seed-demo-wallet.ts --mainnet --keypair /path/to/throwaway.json --count 12 --confirm-mainnet
node --env-file=.env.local scripts/seed-demo-wallet.ts --reset --mainnet --keypair /path/to/throwaway.json --manifest .scratch/seed-manifest.json --confirm-mainnet
```

---

## Pinned Target Mints (Solana Mainnet-Beta, Token-2022)

| Symbol | Name | Mint Address | CoinGecko Coin ID | CoinGecko RWA ID |
|---|---|---|---|---|
| **SPYx** *(Default)* | SP500 xStock | `XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W` | `sp500-xstock` | `spdr-s-p-500-etf-trust` |
| **NVDAx** | NVIDIA xStock | `Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh` | `nvidia-xstock` | `nvidia` |
| **GLDx** | Gold xStock | `Xsv9hRk1z5ystj9MhnA7Lq4vjSsLwzL2nxrwmwtD3re` | `gold-xstock` | `spdr-gold-shares` |

---

## Attribution & Legal Notice

- **Data by Coingecko API**
- **Issued by Backed. Tokenized tracker certificate, not a bank deposit. Not available to US persons. Not investment advice.**
