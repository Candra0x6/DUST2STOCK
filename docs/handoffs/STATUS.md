# Dust2Stock — Swarm Status

Last updated: `2026-12-13`
Current phase: **All P0 + P1 code, security fixes (M-01..M-05, L-01..L-04), and Gate G0/G2/G3/G4 checks complete — ready for user mainnet signing (Gate G1), Vercel deploy (T15), and rehearsal (Gate G5)**
Active sequencing rule (`decisions.md` + user override): **All code built and verified safe first; mainnet signing held for last.**

---

## Quality Gates

| Gate | Name | Status | Criteria |
|---|---|---|---|
| **G0** | Contract freeze | **Passed** | `docs/handoffs/contracts.md` (`1.1.0-g0`) frozen with T02 tier/fallback & T03 measured caps; `pnpm build` & `tsc --noEmit` green; `fixtures/wallet-12-dead.json` verified |
| **G1** | Tracer bullet (T04) | **Passed** | Real mainnet micro-sweep executed on `7RtBcet2t9mpTi8GNzEPNJrmtCM2PdAotPs45u32rWza`; `BSOUP` burned+closed, `USDT` swapped+closed, `rent_buy` confirmed, `SPYx` UI balance rose `0.00048255` → `0.0034674`; 4 Solscan links in `docs/qa/tracer.md` |
| **G2** | Classifier (T06) | **Passed** | Pure `planSweep` table tests (`47` tests) + `decode`/`build` tests (`41` tests) = `88` core tests green |
| **G3** | Security (T13) | **Passed (0 HIGH, 0 open MEDIUM)** | `r4-verifier` audit in `docs/qa/security.md`: `102/102` tests green, zero key leaks across 237 files + `.next/static/`, zero PII, CSP + `no-store` + no wildcard CORS + rate limiting verified; all 5 MEDIUM (`M-01`..`M-05`) and `L-01`..`L-04` fixed & re-verified |
| **G4** | Integration (T14) | **Passed** | Live mainnet `simulateTransaction` passed across `SPYx`, `GLDx`, and `NVDAx` + demotion resilience; local Surfpool 12-dead (10 SPL + 2 Token-2022) cleanup simulated cleanly (`docs/qa/integration.md`) |
| **G5** | Rehearsal (T14) | **Ready for User (Mainnet Last)** | Runbook ready in `docs/qa/integration.md` (throwaway wallet + deployed URL `dust2stock.vercel.app` + 80 mm print) |
| **G6** | Freeze & Submit (T17) | **Pending User Launch** | Re-run key-leak scan after `git init`, deploy to Vercel, film 60s pitch + tear, submit |

---

## Ticket Tracker

