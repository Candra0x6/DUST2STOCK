# Gate G1 — Mainnet Tracer Bullet Evidence

Date: `2026-12-14`
Wallet (throwaway): `7RtBcet2t9mpTi8GNzEPNJrmtCM2PdAotPs45u32rWza`
Target RWA: `SPYx` (`XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W`, Token-2022)

## Pre-Sweep State
- SOL balance: `0.011462171 SOL` (`11,462,171` lamports, after seeding 1 SPL dead token `Bagholder Soup` / `BSOUP` in tx `4i3Vmb7Akm1tDHBLeB4eXwQquA4ZSQHzjJD2hjaXr4DNRtGvmhD5VTRBBD9Gjd4Jq6tVHRiETqU7SU5coK88tfG4`)
- Holdings: `8` accounts (`BSOUP` dead, `USDC` empty, `USDT` ~$2.00 swappable, `WEIGHTS` ~$0.29 swappable, `BELIEVE`/`RIV`/`ZBCN` protected `<$0.25`, `SPYx` `0.00048255`)
- Note: `WEIGHTS` was safely demoted by `/api/build` (`Price impact (6.78%) exceeds 5% limit for SPYx`) without failing the rest of the sweep.

## Confirmed Mainnet Transactions

| Step | Kind | Signature | Slot | Solscan Link |
|---|---|---|---|---|
| 1 | `cleanup_burn_close` (`BSOUP`) | `5knSLk3rUTViZtRS3AvG6Q6vBwF2UFGHm9MtU5RsQDvh3LivkYoxucPMJnYoJP9r1HDhaycPpve4qqAprCiSP6wv` | `481288068` | https://solscan.io/tx/5knSLk3rUTViZtRS3AvG6Q6vBwF2UFGHm9MtU5RsQDvh3LivkYoxucPMJnYoJP9r1HDhaycPpve4qqAprCiSP6wv |
| 2 | `cleanup_close_only` (`USDC` empty) | `5kbUChPhxKGwxiUqtQSYZ3iyhL32UrrjCmsCxRTesE7zGRJQ6QqeiAKj3ZJwin4Ap71YmEKZDfvBvs2NTe7DPX3j` | `481288075` | https://solscan.io/tx/5kbUChPhxKGwxiUqtQSYZ3iyhL32UrrjCmsCxRTesE7zGRJQ6QqeiAKj3ZJwin4Ap71YmEKZDfvBvs2NTe7DPX3j |
| 3 | `swap_and_close` (`USDT` → `SPYx`) | `4jFQwkqjgRnQ5HpAoFbN2tuBZZDqZRfoMCUzTWnRY6F7otRhUQr1gHq5incviyxNd5febZbVTYNpihTkjj2GJfE9` | `481288082` | https://solscan.io/tx/4jFQwkqjgRnQ5HpAoFbN2tuBZZDqZRfoMCUzTWnRY6F7otRhUQr1gHq5incviyxNd5febZbVTYNpihTkjj2GJfE9 |
| 4 | `rent_buy` (`SOL rent` → `SPYx`) | `2EdtapZQFR6x3BQrxjNXh92eZKaPXEnueUDF3ATfs2eo9eTmgpfV637C87454A7d5ouzeb5JDcyUNVL9xQAFijcC` | `481288090` | https://solscan.io/tx/2EdtapZQFR6x3BQrxjNXh92eZKaPXEnueUDF3ATfs2eo9eTmgpfV637C87454A7d5ouzeb5JDcyUNVL9xQAFijcC |

## Post-Sweep Verification
- `SPYx` scaled UI balance increased: `0.00048255` → **`0.0034674`** (`+0.00298485 SPYx`, raw `344168`).
- `BSOUP` dead token account burned & closed.
- `USDT` swappable dust account swapped & closed.
- Gate G1 acceptance criteria: **PASSED**.
