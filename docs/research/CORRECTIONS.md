# Dust2Stock — PRD & Research Corrections Log

1. **CoinGecko Tier & Endpoint Substitutions (T02, `2026-12-13`):**
   - `COINGECKO_API_KEY` is a **Demo (free)** key (`https://api.coingecko.com/api/v3` + `x-cg-demo-api-key`), not an Analyst key.
   - `GET /onchain/wallets/{addr}/balances?networks=solana` and `GET /onchain/wallets/{addr}/pnl?networks=solana` both return HTTP **`401`** ("Analyst plan or above subscribers only").
   - Substituted with Solana RPC `getTokenAccountsByOwner` (Token + Token-2022, `jsonParsed`) + `GET /onchain/networks/solana/tokens/multi/{addresses}` (empirical batch cap `30`, `401` at `31`, with `api.geckoterminal.com/api/v2` keyless backup) and `computed_fallback` (`graveyard_estimate` mode) for PnL.
   - `GET /onchain/networks/solana/tokens/multi/{addresses}` **omits** unindexed/self-minted tokens on HTTP `200` rather than returning `"0.0"` reserve.
   - `GET /rwas/issuers/xstocks-ecosystem` (`200`) DOES expose all 906 xStocks tokens with Solana mints, and `GET /simple/price?ids=sp500-xstock,gold-xstock,nvidia-xstock&include_24hr_change=true` (`200`) gives exact token-level prices and 24h changes (whereas `/rwas/markets` aggregates across issuers for underlying ETFs/stocks).

2. **Mainnet Rent Reduction Live Behavior (T03, `2026-12-13`):**
   - Live mainnet `getMinimumBalanceForRentExemption` already reflects reduced rent: a new 179-byte SPYx Token-2022 ATA costs **`790,525` lamports** (~0.00079 SOL) and a new 165-byte legacy ATA costs **`754,475` lamports**, while older pre-reduction accounts still hold **`2,039,280` lamports** (~0.00204 SOL) and refund that full balance upon `closeAccount`. Surfpool's LiteSVM runtime still uses the legacy rent rate (`2,136,720` lamports for 179B).

3. **Jupiter v2 `/build` & Surfpool Oracle (T03, `2026-12-13`):**
   - Surfpool local fork fails multi-hop Jupiter ALT routes with `InvalidProgramForExecution`; mainnet RPC `simulateTransaction` (`sigVerify: false`, `replaceRecentBlockhash: true`) is the test oracle for Jupiter swap+close transactions, while Surfpool remains useful for local `burnChecked + closeAccount` and seeding dry-runs.
   - Jupiter `/swap/v2/build` works keyless at `0.5` RPS (`30` RPM) and keyed (`JUPITER_API_KEY`) at `1` RPS (`60` RPM). No distinct browser "public key" type is needed (`JUPITER_PUBLIC_KEY_NEEDED = false`).