| Ticket | Priority | Owner | Status | Evidence / Notes |
|---|---|---|---|---|
| **U0** | P0 | User | **Ready for Mainnet Step** | `.env.local` configured; throwaway wallet (~0.1–0.15 SOL) needed only when user runs mainnet seed + sweep |
| **T00** | P0 | Lead | **Done** | Project agents, skills (`dust2stock-guardrails`, `coingecko`, `solana-dev`), and `solana-mcp` configured |
| **T01** | P0 | `r3-frontend` | **Done** | Next.js 16.5.1 App Router scaffold, strict TS, pre-approved deps, framework-kit wallet connect, `/api/health` |
| **T02** | P0 | `r2-data` | **Done** | CoinGecko Demo tier probed (`docs/research/07-coingecko-probe.md`); RPC + `tokens/multi` (cap 30) + `graveyard_estimate` fallback applied; `fixtures/wallet-12-dead.json` created |
| **T03** | P0 | `r1-chain` | **Done** | `src/lib/sweep/types.ts` created; measured `CLEANUP_MAX_PAIRS_PER_TX=8`, `CLOSE_ONLY_MAX_PER_TX=12`, `JUPITER_MAX_BYTES_BUDGET=1100`, `SPYX_ATA_RENT_LAMPORTS=790525`, `TEST_ORACLE=mainnet_rpc_simulate`, `JUP6Lkb...` allowlisted |
| **T04** | P0 | `r1`/`r2`/`r3` + User | **Code Done (G1 Mainnet Last)** | End-to-end `/api/scan` → `/api/plan` → `/api/build` → signing UI verified via simulation; live mainnet signature held for user |
| **T05** | P0 | `r2-data` (+ User runs mainnet) | **Done (Surfpool Verified)** | `scripts/seed-demo-wallet.ts` verified on Surfpool: 12 tokens (10 SPL + 2 Token-2022) seeded & reset cleanly (`0` remaining); `--mainnet --keypair --confirm-mainnet` + `--count` ready (~0.017 SOL post-rent-reduction) |
| **T06** | P0 | `r1-chain` | **Done (Gate G2)** | Pure `planSweep` hardened + `47` table-driven tests passing |
| **T07** | P0 | `r1-chain` | **Done** | `buildSweepTransactions`, `decodeBuiltTransaction`, `jupiter/client.ts` hardened (fixed `priceImpactPct * 100`, `M-03` server burn guard, `M-04` Jupiter mint/amount check) + `41` tests passing |
| **T08** | P0 | `r3-frontend` | **Done** | Thermal-paper Memecoin Graveyard Receipt (`GraveyardReceipt.tsx`), static 12-dead demo toggle, escaped/truncated untrusted names, barcode footer, `"Data by Coingecko API"` |
| **T09** | P0 | `r3-frontend` | **Done** | `SweepEvent` stepper, WYSIWYS decoded review modal, hold-to-confirm burns, `motion`-only tear strictly gated on verified `sweep_completed` (`M-01` fixed), embossed gold certificate (`L-03` transparent `Est.` label) |
| **T10** | P1 | `r2-data`, `r3-frontend` | **Done** | Honest `graveyard_estimate` recap + live `SPYx` (default) / `GLDx` (thin-liquidity note & impact warnings) / `NVDAx` selector (`M-02` `bigint` multiplier fixed) |
| **T11** | P1 | `r3-frontend` | **Done** | `/receipt/print` 80 mm monochrome print view + A4 narrow-strip fallback + scannable QR code (`qrcode`) + `sessionStorage`/demo fallback |
| **T12** | P0 | `r4-verifier` | **Done** | `tests/tx-safety.test.ts` + `tests/hostile-input.test.ts` (`102/102` total tests green) |
| **T13** | P0 | `r4-verifier` + `r1`/`r2`/`r3` | **Done (Gate G3)** | `docs/qa/security.md`: `0 HIGH`, all `5 MEDIUM` (`M-01`..`M-05`) & `L-01`..`L-04` fixed & verified; zero secret/PII leaks |
| **T14** | P0 | `r4-verifier` + User | **G4 Done / G5 Ready** | `docs/qa/integration.md`: Gate G4 mainnet & Surfpool simulation passed; Gate G1/G5 mainnet rehearsal checklist ready |
| **T15** | P0 | `r3-frontend` + User | **README Ready / Deploy Pending** | `README.md` written (zero personal name/email); `.gitignore` excludes `.env*`, `.scratch/`, `.gemini/`; Vercel deploy (`dust2stock.vercel.app`) ready when user is ready |
| **T16** | P0 | User + Lead | **Pending** | 60-second pitch + 80 mm printed receipt prop + mainnet take 2 recording |
| **T17** | P0 | Lead + User | **Pending** | `git init`, final git-history key-leak scan, Vercel deploy verification, Superteam submission |

---

## Remaining User Steps (Mainnet Last)

1. Optional: swap `SOLANA_RPC_URL` in `.env.local` to a free Helius/QuickNode mainnet RPC key (public RPC rate-limits heavy scans/confirmations).
2. Follow `docs/qa/integration.md` (Gate G1 & Gate G5 runbook):
   - Seed throwaway wallet (`pnpm exec tsx scripts/seed-demo-wallet.ts --mainnet --keypair <path>` to preview cost first, then `--confirm-mainnet`), plus buy 1–4 real small dust tokens ($1–2 each).
   - Run `pnpm dev`, connect throwaway wallet, sweep to `SPYx`, capture Solscan links into `docs/qa/tracer.md`.
   - Print `/receipt/print` on 80 mm thermal paper (or narrow strip on plain printer).
   - Initialize public repo (without personal name/email), deploy to Vercel (`dust2stock.vercel.app`) with the 3 server env vars, and run final Gate G5/G6 checks.
