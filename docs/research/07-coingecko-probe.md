# CoinGecko Probe & Tier Check (Spike A — T02)

Probed on: `2026-12-13T12:17:27Z`–`2026-12-13T12:21:08Z` via `scripts/probe.ts`.
All raw responses (with request/auth headers omitted and RPC URL redacted) are recorded under `fixtures/raw/`.

---

## 1. Key Tier, Rate-Limit Headers & Endpoint Status Matrix

### Key Tier Identification
- **Detected Tier:** `demo` (CoinGecko free Demo plan).
- **Working Base URL & Auth Header:** `https://api.coingecko.com/api/v3` with header `x-cg-demo-api-key`.
- **Pro Host Result:** Calling `https://pro-api.coingecko.com/api/v3/ping` or `.../onchain/simple/networks/solana/token_price/{SPYx}` with `x-cg-pro-api-key` returned **HTTP `400`** (`error_code: 10011`, message: `"If you are using Demo API key, please change your root URL from pro-api.coingecko.com to api.coingecko.com"`).
- Evidence: `fixtures/raw/cg-tier-check.json`.

### Observed Headers & Rate Limits
- CoinGecko Demo responses did **not** emit `x-ratelimit-limit` / `x-ratelimit-remaining` headers; they returned Cloudflare / CDN cache headers:
  - `/ping`: `cache-control: max-age=0, private, must-revalidate`, `cf-cache-status: BYPASS`
  - `/onchain/simple/...` & `/onchain/networks/solana/tokens/multi/...`: `cache-control: max-age=30, public, must-revalidate, s-maxage=60`
  - `/rwas/list`, `/rwas/markets`: `cache-control: max-age=30, public, must-revalidate, s-maxage=300` (or `s-maxage=60`)
  - `/coins/nvidia-xstock`: `cache-control: max-age=30, public, must-revalidate, s-maxage=60`
- Empirical batch cap on Demo tier for `/onchain/networks/solana/tokens/multi/{addresses}`: **30 addresses max per request**. Sending 30 returned **HTTP `200`**; sending 31 returned **HTTP `401`** with `error_message: "maximum 30 addresses allowed. Upgrade to Analyst plan or above to input up to 50 addresses"`.
- Evidence: `fixtures/raw/cg-tokens-multi.json` (`overLimitTest`).

### Full Probed Endpoint Matrix

