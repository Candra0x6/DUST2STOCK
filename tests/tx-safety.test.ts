import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AccountRole,
  address,
  appendTransactionMessageInstructions,
  compileTransaction,
  createNoopSigner,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  none,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  some,
  type Address,
  type Blockhash,
  type Instruction,
} from '@solana/kit';
import { getTransferSolInstruction } from '@solana-program/system';
import {
  getCloseAccountInstruction as getSplCloseAccountInstruction,
  getCreateAssociatedTokenIdempotentInstruction,
  getTransferCheckedInstruction as getSplTransferCheckedInstruction,
  getTransferInstruction as getSplTransferInstruction,
} from '@solana-program/token';
import {
  extension,
  findAssociatedTokenPda,
  getCloseAccountInstruction as getToken2022CloseAccountInstruction,
  getMintEncoder,
  getTransferCheckedInstruction as getToken2022TransferCheckedInstruction,
} from '@solana-program/token-2022';

vi.mock('server-only', () => ({}));

import {
  JupiterClientError,
  validateJupiterSwapResponse,
  type JupiterSwapBuildResponse,
} from '../src/lib/jupiter/client';
import {
  buildSweepTransactions,
  isValidCleanupProgramSet,
  SweepBuildError,
} from '../src/lib/sweep/build';
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  CLEANUP_PROGRAM_ALLOWLIST,
  COMPUTE_BUDGET_PROGRAM_ID,
  JUPITER_SWAP_PROGRAM_ID,
  LEGACY_TOKEN_ACCOUNT_RENT_LAMPORTS,
  NATIVE_WSOL_MINT,
  PINNED_RWAS,
  PROGRAM_ALLOWLIST,
  SYSTEM_PROGRAM_ID,
  TARGET_STOCK_MINTS,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  TX_MAX_BYTES_V0,
} from '../src/lib/sweep/constants';
import { decodeBuiltTransaction } from '../src/lib/sweep/decode';
import { planSweep } from '../src/lib/sweep/plan';
import type {
  TargetStockSymbol,
  TokenHolding,
  WalletSnapshot,
} from '../src/lib/sweep/types';

const OWNER = address('7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU');
const ATTACKER = address('9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin');
const ATTACKER_ATA = address('5p1Q6yTsP2uR3zA7bE9cF4gJ8kL3nN5qS7tU9vW2xY4z');
const ROGUE_PROGRAM = address('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
const DUMMY_BLOCKHASH = '11111111111111111111111111111111' as Blockhash;

const ACC_DEAD_1 = address('2k9M3vQpL8rN7wX4yB6zC1dF5gH9jK2mP4qR6sT8uV1w');
const ACC_DEAD_2 = address('3m8N4wRqM9sP1xY5zC7aD2eG6hJ1kL3nQ5rS7tU9vW2x');
const ACC_EMPTY = address('4n9P5xSrN1tQ2yZ6aD8bE3fH7jK2mM4pR6sT8uV1wX3y');
const ACC_WSOL = address('6q2R7zUtQ3vS4aB8cF1dG5hK9mM4pP6rT8uV1wX3yZ5a');
const ACC_SWAP_1 = address('7r3S8aVuR4wT5bC9dG2eH6jL1nN5qQ7sU9vW2xY4zA6b');
const ACC_SWAP_2 = address('8s4T9bWvS5xU6cD1eH3fJ7kM2pP6rR8tV1wX3yZ5aB7c');

const MINT_DEAD_1 = address('Dead111111111111111111111111111111111111111');
const MINT_DEAD_2 = address('Dead222222222222222222222222222222222222222');
const MINT_EMPTY = address('Empt111111111111111111111111111111111111111');
const MINT_BONK = address('DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263');
const MINT_WIF = address('EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm');

function makeHolding(overrides: Partial<TokenHolding> = {}): TokenHolding {
  return {
    tokenAccount: ACC_DEAD_1,
    mint: MINT_DEAD_1,
    program: 'spl-token',
    programId: TOKEN_PROGRAM_ID,
    decimals: 6,
    balanceRaw: '1000000',
    balanceUi: '1',
    scaledUiMultiplier: null,
    name: 'Dead Token',
    symbol: 'DEAD',
    logoUri: null,
    rentLamports: LEGACY_TOKEN_ACCOUNT_RENT_LAMPORTS,
    isFrozen: false,
    isNativeWrappedSol: false,
    isNftLike: false,
    hasDelegate: false,
    hasCustomCloseAuthority: false,
    hasPermanentDelegate: false,
    hasWithheldTransferFee: false,
    hasTransferHook: false,
    mintSupplyRaw: '1000000000000',
    coingeckoCoinId: null,
    priceUsd: null,
    valueUsd: null,
    totalReserveInUsd: 0,
    priceSource: 'coingecko_onchain_tokens',
    ...overrides,
  };
}

function makeSnapshot(holdings: TokenHolding[]): WalletSnapshot {
  return {
    walletAddress: OWNER,
    cluster: 'mainnet-beta',
    scannedAt: '2026-12-13T12:20:00.000Z',
    solBalanceLamports: 95_000_000,
    holdings,
    coingeckoTier: 'demo',
    dataSources: {
      holdings: 'solana_rpc',
      prices: 'coingecko_tokens_multi',
      pnl: 'computed_fallback',
      rwa: 'coingecko_token_price',
    },
    pnlSummary: null,
    warnings: [],
    attribution: 'Data by Coingecko API',
  };
}

function encodeToken2022MintBase64(paused: boolean): string {
  const encoded = getMintEncoder().encode({
    mintAuthority: none(),
    supply: 1_000_000_000n,
    decimals: 8,
    isInitialized: true,
    freezeAuthority: none(),
    extensions: some([
      extension('PausableConfig', {
        authority: some(OWNER),
        paused,
      }),
    ]),
  });
  return Buffer.from(encoded).toString('base64');
}

function compileV0(instructions: readonly Instruction[], feePayer: Address = OWNER): string {
  const payerSigner = createNoopSigner(feePayer);
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(payerSigner, m),
    (m) =>
      setTransactionMessageLifetimeUsingBlockhash(
        { blockhash: DUMMY_BLOCKHASH, lastValidBlockHeight: 1000n },
        m,
      ),
    (m) => appendTransactionMessageInstructions(instructions, m),
  );
  return getBase64EncodedWireTransaction(compileTransaction(message));
}

