# Dust2Stock

> Connect your Solana wallet cluttered with dozens of dead and dusty memecoins, and in one receipt-tear flow sweep all liquid dust into tokenized S&P 500 (`SPYx`), tokenized Gold (`GLDx`), or NVIDIA (`NVDAx`) while burning confirmed dead tokens and closing empty accounts to reclaim your SOL rent deposits.

## Submission Links

| Item | Link |
|---|---|
| **Live App** | https://dust2stock.vercel.app |
| **80 mm Print View** | https://dust2stock.vercel.app/receipt/print |
| **Public GitHub Repo** | https://github.com/Candra0x6/DUST2STOCK |
| **Demo Video (≤ 3 min)** | https://youtu.be/tdy9HK3Bsds |
| **Network & Track** | Solana `mainnet-beta` · Consumer Apps · **Data by Coingecko API** |

---

## Screenshots

### 1. Landing & One-Click Wallet Connect
![Dust2Stock Landing](docs/screenshots/01-landing.png)

### 2. Memecoin Graveyard Receipt & Live SPYx Stock Certificate Preview
![Memecoin Graveyard Receipt and SPYx Certificate](docs/screenshots/02-graveyard-receipt-spyx.png)

### 3. Tokenized Gold (`GLDx`) Selector with Thin-Liquidity Warning & Protected Accounts Guard
![GLDx Thin-Liquidity Warning and Protected Accounts Drawer](docs/screenshots/03-gldx-protected-view.png)

### 4. 80 mm Monochrome Thermal Receipt & Detachable Stock Certificate (`/receipt/print`)
![80 mm Thermal Print View](docs/screenshots/04-print-80mm-receipt.png)

---

## Overview

CoinGecko's GeckoTerminal research (July 2021 – December 2025) found that **53.2% of all tracked tokens** traded at least once and are now inactive—leaving Solana wallets filled with worthless SPL accounts, scattered dust, and locked rent deposits (~`0.00204 SOL` per legacy token account; older accounts hold more rent than new post-reduction accounts).

Existing Solana cleaners only burn dead accounts for a fee. **Dust2Stock** unifies dead-token cleanup, empty-account rent reclamation, live dust swaps, and fractional **Backed xStocks** acquisition (`SPYx` by default, plus `NVDAx` and `GLDx`) into a single verified flow:

```text
Connect Wallet (Wallet Standard)
        │
        ▼
POST /api/scan  ──► Solana RPC (SPL + Token-2022) + CoinGecko Pro API (tokens/multi <=50, wallet balances & live PnL)
        │
        ▼
POST /api/plan  ──► Pure 4-Bucket Classifier (Empty · Swappable · Dead Confirmed · Protected)
        │
        ▼
Hold-to-Confirm (1.5s required for any burn)
        │
        ▼
POST /api/build ──► Jupiter /swap/v2/build + Mainnet simulateTransaction + Wire Decoder & Allowlist
        │
        ▼
WYSIWYS Review  ──► Wallet Sign & Confirm ──► Receipt Tears Strictly on Final Confirmation
                                                          │
                                                          ▼
                                        Gold Stock Certificate + Solscan + 80 mm Print QR
```

---

## How CoinGecko API is used

All CoinGecko requests execute **strictly server-side** against **CoinGecko Pro API (`https://pro-api.coingecko.com/api/v3`)** (`src/lib/coingecko/client.ts`, guarded by `import 'server-only'`) using `COINGECKO_API_KEY` (`x-cg-pro-api-key`) from `process.env` with zero client-bundle exposure, per-mint 60-second in-memory caching, and per-IP rate limiting. Every data screen renders the required attribution **`Data by Coingecko API`**.

| Purpose | CoinGecko Pro Endpoint (`pro-api.coingecko.com/api/v3`) | How It Powers Dust2Stock |
|---|---|---|
| **Token Valuation & Pool Liquidity Classification** | `GET /onchain/networks/solana/tokens/multi/{addresses}` (`x-cg-pro-api-key`, batched `<= 50` mints/call) | Supplies `price_usd`, `coingecko_coin_id`, and `total_reserve_in_usd` for every SPL / Token-2022 mint in the wallet. Separates liquid swappable dust (`$0.25 <= value <= $5.00` and `reserve >= $500`) from confirmed zero-liquidity dead tokens (`total_reserve_in_usd === 0` on a verified HTTP `200`). Protects unpriced tokens that still hold pool liquidity from accidental burns. |
| **Live Wallet Balances Enrichment** | `GET /onchain/wallets/{address}/balances?networks=solana` | Enriches Solana RPC account reads with CoinGecko on-chain wallet pricing, symbols, coin IDs, and pool liquidity reserves while Solana RPC remains authoritative for exact rent lamports, empty accounts, and Token-2022 safety extensions. |
| **Live Wallet PnL** | `GET /onchain/wallets/{address}/pnl?networks=solana` | Powers real-time **Realized & Unrealized Wallet PnL** directly inside the Graveyard Receipt header (`mode: "coingecko_live"`), surfaced cleanly for any connected Solana wallet. |
| **RWA Destination Market Data (`SPYx`, `NVDAx`, `GLDx`)** | `GET /rwas/markets?per_page=100&page=1` + `GET /simple/price?ids=sp500-xstock,gold-xstock,nvidia-xstock&vs_currencies=usd&include_24hr_change=true&include_market_cap=true&include_24hr_vol=true` | Powers live tokenized S&P 500 (`spdr-s-p-500-etf-trust`), Gold (`spdr-gold-shares`), and NVIDIA (`nvidia`) prices, 24h changes, market caps, and Solana DEX liquidity depth in the destination selector (`GET /api/rwa`), paired with pinned mainnet Token-2022 mint verification. |