| Endpoint | Host | HTTP Status | Observed Behavior | Raw Evidence |
|---|---|---|---|---|
| `GET /ping` | `api.coingecko.com` | `200` | `{"gecko_says": "(V3) To the Moon!"}` | `fixtures/raw/cg-tier-check.json` |
| `GET /ping` | `pro-api.coingecko.com` | `400` | `error_code: 10011` (Demo key rejected on Pro host) | `fixtures/raw/cg-tier-check.json` |
| `GET /onchain/simple/networks/solana/token_price/{SPYx}` | `api.coingecko.com` | `200` | Returns USD price string | `fixtures/raw/cg-tier-check.json` |
| `GET /onchain/simple/networks/solana/token_price/{SPYx}` | `pro-api.coingecko.com` | `400` | `error_code: 10011` | `fixtures/raw/cg-tier-check.json` |
| `GET /onchain/wallets/{addr}/balances?networks=solana` | `api.coingecko.com` | `401` | `"This request is exclusive to Analyst plan or above subscribers only."` | `fixtures/raw/cg-wallet-balances.json` |
| `GET /onchain/wallets/{addr}/pnl?networks=solana` | `api.coingecko.com` | `401` | `"This request is exclusive to Analyst plan or above subscribers only."` | `fixtures/raw/cg-wallet-pnl.json` |
| `GET /rwas/list` | `api.coingecko.com` | `200` | Returns 1,913 RWA entries (`id`, `symbol`, `name`, `asset_type`) | `fixtures/raw/cg-rwas-list.json` |
| `GET /rwas/issuers/list` | `api.coingecko.com` | `200` | Returns 34 issuers including `xstocks-ecosystem` (`xStocks`) | `fixtures/raw/cg-rwas-issuers-list.json` |
| `GET /rwas/issuers/xstocks-ecosystem` | `api.coingecko.com` | `200` | Returns 906 xStocks tokens with `id`, `symbol`, `name`, and `platforms.solana` mints | `fixtures/raw/cg-rwas-xstocks-extra.json` |
| `GET /rwas/markets?per_page=250&page=1..2` | `api.coingecko.com` | `200` | Returns 250 items/page with `tokenized_market_data` | `fixtures/raw/cg-rwas-markets.json` |
| `GET /rwas/markets?asset_type={etf,stock,commodity}` & `?issuer=xstocks-ecosystem` | `api.coingecko.com` | `200` | Filters work (`etf`: 50, `stock`: 50, `commodity`: 2, `issuer=xstocks-ecosystem`: 50) | `fixtures/raw/cg-rwas-filters.json` |
| `GET /rwas/{id}` | `api.coingecko.com` | `200` | Returns RWA metadata (`id`, `symbol`, `name`, `asset_type`, `image`, `web_slug`) | `fixtures/raw/cg-rwas-details.json` |
| `GET /simple/price?ids=sp500-xstock,gold-xstock,nvidia-xstock&vs_currencies=usd&include_24hr_change=true&include_market_cap=true&include_24hr_vol=true` | `api.coingecko.com` | `200` | Returns exact xStock token USD price, market cap, 24h volume, and 24h change | `fixtures/raw/cg-rwas-xstocks-extra.json` |
| `GET /onchain/simple/networks/solana/token_price/{addresses}` | `api.coingecko.com` | `200` | Returns `token_prices`, `market_cap_usd`, `h24_volume_usd`, `total_reserve_in_usd`; omits unindexed mints | `fixtures/raw/cg-simple-token-price.json` |
| `GET /onchain/networks/solana/tokens/multi/{addresses}` (<= 30 mints) | `api.coingecko.com` | `200` | Returns `price_usd`, `total_reserve_in_usd`, `coingecko_coin_id`, `volume_usd.h24`, `market_cap_usd`; omits unindexed mints | `fixtures/raw/cg-tokens-multi.json` |
| `GET /onchain/networks/solana/tokens/multi/{31_mints}` | `api.coingecko.com` | `401` | `"maximum 30 addresses allowed"` | `fixtures/raw/cg-tokens-multi.json` |
| `GET /coins/nvidia-xstock` | `api.coingecko.com` | `200` | Confirms `platforms.solana = Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh`, 8 decimals | `fixtures/raw/cg-coin-nvidia-xstock.json` |
| `GET /networks/solana/tokens/multi/{addresses}` (GeckoTerminal public) | `api.geckoterminal.com` | `200` | Keyless backup matching `/onchain/networks/solana/tokens/multi/{addresses}` | `fixtures/raw/gt-tokens-multi.json` |
| Solana RPC `getTokenAccountsByOwner` (Token + Token-2022) | `SOLANA_RPC_URL` | `200` | Probed `Bv35b964aQLuHiHHMpKxjUwQ2WMGVF4R3LpCpjeYfiLY`: 47 token accounts (26 zero-balance, 15 Token-2022) | `fixtures/raw/rpc-token-accounts.json` |
| Solana RPC `getMultipleAccounts` (SPYx, GLDx, NVDAx) | `SOLANA_RPC_URL` | `200` | Confirmed Token-2022 extensions (`scaledUiAmountConfig`, `pausableConfig`, etc.) | `fixtures/raw/rpc-xstock-mints.json` |

---

## 2. Wallet Holdings, Unpriced/Zero-Balance/Self-Minted Tokens (`/balances` vs Free Fallback)

### `/onchain/wallets/{addr}/balances?networks=solana`
- **Status:** HTTP **`401`** on the Demo key (`"This request is exclusive to Analyst plan or above subscribers only"`), recorded in `fixtures/raw/cg-wallet-balances.json`.
- Because `/balances` is locked behind the paid Analyst+ plan, it **cannot** be used to enumerate holdings, zero-balance accounts, or spam tokens on the Demo tier.

### Applied Free Fallback (`decisions.md` table)
Per `decisions.md` ("Free-tier adaptation"), Dust2Stock uses:
1. **Holdings source of truth:** Solana RPC `getTokenAccountsByOwner` (`encoding: 'jsonParsed'`) for both `TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA` (SPL Token) and `TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb` (Token-2022).
   - Probed public memecoin trader wallet: `Bv35b964aQLuHiHHMpKxjUwQ2WMGVF4R3LpCpjeYfiLY` (`fixtures/raw/rpc-token-accounts.json`).
   - Found **47 token accounts** across **47 unique mints**, including **26 zero-balance (`amountRaw: "0"`) accounts** and **15 Token-2022 accounts**.
