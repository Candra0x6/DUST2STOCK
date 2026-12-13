import type { TargetStockSymbol } from './types';

export const NATIVE_WSOL_MINT = 'So11111111111111111111111111111111111111112';

export const SYSTEM_PROGRAM_ID = '11111111111111111111111111111111';
export const TOKEN_PROGRAM_ID = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
export const TOKEN_2022_PROGRAM_ID = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
export const ASSOCIATED_TOKEN_PROGRAM_ID = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';
export const COMPUTE_BUDGET_PROGRAM_ID = 'ComputeBudget111111111111111111111111111111';
export const JUPITER_SWAP_PROGRAM_ID = 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4';

export const PROGRAM_ALLOWLIST: ReadonlySet<string> = new Set([
  SYSTEM_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
  COMPUTE_BUDGET_PROGRAM_ID,
  JUPITER_SWAP_PROGRAM_ID,
]);

export const CLEANUP_PROGRAM_ALLOWLIST: ReadonlySet<string> = new Set([
  SYSTEM_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
  COMPUTE_BUDGET_PROGRAM_ID,
]);

export const PROGRAM_LABELS: Readonly<Record<string, string>> = {
  [SYSTEM_PROGRAM_ID]: 'System Program',
  [TOKEN_PROGRAM_ID]: 'SPL Token',
  [TOKEN_2022_PROGRAM_ID]: 'Token-2022',
  [ASSOCIATED_TOKEN_PROGRAM_ID]: 'Associated Token',
  [COMPUTE_BUDGET_PROGRAM_ID]: 'Compute Budget',
  [JUPITER_SWAP_PROGRAM_ID]: 'Jupiter v6',
};

export interface PinnedRwaConfig {
  readonly symbol: TargetStockSymbol;
  readonly name: string;
  readonly issuer: 'Backed';
  readonly mint: string;
  readonly decimals: 8;
  readonly tokenProgram: 'token-2022';
  readonly programId: string;
  readonly coingeckoCoinId: string;
  readonly coingeckoRwaId: string;
  readonly defaultScaledUiMultiplier: string;
  readonly isDefault: boolean;
  readonly liquidityNote: string | null;
}

export const PINNED_RWAS: Readonly<Record<TargetStockSymbol, PinnedRwaConfig>> = {
  SPYx: {
    symbol: 'SPYx',
    name: 'SP500 xStock',
    issuer: 'Backed',
    mint: 'XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W',
    decimals: 8,
    tokenProgram: 'token-2022',
    programId: TOKEN_2022_PROGRAM_ID,
    coingeckoCoinId: 'sp500-xstock',
    coingeckoRwaId: 'spdr-s-p-500-etf-trust',
    defaultScaledUiMultiplier: '1.0057321559499792',
    isDefault: true,
    liquidityNote: null,
  },
  GLDx: {
    symbol: 'GLDx',
    name: 'Gold xStock',
    issuer: 'Backed',
    mint: 'Xsv9hRk1z5ystj9MhnA7Lq4vjSsLwzL2nxrwmwtD3re',
    decimals: 8,
    tokenProgram: 'token-2022',
    programId: TOKEN_2022_PROGRAM_ID,
    coingeckoCoinId: 'gold-xstock',
    coingeckoRwaId: 'spdr-gold-shares',
    defaultScaledUiMultiplier: '1',
    isDefault: false,
    liquidityNote: 'Thinner Solana DEX liquidity; check quote price impact.',
  },
  NVDAx: {
    symbol: 'NVDAx',
    name: 'NVIDIA xStock',
    issuer: 'Backed',
    mint: 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh',
    decimals: 8,
    tokenProgram: 'token-2022',
    programId: TOKEN_2022_PROGRAM_ID,
    coingeckoCoinId: 'nvidia-xstock',
    coingeckoRwaId: 'nvidia',
    defaultScaledUiMultiplier: '1.001701196801074',
    isDefault: false,
    liquidityNote: null,
  },
};

export const TARGET_STOCK_MINTS: Readonly<Record<TargetStockSymbol, string>> = {
  SPYx: PINNED_RWAS.SPYx.mint,
  GLDx: PINNED_RWAS.GLDx.mint,
  NVDAx: PINNED_RWAS.NVDAx.mint,
};

export const PINNED_RWA_MINT_SET: ReadonlySet<string> = new Set([
  PINNED_RWAS.SPYx.mint,
  PINNED_RWAS.GLDx.mint,
  PINNED_RWAS.NVDAx.mint,
]);

export const TRANSACTION_VERSION = 0 as const;
export const TX_MAX_BYTES_V0 = 1232;
export const TX_MAX_ACCOUNTS_V0 = 64;
export const TX_MAX_CU = 1_400_000;

export const CLEANUP_MAX_PAIRS_PER_TX = 8;
export const CLOSE_ONLY_MAX_PER_TX = 12;
export const SWAPS_PER_TX = 1;

export const JUPITER_MAX_BYTES_BUDGET = 1100;
export const JUPITER_MAX_ACCOUNTS_BUDGET = 58;

export const CU_PER_BURN_CLOSE_PAIR = 8_000;
export const CU_PER_CLOSE_ONLY = 3_500;
export const CU_PER_SWAP_AND_CLOSE = 350_000;
export const CU_SIMULATION_BUFFER = 1.2;

export const SPYX_ATA_RENT_LAMPORTS = 790_525;
export const LEGACY_TOKEN_ACCOUNT_RENT_LAMPORTS = 2_039_280;
export const FEE_RESERVE_PER_TX_LAMPORTS = 50_000;
export const MIN_RENT_BUY_LAMPORTS = 100_000;

export const SWAP_VALUE_FLOOR_USD = 0.25;
export const POOL_RESERVE_FLOOR_USD = 500;
export const PROTECTED_VALUE_CEILING_USD = 5.0;
export const DEAD_VALUE_CEILING_USD = 0.01;
export const DEFAULT_SLIPPAGE_BPS = 100;
export const GLDX_PRICE_IMPACT_WARN_PCT = 1.5;
export const GLDX_PRICE_IMPACT_BLOCK_PCT = 5.0;

export const TEST_ORACLE = 'mainnet_rpc_simulate' as const;
export const JUPITER_PUBLIC_KEY_NEEDED = false;

export const COINGECKO_ATTRIBUTION = 'Data by Coingecko API' as const;
export const BACKED_LEGAL_NOTICE =
  'Issued by Backed. Tokenized tracker certificate, not a bank deposit. Not available to US persons. Not investment advice.' as const;