> **Data by Coingecko API**

---

## How Solana is used

Dust2Stock targets **Solana `mainnet-beta`** using modern `@solana/kit`, `@solana/client`, `@solana/react-hooks`, and `@solana-program/*` instruction builders:

- **Wallet Standard Connection & Client-Side Signing:** Connects to Phantom, Backpack, or Solflare via Wallet Standard (`autoDiscover()`). Users inspect and sign transactions directly in their wallet.
- **Dual-Program On-Chain Account Scanning (`src/lib/coingecko/scan.ts`):** Queries `getBalance`, `getTokenAccountsByOwner` for both **SPL Token** (`TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA`) and **Token-2022** (`TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb`), and chunked `getMultipleAccounts` to inspect mint supply, freeze state, delegates, withheld transfer fees, transfer hooks, and Token-2022 xStocks extensions (`scaledUiAmountConfig`, `pausableConfig`).
- **Deterministic 4-Bucket Safety Classifier (`src/lib/sweep/plan.ts`):**
  1. `empty` — zero-balance accounts (`close_only`, reclaims full rent lamports).
  2. `swappable` — liquid dust (`$0.25–$5.00`, pool reserve `>= $500`, `swap_and_close`).
  3. `dead_confirmed` — confirmed zero-reserve plain fungible tokens (`burn_and_close`, gated by **1.5s Hold-to-Confirm**).
  4. `unknown_protected` — NFT-like (`decimals: 0`, supply `1`), frozen accounts, permanent-delegate mints, withheld transfer fees, custom close authorities, active transfer hooks, pinned xStocks, holdings `> $5.00`, unverified lookups, and wrapped SOL (`wSOL` unwrap-only, never burned).
- **Versioned v0 Transaction Composition & Jupiter v2 Swaps (`src/lib/sweep/build.ts`, `src/lib/jupiter/client.ts`):**
  - `cleanup_burn_close`: up to **`8`** `burnChecked + closeAccount` pairs per v0 transaction (`948` B / `~52k` CU, mixed SPL & Token-2022).
  - `cleanup_close_only`: up to **`12`** empty `closeAccount` instructions per v0 transaction (`720` B / `~31.8k` CU).
  - `swap_and_close`: **`1`** Jupiter `/swap/v2/build` full-balance swap (`maxBytes: 1100`, `maxAccounts: 58`) + source `closeAccount` in the same v0 transaction.
  - `rent_buy`: converts exact net reclaimed lamports (minus `50,000` lamports/tx fee reserve and `790,525` lamports Token-2022 ATA rent if missing) into the chosen xStock.
  - **Mainnet Simulation & Wire Decoder (`src/lib/sweep/decode.ts`):** Every transaction is simulated via `simulateTransaction` (`sigVerify: false`) and decoded back from wire bytes to enforce the static program allowlist (`System`, `SPL Token`, `Token-2022`, `Associated Token`, `Compute Budget`, and `Jupiter v6` `JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4`) and verify every `closeAccount` destination equals the connected wallet owner. Failing items are isolated and demoted to `demoted[]` without failing the sweep.
- **Token-2022 xStocks Scaling & Pause Protection:** Displays live **scaled UI amounts** (applying on-chain `scaledUiAmountConfig` multipliers), blocks execution if `pausableConfig.paused` is `true`, and warns (`> 1.5%`) / demotes (`> 5.0%`) high price-impact routes.

### Verified Mainnet Execution Proof (Gate G1)

Executed live on Solana `mainnet-beta` using throwaway wallet `7RtBcet2t9mpTi8GNzEPNJrmtCM2PdAotPs45u32rWza` (`SPYx` scaled UI balance increased from `0.00048255` → **`0.0034674`**):

| Step | Action | Slot | Solscan Proof |
|---|---|---|---|
| 1 | `cleanup_burn_close` (dead SPL token) | `481288068` | https://solscan.io/tx/5knSLk3rUTViZtRS3AvG6Q6vBwF2UFGHm9MtU5RsQDvh3LivkYoxucPMJnYoJP9r1HDhaycPpve4qqAprCiSP6wv |
| 2 | `cleanup_close_only` (empty `USDC` account) | `481288075` | https://solscan.io/tx/5kbUChPhxKGwxiUqtQSYZ3iyhL32UrrjCmsCxRTesE7zGRJQ6QqeiAKj3ZJwin4Ap71YmEKZDfvBvs2NTe7DPX3j |
| 3 | `swap_and_close` (`USDT` → `SPYx` + close) | `481288082` | https://solscan.io/tx/4jFQwkqjgRnQ5HpAoFbN2tuBZZDqZRfoMCUzTWnRY6F7otRhUQr1gHq5incviyxNd5febZbVTYNpihTkjj2GJfE9 |
| 4 | `rent_buy` (reclaimed SOL rent → `SPYx`) | `481288090` | https://solscan.io/tx/2EdtapZQFR6x3BQrxjNXh92eZKaPXEnueUDF3ATfs2eo9eTmgpfV637C87454A7d5ouzeb5JDcyUNVL9xQAFijcC |