2. **Price & pool reserve enrichment:** CoinGecko `GET /onchain/networks/solana/tokens/multi/{addresses}` in batches of `<= 30` addresses (2 batches for 52 queried mints: 30 + 22, both HTTP `200`, recorded in `fixtures/raw/cg-tokens-multi.json`; GeckoTerminal `api.geckoterminal.com/api/v2/networks/solana/tokens/multi/{addresses}` serves as an identical keyless backup if Demo quota throttles).

### Null / Omitted Field Behavior on `/onchain/networks/solana/tokens/multi/{addresses}`
Across the 52 mints queried in `fixtures/raw/cg-tokens-multi.json` (47 wallet mints + SPYx, GLDx, NVDAx, BONK + unindexed test mint `11111111111111111111111111111112`):
- **51 records returned**, **1 omitted** (`11111111111111111111111111111112`).
- **Unindexed / self-minted tokens (never had a GeckoTerminal pool):** **Omitted** from both `/onchain/networks/solana/tokens/multi/{addresses}` (`data[]` simply skips them) and `/onchain/simple/networks/solana/token_price/{addresses}` (`attributes.token_prices` omits the key, `fixtures/raw/cg-simple-token-price.json`).
- **Indexed dead token (had a pool that drained):** Returned in `data[]` with string `"0.0"` reserve and `null` price/coin ID — e.g. `GefCX1aMjfEenSUrv6L9rEKdUy6kJ3BfDY4Mt2X7N8sr` (`KET`):
  - `coingecko_coin_id: null`
  - `price_usd: null`
  - `fdv_usd: null`
  - `market_cap_usd: null`
  - `total_reserve_in_usd: "0.0"`
  - `volume_usd.h24: "0.0"`
- **Indexed illiquid/unpriced token WITH active pool reserve:** Of the 51 returned tokens, **19** had `price_usd: null` and **35** had `coingecko_coin_id: null`, yet **18 of those 19 unpriced tokens still had `total_reserve_in_usd > 0`** — e.g. `9y4hcMfNfbLKRCnc97hi6gHU1REAeebqaTN2j1LCkyDJ` (`apeonfone`) had `price_usd: null`, `coingecko_coin_id: null`, `volume_usd.h24: "0.0"`, and `total_reserve_in_usd: "3977.571179501638726742928"`.
  - **Consequence for `planSweep`:** `price_usd === null` alone MUST NEVER trigger `dead_confirmed`. Checking `total_reserve_in_usd` protects tokens like `apeonfone` ($3,977 reserve) in `unknown_protected`.
  - **Consequence for self-minted tokens in T05:** Freshly minted tokens created by `scripts/seed-demo-wallet.ts` (with no DEX pool) will be **omitted** by `tokens/multi` when the HTTP `200` response succeeds, whereas an HTTP error (`429`/`5xx`) leaves the mint unverified. In `/api/scan`, if `tokens/multi` succeeds (`200`) and omits a mint, we should distinguish "CoinGecko lookup succeeded and found zero indexed pools (`totalReserveInUsd: 0`, `priceSource: 'coingecko_onchain_tokens'`)" from "CoinGecko lookup failed (`totalReserveInUsd: null`, `priceSource: 'none'`)" — OR confirm with Lead if omitted plain fungible mints with `total_reserve_in_usd` absent on a `200` batch call qualify as zero-pool `dead_confirmed` once `isNftLike`, freeze, delegate, and extensions are cleared.

---

## 3. Wallet PnL (`/pnl`)

- **Endpoint:** `GET /onchain/wallets/Bv35b964aQLuHiHHMpKxjUwQ2WMGVF4R3LpCpjeYfiLY/pnl?networks=solana`
- **Status:** HTTP **`401`** on the Demo key (`"This request is exclusive to Analyst plan or above subscribers only"`), recorded in `fixtures/raw/cg-wallet-pnl.json`.
- **Applied Fallback (`decisions.md`):** Drop live realized/unrealized PnL and never fabricate PnL. Set `dataSources.pnl = 'computed_fallback'` and `pnlSummary.mode = 'graveyard_estimate'` (showing dead token count and current RPC/CoinGecko graveyard valuation honestly, with `totalRealizedPnlUsd: null` and `totalUnrealizedPnlUsd: null`).