function makeJupiterBuildResponse(
  wsolAta: Address,
  overrides: Partial<JupiterSwapBuildResponse> = {},
): JupiterSwapBuildResponse {
  return {
    inputMint: MINT_BONK,
    outputMint: PINNED_RWAS.SPYx.mint,
    inAmount: '75258931',
    outAmount: '250000',
    otherAmountThreshold: '247500',
    swapMode: 'ExactIn',
    slippageBps: 100,
    priceImpactPct: '0.0012',
    computeBudgetInstructions: [
      {
        programId: COMPUTE_BUDGET_PROGRAM_ID,
        accounts: [],
        data: 'AwQXAAAAAA==',
      },
    ],
    setupInstructions: [
      {
        programId: ASSOCIATED_TOKEN_PROGRAM_ID,
        accounts: [
          { pubkey: OWNER, isSigner: true, isWritable: true },
          { pubkey: wsolAta, isSigner: false, isWritable: true },
          { pubkey: OWNER, isSigner: false, isWritable: false },
          { pubkey: NATIVE_WSOL_MINT, isSigner: false, isWritable: false },
          { pubkey: SYSTEM_PROGRAM_ID, isSigner: false, isWritable: false },
          { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
        ],
        data: 'AQ==',
      },
    ],
    swapInstruction: {
      programId: JUPITER_SWAP_PROGRAM_ID,
      accounts: [{ pubkey: OWNER, isSigner: true, isWritable: true }],
      data: 'AAAAAA==',
    },
    cleanupInstruction: {
      programId: TOKEN_PROGRAM_ID,
      accounts: [
        { pubkey: wsolAta, isSigner: false, isWritable: true },
        { pubkey: OWNER, isSigner: false, isWritable: true },
        { pubkey: OWNER, isSigner: true, isWritable: false },
      ],
      data: 'CQ==',
    },
    otherInstructions: [],
    tipInstruction: null,
    addressesByLookupTableAddress: {},
    transactionVersion: 0,
    ...overrides,
  };
}

function makeMockFetch(options: {
  pausedMint?: boolean;
  wsolAta: Address;
  jupiterByInputMint?: Record<string, JupiterSwapBuildResponse>;
}) {
  const mintBase64 = encodeToken2022MintBase64(Boolean(options.pausedMint));

  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

    if (url.startsWith('https://api.jup.ag/swap/v2/build')) {
      const parsed = new URL(url);
      const inputMint = parsed.searchParams.get('inputMint') ?? MINT_BONK;
      const outputMint = parsed.searchParams.get('outputMint') ?? PINNED_RWAS.SPYx.mint;
      const amount = parsed.searchParams.get('amount') ?? '1000000';
      const payload =
        options.jupiterByInputMint?.[inputMint] ??
        makeJupiterBuildResponse(options.wsolAta, {
          inputMint,
          outputMint,
          inAmount: amount,
        });
      return new Response(JSON.stringify(payload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const body = JSON.parse(String(init?.body ?? '{}')) as {
      id: number;
      method: string;
      params?: unknown[];
    };

    if (body.method === 'getAccountInfo') {
      const requested = String(body.params?.[0] ?? '');
      const isPinnedMint =
        requested === PINNED_RWAS.SPYx.mint ||
        requested === PINNED_RWAS.GLDx.mint ||
        requested === PINNED_RWAS.NVDAx.mint;
      const value = isPinnedMint
        ? {
            data: [mintBase64, 'base64'],
            executable: false,
            lamports: 2_500_000,
            owner: TOKEN_2022_PROGRAM_ID,
            rentEpoch: 0,
            space: Buffer.from(mintBase64, 'base64').length,
          }
        : null;
      return new Response(
        JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { context: { slot: 100 }, value } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (body.method === 'getLatestBlockhash') {
      return new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id: body.id,
          result: {
            context: { slot: 100 },
            value: { blockhash: DUMMY_BLOCKHASH, lastValidBlockHeight: 999_999 },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (body.method === 'simulateTransaction') {
      return new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id: body.id,
          result: {
            context: { slot: 100 },
            value: { err: null, logs: [], unitsConsumed: 32_000 },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    return new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: null }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('T12 — Pinned RWA Mints Contract Enforcement', () => {
  const EXPECTED_MINTS: Readonly<Record<TargetStockSymbol, string>> = {
    SPYx: 'XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W',
    GLDx: 'Xsv9hRk1z5ystj9MhnA7Lq4vjSsLwzL2nxrwmwtD3re',
    NVDAx: 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh',
  };

  it('maps SPYx, GLDx, and NVDAx strictly to contracts.md pinned addresses with SPYx as sole default', () => {
    expect(TARGET_STOCK_MINTS).toEqual(EXPECTED_MINTS);
    expect(PINNED_RWAS.SPYx.isDefault).toBe(true);
    expect(PINNED_RWAS.GLDx.isDefault).toBe(false);
    expect(PINNED_RWAS.NVDAx.isDefault).toBe(false);

    for (const symbol of ['SPYx', 'GLDx', 'NVDAx'] as const) {
      const config = PINNED_RWAS[symbol];
      expect(config.mint).toBe(EXPECTED_MINTS[symbol]);
      expect(config.decimals).toBe(8);
      expect(config.tokenProgram).toBe('token-2022');
      expect(config.programId).toBe(TOKEN_2022_PROGRAM_ID);

      const plan = planSweep(makeSnapshot([makeHolding()]), { targetStock: symbol });
      expect(plan.targetStock).toBe(symbol);
      expect(plan.targetMint).toBe(EXPECTED_MINTS[symbol]);
    }
  });
});

describe('T12 — Never-Burn Bucket & Forced Selection Guards', () => {
  it('classifies all protected token shapes into unknown_protected and refuses to burn even if forced in selectedTokenAccounts', () => {
    const protectedHoldings: TokenHolding[] = [
      makeHolding({
        tokenAccount: 'Pr11111111111111111111111111111111111111111',
        program: 'token-2022',
        programId: TOKEN_2022_PROGRAM_ID,
        hasPermanentDelegate: true,
      }),
      makeHolding({
        tokenAccount: 'Pr22222222222222222222222222222222222222222',
        isFrozen: true,
      }),
      makeHolding({
        tokenAccount: 'Pr33333333333333333333333333333333333333333',
        program: 'token-2022',
        programId: TOKEN_2022_PROGRAM_ID,
        hasWithheldTransferFee: true,
      }),
      makeHolding({
        tokenAccount: 'Pr44444444444444444444444444444444444444444',
        decimals: 0,
        balanceRaw: '1',
        balanceUi: '1',
        mintSupplyRaw: '1',
        isNftLike: true,
      }),
      makeHolding({
        tokenAccount: 'Pr55555555555555555555555555555555555555555',
        mint: NATIVE_WSOL_MINT,
        decimals: 9,
        balanceRaw: '15000000',
        balanceUi: '0.015',
        isNativeWrappedSol: true,
      }),
      makeHolding({
        tokenAccount: 'Pr66666666666666666666666666666666666666666',
        priceSource: 'none',
        totalReserveInUsd: null,
      }),
      makeHolding({
        tokenAccount: 'Pr77777777777777777777777777777777777777777',
        priceSource: 'none',
        totalReserveInUsd: 0,
      }),
      makeHolding({
        tokenAccount: 'Pr88888888888888888888888888888888888888888',
        priceUsd: 6.5,
        valueUsd: 6.5,
        totalReserveInUsd: 1_000_000,
      }),
      makeHolding({
        tokenAccount: 'Pr99999999999999999999999999999999999999999',
        mint: PINNED_RWAS.SPYx.mint,
        program: 'token-2022',
        programId: TOKEN_2022_PROGRAM_ID,
        decimals: 8,
      }),
      makeHolding({
        tokenAccount: 'PrAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
        mint: PINNED_RWAS.GLDx.mint,
        program: 'token-2022',
        programId: TOKEN_2022_PROGRAM_ID,
        decimals: 8,
      }),
      makeHolding({
        tokenAccount: 'PrBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
        mint: PINNED_RWAS.NVDAx.mint,
        program: 'token-2022',
        programId: TOKEN_2022_PROGRAM_ID,
        decimals: 8,
      }),
    ];

    const defaultPlan = planSweep(makeSnapshot(protectedHoldings));
    expect(defaultPlan.buckets.unknownProtected).toHaveLength(protectedHoldings.length);
    expect(defaultPlan.buckets.deadConfirmed).toHaveLength(0);
    expect(defaultPlan.buckets.swappable).toHaveLength(0);
    expect(defaultPlan.batches).toHaveLength(0);
    for (const item of defaultPlan.items) {
      expect(item.bucket).toBe('unknown_protected');
      expect(item.preselected).toBe(false);
      expect(item.burnable).toBe(false);
    }

    const forcedPlan = planSweep(makeSnapshot(protectedHoldings), {
      selectedTokenAccounts: protectedHoldings.map((h) => h.tokenAccount),
    });

    const burnBatches = forcedPlan.batches.filter((b) => b.kind === 'cleanup_burn_close');
    const unwrapBatches = forcedPlan.batches.filter((b) => b.kind === 'unwrap_wsol');

    expect(burnBatches).toHaveLength(0);
    expect(forcedPlan.summary.selectedBurnCount).toBe(0);
    expect(unwrapBatches).toHaveLength(1);
    expect(unwrapBatches[0].mints).toEqual([NATIVE_WSOL_MINT]);
  });
});

describe('T12 — Every Built Transaction Allowlist & Close Destination Proof', () => {
  it('verifies cleanup burn+close, close-only, unwrap wSOL, swap+close, and rent_buy strictly obey allowlist and owner closeDestination', async () => {
    const [wsolAta] = await findAssociatedTokenPda({
      owner: OWNER,
      tokenProgram: address(TOKEN_PROGRAM_ID),
      mint: address(NATIVE_WSOL_MINT),
    });
    const [spyxAta] = await findAssociatedTokenPda({
      owner: OWNER,
      tokenProgram: address(TOKEN_2022_PROGRAM_ID),
      mint: address(PINNED_RWAS.SPYx.mint),
    });

    vi.stubGlobal('fetch', makeMockFetch({ wsolAta }));

    const holdings: TokenHolding[] = [
      makeHolding({
        tokenAccount: ACC_DEAD_1,
        mint: MINT_DEAD_1,
        program: 'spl-token',
        programId: TOKEN_PROGRAM_ID,
      }),
      makeHolding({
        tokenAccount: ACC_DEAD_2,
        mint: MINT_DEAD_2,
        program: 'token-2022',
        programId: TOKEN_2022_PROGRAM_ID,
      }),
      makeHolding({
        tokenAccount: ACC_EMPTY,
        mint: MINT_EMPTY,
        balanceRaw: '0',
        balanceUi: '0',
        priceSource: 'none',
        totalReserveInUsd: null,
      }),
      makeHolding({
        tokenAccount: ACC_WSOL,
        mint: NATIVE_WSOL_MINT,
        decimals: 9,
        balanceRaw: '15000000',
        balanceUi: '0.015',
        isNativeWrappedSol: true,
        priceUsd: 185,
        valueUsd: 2.775,
        totalReserveInUsd: 50_000_000,
      }),
      makeHolding({
        tokenAccount: ACC_SWAP_1,
        mint: MINT_BONK,
        decimals: 5,
        balanceRaw: '75258931',
        balanceUi: '752.58931',
        coingeckoCoinId: 'bonk',
        priceUsd: 0.00002,
        valueUsd: 1.5,
        totalReserveInUsd: 1_200_000,
      }),
    ];

    const plan = planSweep(makeSnapshot(holdings), {
      targetStock: 'SPYx',
      selectedTokenAccounts: holdings.map((h) => h.tokenAccount),
      reclaimRentIntoTarget: true,
    });

    const bundle = await buildSweepTransactions(plan);
    const kinds = bundle.transactions.map((tx) => tx.kind);

    expect(kinds).toContain('cleanup_burn_close');
    expect(kinds).toContain('cleanup_close_only');
    expect(kinds).toContain('unwrap_wsol');
    expect(kinds).toContain('swap_and_close');
    expect(kinds).toContain('rent_buy');

    for (const tx of bundle.transactions) {
      expect(tx.transactionVersion).toBe(0);
      expect(tx.byteLength).toBeLessThanOrEqual(TX_MAX_BYTES_V0);
      expect(tx.simulated).toBe(true);
      expect(tx.simulationError).toBeNull();
      expect(tx.decodedSummary.allowed).toBe(true);
      expect(tx.decodedSummary.violations).toEqual([]);

      const expectedAllowlist =
        tx.kind === 'swap_and_close' || tx.kind === 'rent_buy'
          ? PROGRAM_ALLOWLIST
          : CLEANUP_PROGRAM_ALLOWLIST;

      const independentDecode = decodeBuiltTransaction(tx.serializedBase64, OWNER, {
        allowedPrograms: expectedAllowlist,
        knownOwnedAccounts: [wsolAta, spyxAta],
      });

      expect(independentDecode.allowed).toBe(true);
      expect(independentDecode.violations).toEqual([]);
      expect(isValidCleanupProgramSet(tx.kind, independentDecode.programIds)).toBe(true);

      for (const programId of independentDecode.programIds) {
        expect(expectedAllowlist.has(programId)).toBe(true);
      }

      for (const closeDest of independentDecode.closeDestinations) {
        expect(closeDest).toBe(OWNER);
      }
    }
  });
});

describe('T12 — Adversarial Third-Party Transfer & Decoder Rejections', () => {
  it('rejects third-party SOL transfer, SPL transfer, SPL transferChecked, Token-2022 transferChecked, and Token-2022 transferCheckedWithFee', () => {
    const ownerSigner = createNoopSigner(OWNER);

    const thirdPartySol = compileV0([
      getTransferSolInstruction({
        source: ownerSigner,
        destination: ATTACKER,
        amount: 1_000_000n,
      }),
    ]);

    const thirdPartySplTransfer = compileV0([
      getSplTransferInstruction({
        source: ACC_DEAD_1,
        destination: ATTACKER_ATA,
        authority: ownerSigner,
        amount: 500n,
      }),
    ]);

    const thirdPartySplTransferChecked = compileV0([
      getSplTransferCheckedInstruction({
        source: ACC_DEAD_1,
        mint: MINT_DEAD_1,
        destination: ATTACKER_ATA,
        authority: ownerSigner,
        amount: 500n,
        decimals: 6,
      }),
    ]);

    const thirdPartyT22TransferChecked = compileV0([
      getToken2022TransferCheckedInstruction({
        source: ACC_DEAD_2,
        mint: MINT_DEAD_2,
        destination: ATTACKER_ATA,
        authority: ownerSigner,
        amount: 500n,
        decimals: 6,
      }),
    ]);

    const thirdPartyT22TransferFeeIx: Instruction = {
      programAddress: address(TOKEN_2022_PROGRAM_ID),
      accounts: [
        { address: ACC_DEAD_2, role: AccountRole.WRITABLE },
        { address: MINT_DEAD_2, role: AccountRole.READONLY },
        { address: ATTACKER_ATA, role: AccountRole.WRITABLE },
        { address: OWNER, role: AccountRole.READONLY_SIGNER },
      ],
      data: new Uint8Array([26, 1, 100, 0, 0, 0, 0, 0, 0, 0, 6, 0, 0, 0, 0, 0, 0, 0, 0]),
    };

    const thirdPartyCloseSpl = compileV0([
      getSplCloseAccountInstruction({
        account: ACC_DEAD_1,
        destination: ATTACKER,
        owner: ownerSigner,
      }),
    ]);

    const thirdPartyCloseT22 = compileV0([
      getToken2022CloseAccountInstruction({
        account: ACC_DEAD_2,
        destination: ATTACKER,
        owner: ownerSigner,
      }),
    ]);

    const attackerAtaFunding = compileV0([
      getCreateAssociatedTokenIdempotentInstruction({
        payer: ownerSigner,
        ata: ATTACKER_ATA,
        owner: ATTACKER,
        mint: address(NATIVE_WSOL_MINT),
      }),
      getTransferSolInstruction({
        source: ownerSigner,
        destination: ATTACKER_ATA,
        amount: 1_000_000n,
      }),
    ]);

    const cases = [
      thirdPartySol,
      thirdPartySplTransfer,
      thirdPartySplTransferChecked,
      thirdPartyT22TransferChecked,
      compileV0([thirdPartyT22TransferFeeIx]),
      thirdPartyCloseSpl,
      thirdPartyCloseT22,
      attackerAtaFunding,
    ];

    for (const wireTx of cases) {
      const decoded = decodeBuiltTransaction(wireTx, OWNER, {
        allowedPrograms: PROGRAM_ALLOWLIST,
      });
      expect(decoded.allowed).toBe(false);
      expect(decoded.violations.length).toBeGreaterThan(0);
    }
  });
});

describe('T12 — Adversarial Jupiter Response & Paused Mint Rejections', () => {
  it('rejects Jupiter /swap/v2/build responses with unexpected program ID or tipInstruction as ALLOWLIST_VIOLATION', async () => {
    const [wsolAta] = await findAssociatedTokenPda({
      owner: OWNER,
      tokenProgram: address(TOKEN_PROGRAM_ID),
      mint: address(NATIVE_WSOL_MINT),
    });

    const swappableHolding = makeHolding({
      tokenAccount: ACC_SWAP_1,
      mint: MINT_BONK,
      decimals: 5,
      balanceRaw: '75258931',
      balanceUi: '752.58931',
      coingeckoCoinId: 'bonk',
      priceUsd: 0.00002,
      valueUsd: 1.5,
      totalReserveInUsd: 1_200_000,
    });
    const plan = planSweep(makeSnapshot([swappableHolding]), {
      targetStock: 'SPYx',
      reclaimRentIntoTarget: false,
    });

    const rogueSwapResp = makeJupiterBuildResponse(wsolAta, {
      swapInstruction: {
        programId: ROGUE_PROGRAM,
        accounts: [{ pubkey: OWNER, isSigner: true, isWritable: true }],
        data: 'AAAAAA==',
      },
    });
    expect(() => validateJupiterSwapResponse(rogueSwapResp)).toThrowError(JupiterClientError);

    vi.stubGlobal(
      'fetch',
      makeMockFetch({
        wsolAta,
        jupiterByInputMint: { [MINT_BONK]: rogueSwapResp },
      }),
    );

    await expect(buildSweepTransactions(plan)).rejects.toThrowError(SweepBuildError);
    await expect(buildSweepTransactions(plan)).rejects.toMatchObject({
      code: 'ALLOWLIST_VIOLATION',
      status: 422,
    });

    const tipResp = makeJupiterBuildResponse(wsolAta, {
      tipInstruction: {
        programId: SYSTEM_PROGRAM_ID,
        accounts: [
          { pubkey: OWNER, isSigner: true, isWritable: true },
          { pubkey: ATTACKER, isSigner: false, isWritable: true },
        ],
        data: 'AgAAAOgDAAAAAAAA',
      },
    });

    vi.stubGlobal(
      'fetch',
      makeMockFetch({
        wsolAta,
        jupiterByInputMint: { [MINT_BONK]: tipResp },
      }),
    );

    await expect(buildSweepTransactions(plan)).rejects.toMatchObject({
      code: 'ALLOWLIST_VIOLATION',
      status: 422,
    });
  });

  it('rejects paused target mints (pausableConfig.paused === true) with MINT_PAUSED for SPYx, GLDx, and NVDAx', async () => {
    const [wsolAta] = await findAssociatedTokenPda({
      owner: OWNER,
      tokenProgram: address(TOKEN_PROGRAM_ID),
      mint: address(NATIVE_WSOL_MINT),
    });

    vi.stubGlobal('fetch', makeMockFetch({ wsolAta, pausedMint: true }));

    for (const targetStock of ['SPYx', 'GLDx', 'NVDAx'] as const) {
      const plan = planSweep(makeSnapshot([makeHolding()]), {
        targetStock,
        reclaimRentIntoTarget: false,
      });

      await expect(buildSweepTransactions(plan)).rejects.toThrowError(SweepBuildError);
      await expect(buildSweepTransactions(plan)).rejects.toMatchObject({
        code: 'MINT_PAUSED',
        status: 400,
      });
    }
  });

  it('warns on GLDx price impact > 1.5% and blocks/demotes swaps > 5.0% without failing healthy items', async () => {
    const [wsolAta] = await findAssociatedTokenPda({
      owner: OWNER,
      tokenProgram: address(TOKEN_PROGRAM_ID),
      mint: address(NATIVE_WSOL_MINT),
    });

    const swapWarn = makeHolding({
      tokenAccount: ACC_SWAP_1,
      mint: MINT_BONK,
      symbol: 'BONK',
      decimals: 5,
      balanceRaw: '75258931',
      balanceUi: '752.58931',
      coingeckoCoinId: 'bonk',
      priceUsd: 0.00002,
      valueUsd: 1.5,
      totalReserveInUsd: 1_200_000,
    });
    const swapBlock = makeHolding({
      tokenAccount: ACC_SWAP_2,
      mint: MINT_WIF,
      symbol: 'WIF',
      decimals: 6,
      balanceRaw: '1156250',
      balanceUi: '1.15625',
      coingeckoCoinId: 'dogwifcoin',
      priceUsd: 1.6,
      valueUsd: 1.85,
      totalReserveInUsd: 890_000,
    });

    vi.stubGlobal(
      'fetch',
      makeMockFetch({
        wsolAta,
        jupiterByInputMint: {
          [MINT_BONK]: makeJupiterBuildResponse(wsolAta, {
            inputMint: MINT_BONK,
            outputMint: PINNED_RWAS.GLDx.mint,
            inAmount: '75258931',
            priceImpactPct: '0.024',
          }),
          [MINT_WIF]: makeJupiterBuildResponse(wsolAta, {
            inputMint: MINT_WIF,
            outputMint: PINNED_RWAS.GLDx.mint,
            inAmount: '1156250',
            priceImpactPct: '0.062',
          }),
        },
      }),
    );

    const plan = planSweep(makeSnapshot([swapWarn, swapBlock]), {
      targetStock: 'GLDx',
      reclaimRentIntoTarget: false,
    });

    const bundle = await buildSweepTransactions(plan);
    expect(bundle.targetStock).toBe('GLDx');
    expect(bundle.targetMint).toBe(PINNED_RWAS.GLDx.mint);
    expect(bundle.highPriceImpactWarning).toContain('2.40%');
    expect(bundle.highPriceImpactWarning).toContain('GLDx');
    expect(bundle.transactions).toHaveLength(1);
    expect(bundle.transactions[0].tokenAccounts).toEqual([ACC_SWAP_1]);
    expect(bundle.demoted).toHaveLength(1);
    expect(bundle.demoted[0].tokenAccount).toBe(ACC_SWAP_2);
    expect(bundle.demoted[0].reason).toContain('6.20%');
    expect(bundle.demoted[0].reason).toContain('5%');
  });
});