---

## Setup & Local Development

### Prerequisites
- Node.js `20+`
- `pnpm`

### 1. Clone & Install

```bash
git clone https://github.com/Candra0x6/DUST2STOCK.git
cd DUST2STOCK
pnpm install
```

### 2. Configure Environment Variables (`.env.example`)

Copy `.env.example` to `.env.local` (git-ignored; never commit secrets or expose them in client bundles):

```bash
cp .env.example .env.local
```

Populate the three server-only environment variables in `.env.local`:

```bash
COINGECKO_API_KEY=your_coingecko_pro_api_key
JUPITER_API_KEY=your_jupiter_free_api_key
SOLANA_RPC_URL=https://api.mainnet-beta.solana.com
```

### 3. Run Locally

```bash
pnpm dev
```

- Main app: `http://localhost:3000` (connect a wallet or click **Preview 12-Dead Demo**)
- 80 mm print view: `http://localhost:3000/receipt/print`

### 4. Tested Verification Commands (`102/102` Tests Passing)

```bash
pnpm typecheck
pnpm test
pnpm build
```

Test coverage (`4` suites, `102` tests):
- `src/lib/sweep/plan.test.ts` (`47` tests) — 4-bucket classification, never-burn guards, batching caps, target mints, determinism.
- `src/lib/sweep/decode.test.ts` (`41` tests) — wire v0 decoding, allowlist enforcement, forged plan rejection, Jupiter mint/amount validation, price-impact demotion.
- `tests/tx-safety.test.ts` (`7` tests) — adversarial program injection, paused-mint rejection, owner-only `closeAccount` proof.
- `tests/hostile-input.test.ts` (`7` tests) — XSS/prompt-injection sanitization, zero DOM injection sinks, zero client secret references, strict `sweep_completed` tear gate.

### 5. Optional Demo Wallet Seeding & Reset (`scripts/seed-demo-wallet.ts`)

```bash
# Local Surfpool dry-run (ephemeral keypair: seeds 12 dead tokens -> verifies -> resets)
pnpm exec tsx scripts/seed-demo-wallet.ts --local

# Mainnet cost preview (read-only)
node --env-file=.env.local scripts/seed-demo-wallet.ts --mainnet --keypair /path/to/throwaway.json --count 12

# Mainnet seed & reset (throwaway wallet only)
node --env-file=.env.local scripts/seed-demo-wallet.ts --mainnet --keypair /path/to/throwaway.json --count 12 --confirm-mainnet
node --env-file=.env.local scripts/seed-demo-wallet.ts --reset --mainnet --keypair /path/to/throwaway.json --manifest .scratch/seed-manifest.json --confirm-mainnet
```

---

## API Routes & Security

All routes enforce `zod` schema validation, bounded array limits, per-IP rate limiting, same-origin responses (no wildcard CORS), `Cache-Control: no-store`, and strict HTTP security headers (`Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`):

| Method & Route | Purpose |
|---|---|
| `GET /api/health` | Health & cluster check (`mainnet-beta`) |
| `POST /api/scan` | Scans SPL + Token-2022 holdings via RPC and overlays CoinGecko price & reserve data |
| `POST /api/plan` | Pure deterministic 4-bucket sweep classification & batching |
| `POST /api/build` | Builds unsigned v0 transactions, simulates on mainnet RPC, decodes wire bytes, enforces allowlist |
| `GET /api/rwa` | Live `SPYx`, `NVDAx`, `GLDx` prices, 24h changes, pool liquidity, and on-chain scaling/pause state |

Security audit report: `docs/qa/security.md` (`0 HIGH`, `0 open MEDIUM`, zero secret leaks across repo and `.next/static/`).

---

## Pinned Target Mints (Solana Mainnet-Beta, Token-2022)

| Symbol | Name | Mint Address | CoinGecko Coin ID | CoinGecko RWA ID |
|---|---|---|---|---|
| **SPYx** _(Default)_ | SP500 xStock | `XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W` | `sp500-xstock` | `spdr-s-p-500-etf-trust` |
| **NVDAx** | NVIDIA xStock | `Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh` | `nvidia-xstock` | `nvidia` |
| **GLDx** | Gold xStock | `Xsv9hRk1z5ystj9MhnA7Lq4vjSsLwzL2nxrwmwtD3re` | `gold-xstock` | `spdr-gold-shares` |

---

## Attribution & Legal Notice

- **Data by Coingecko API**
- **Issued by Backed. Tokenized tracker certificate, not a bank deposit. Not available to US persons. Not investment advice.**