---

## 4. RWA Mapping for SPYx, GLDx, NVDAx & `/rwas/markets` Behavior

### What `/rwas/list` and `/rwas/markets` Actually Track
- `GET /rwas/list` (`200`, `fixtures/raw/cg-rwas-list.json`, 1,913 items) and `GET /rwas/markets` (`200`, `fixtures/raw/cg-rwas-markets.json`) track **the underlying real-world asset / ETF / stock**, NOT the specific xStocks Solana token!
- Notice in `fixtures/raw/cg-rwas-markets.json` and `fixtures/raw/cg-rwas-filters.json`:
  - `GET /rwas/markets?issuer=xstocks-ecosystem` works (`200`, returns 50 underlying RWAs whose issuers include xStocks), **but** the `tokenized_market_data` returned is the **aggregated market across all issuers** (for example `spdr-s-p-500-etf-trust` shows `market_cap: 202172005`, `current_price: 709.75`, whereas `sp500-xstock` alone has `market_cap_usd: 82410423.30` and on-chain Solana price `$716.62`).
  - `asset_type` filter values `etf`, `stock`, `commodity` all work (`200`).
  - `GET /rwas/{id}` (`200`, `fixtures/raw/cg-rwas-details.json`) returns only underlying asset metadata (`id`, `symbol`, `name`, `asset_type`, `image`), with no mint addresses.

### Exact RWA IDs vs CoinGecko Coin IDs vs Solana Mints

| Target | CoinGecko RWA ID (`/rwas/list`, `/rwas/markets`) | RWA Symbol / Asset Type | `/rwas/markets` Price (Aggregated) | CoinGecko Coin ID (`/rwas/issuers/xstocks-ecosystem`, `/coins/{id}`) | `/simple/price` Token Price & 24h Change | `/onchain/.../tokens/multi` Solana Price & Reserve | Pinned Solana Mint (Token-2022, 8 dec) |
|---|---|---|---|---|---|---|---|
| **SPYx** | `spdr-s-p-500-etf-trust` | `spy` (`etf`) | `$709.75` (+0.042%) | `sp500-xstock` | `$710.14` (`+0.163%`) | `$716.62` (`$2,642,202` reserve) | `XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W` |
| **GLDx** | `spdr-gold-shares` | `gld` (`etf`) — **never use `gold` (`xau`, `$3,707.98`)** | `$341.37` (+0.230%) | `gold-xstock` | `$341.52` (`+0.081%`) | `$342.48` (`$956,197` reserve) | `Xsv9hRk1z5ystj9MhnA7Lq4vjSsLwzL2nxrwmwtD3re` |
| **NVDAx** | `nvidia` | `nvda` (`stock`) | `$127.98` (+0.260%) | `nvidia-xstock` | `$127.99` (`+0.133%`) | `$128.64` (`$4,027,106` reserve) | `Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh` |

### Key Discovery: `GET /rwas/issuers/xstocks-ecosystem` & `/simple/price`
- `GET /rwas/issuers/xstocks-ecosystem` (`200`, `fixtures/raw/cg-rwas-xstocks-extra.json`) returns all **906** xStocks tokens with their exact `id` (`sp500-xstock`, `gold-xstock`, `nvidia-xstock`), `symbol`, `name`, and `platforms.solana` mint addresses!
- `GET /simple/price?ids=sp500-xstock,gold-xstock,nvidia-xstock&vs_currencies=usd&include_24hr_change=true&include_market_cap=true&include_24hr_vol=true` (`200`) returns token-specific USD price, market cap, 24h volume, and 24h change percentage, while `GET /onchain/networks/solana/tokens/multi/{mints}` (`200`) adds Solana DEX `total_reserve_in_usd`!
- **NVDAx Verification Closed:** `GET /coins/nvidia-xstock` returned `200` (`fixtures/raw/cg-coin-nvidia-xstock.json`), confirming `platforms.solana = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh"` and `detail_platforms.solana.decimal_place = 8`. On-chain RPC `getMultipleAccounts` (`fixtures/raw/rpc-xstock-mints.json`) confirmed all three xStock mints remain unpaused (`pausableConfig.paused: false`) with Token-2022 `scaledUiAmountConfig` (`SPYx`: `1.0057321559499792`, `GLDx`: `1`, `NVDAx`: `1.001701196801074`).

---

## 5. Recommended `contracts.md` Updates (For Lead)

### Section 3.1 (`Pinned Target Mints`)
1. Fill `CoinGecko RWA ID`:
   - `SPYx`: `spdr-s-p-500-etf-trust`
   - `GLDx`: `spdr-gold-shares` (keep warning: never use `gold`)
   - `NVDAx`: `nvidia`
2. Update `NVDAx` **Verification Status** from `Partially verified` to **`Verified`** — `GET /coins/nvidia-xstock` returned HTTP `200`, matching `platforms.solana = Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh` (8 decimals), `/rwas/issuers/xstocks-ecosystem`, `/onchain/networks/solana/tokens/multi`, and mainnet RPC `getMultipleAccounts`.

### Section 6 (`Free-Tier Adaptation & CoinGecko Endpoint Status`)

| Data Need | Preferred Endpoint (if key allows) | Free Fallback | T02 HTTP Status | Selected Route |
|---|---|---|---|---|
| Key tier & auth header | Paid (`pro-api.coingecko.com`, `x-cg-pro-api-key`) or Demo (`api.coingecko.com`, `x-cg-demo-api-key`) | Demo (`api.coingecko.com`) or keyless GeckoTerminal (`api.geckoterminal.com/api/v2`) | Demo `200` / Pro `400` (`10011`) | **Demo (`api.coingecko.com`, `x-cg-demo-api-key`)** |
| Wallet holdings | `GET /onchain/wallets/{addr}/balances?networks=solana` | Solana RPC `getTokenAccountsByOwner` (Token + Token-2022, `jsonParsed`) | `401` (Analyst+ only) | **Solana RPC `getTokenAccountsByOwner` (Token + Token-2022)** |
| Token price & pool reserve | Balances response (`price_usd`, `total_reserve_in_usd`) | `GET /onchain/networks/solana/tokens/multi/{addresses}` (<= 30/req) or `/onchain/simple/networks/solana/token_price/{addresses}` | `200` (<= 30); `401` at 31 addresses | **`GET /onchain/networks/solana/tokens/multi/{addresses}` (chunks <= 30, 60s server cache)**, keyless `api.geckoterminal.com` backup |
| Wallet PnL recap (P1) | `GET /onchain/wallets/{addr}/pnl?networks=solana` | Drop live PnL; display honest "value left in the graveyard" from read balances | `401` (Analyst+ only) | **`computed_fallback` (`graveyard_estimate` mode)** |
| RWA target markets (P1) | `GET /rwas/markets` (with `/rwas/list` ID mapping) | Pinned mints + `/simple/price` + `/onchain/networks/solana/tokens/multi` | `/rwas/markets` `200`; `/simple/price` `200`; `/rwas/issuers/xstocks-ecosystem` `200` | **`/onchain/networks/solana/tokens/multi/{3_mints}` + `/simple/price?ids=sp500-xstock,gold-xstock,nvidia-xstock&include_24hr_change=true`** (optional `/rwas/markets?ids=spdr-s-p-500-etf-trust,spdr-gold-shares,nvidia` underlying reference) |

### Note for Section 5 (`planSweep` Classification Table)
- In `/onchain/networks/solana/tokens/multi/{addresses}`, an unindexed mint (such as a newly self-minted token with zero DEX pools) is **omitted** from `data[]` rather than returned with `total_reserve_in_usd: "0.0"`.
- Therefore, when `/api/scan` gets HTTP `200` from `tokens/multi` and a mint is **absent** from `data[]`, `/api/scan` should record `totalReserveInUsd: 0` (and `priceSource: 'coingecko_onchain_tokens'`) ONLY when the CoinGecko batch request actually succeeded (`200`), whereas an upstream failure (`429`/`5xx`) leaves `totalReserveInUsd: null` and `priceSource: 'none'` so `planSweep` keeps unverified tokens safely in `unknown_protected`.
- Note on CoinGecko's role in the hackathon entry: even with `/balances` and `/pnl` gated at `401`, CoinGecko Demo API (`tokens/multi`, `simple/price`, `rwas/markets`, `rwas/issuers/xstocks-ecosystem`, `coins/{id}`) still powers token classification (price + pool liquidity reserve), dead-token pool verification, and RWA target pricing + 24h change, and every data screen retains `"Data by Coingecko API"`.
