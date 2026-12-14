import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AccountRole,
  address,
  appendTransactionMessageInstructions,
  compileTransaction,
  compressTransactionMessageUsingAddressLookupTables,
  createNoopSigner,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  type Address,
  type AddressesByLookupTableAddress,
  type Blockhash,
  type Instruction,
} from '@solana/kit';
import {
  getSetComputeUnitLimitInstruction,
  getSetComputeUnitPriceInstruction,
} from '@solana-program/compute-budget';
import { getTransferSolInstruction } from '@solana-program/system';
import {
  getBurnCheckedInstruction as getSplBurnCheckedInstruction,
  getCloseAccountInstruction as getSplCloseAccountInstruction,
  getCreateAssociatedTokenIdempotentInstruction,
  getSyncNativeInstruction,
  getTransferCheckedInstruction as getSplTransferCheckedInstruction,
  getTransferInstruction as getSplTransferInstruction,
} from '@solana-program/token';
import {
  getBurnCheckedInstruction as getToken2022BurnCheckedInstruction,
  getCloseAccountInstruction as getToken2022CloseAccountInstruction,
} from '@solana-program/token-2022';

vi.mock('server-only', () => ({}));

import {
  assertJupiterAllowlist,
  buildJupiterSwap,
  JupiterClientError,
  parsePriceImpactPct,
  validateJupiterSwapResponse,
  type JupiterSwapBuildResponse,
} from '../jupiter/client';
import { buildSweepTransactions, SweepBuildError } from './build';
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  CLEANUP_PROGRAM_ALLOWLIST,
  COMPUTE_BUDGET_PROGRAM_ID,
  GLDX_PRICE_IMPACT_BLOCK_PCT,
  GLDX_PRICE_IMPACT_WARN_PCT,
  JUPITER_SWAP_PROGRAM_ID,
  LEGACY_TOKEN_ACCOUNT_RENT_LAMPORTS,
  NATIVE_WSOL_MINT,
  PINNED_RWAS,
  PROGRAM_ALLOWLIST,
  SYSTEM_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
} from './constants';
import { decodeBuiltTransaction } from './decode';
import { planSweep } from './plan';
import type { TokenHolding, WalletSnapshot } from './types';

const OWNER = address('7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU');
const ATTACKER = address('9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin');
const TOKEN_ACCOUNT_1 = address('2k9M3vQpL8rN7wX4yB6zC1dF5gH9jK2mP4qR6sT8uV1w');
const TOKEN_ACCOUNT_2 = address('3m8N4wRqM9sP1xY5zC7aD2eG6hJ1kL3nQ5rS7tU9vW2x');
const MINT_1 = address('DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263');
const MINT_2 = address('EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm');
const OWNER_WSOL_ATA = address('4n9P5xSrN1tQ2yZ6aD8bE3fH7jK2mM4pR6sT8uV1wX3y');
const ATTACKER_ATA = address('5p1Q6yTsP2uR3zA7bE9cF4gJ8kL3nN5qS7tU9vW2xY4z');
const ROGUE_PROGRAM = address('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
const LUT_ADDRESS = address('6q2R7zUtQ3vS4aB8cF1dG5hK9mM4pP6rT8uV1wX3yZ5a');
const DUMMY_BLOCKHASH = '11111111111111111111111111111111' as Blockhash;

function compileV0Base64(
  instructions: readonly Instruction[],
  feePayer: Address = OWNER,
  lookupTableMap?: AddressesByLookupTableAddress,
): string {
  const payerSigner = createNoopSigner(feePayer);
  const baseMessage = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(payerSigner, m),
    (m) =>
      setTransactionMessageLifetimeUsingBlockhash(
        { blockhash: DUMMY_BLOCKHASH, lastValidBlockHeight: 1000n },
        m,
      ),
    (m) => appendTransactionMessageInstructions(instructions, m),
  );
  const message =
    lookupTableMap && Object.keys(lookupTableMap).length > 0
      ? compressTransactionMessageUsingAddressLookupTables(baseMessage, lookupTableMap)
      : baseMessage;
  return getBase64EncodedWireTransaction(compileTransaction(message));
}

function compileLegacyBase64(instructions: readonly Instruction[], feePayer: Address = OWNER): string {
  const payerSigner = createNoopSigner(feePayer);
  const message = pipe(
    createTransactionMessage({ version: 'legacy' }),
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

function makeValidJupiterResponse(
  overrides: Partial<JupiterSwapBuildResponse> = {},
): JupiterSwapBuildResponse {
  return {
    inputMint: MINT_1,
    outputMint: PINNED_RWAS.SPYx.mint,
    inAmount: '1000000',
    outAmount: '250000',
    otherAmountThreshold: '247500',
    swapMode: 'ExactIn',
    slippageBps: 100,
    priceImpactPct: '0.00076',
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
          { pubkey: OWNER_WSOL_ATA, isSigner: false, isWritable: true },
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
        { pubkey: OWNER_WSOL_ATA, isSigner: false, isWritable: true },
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

describe('decodeBuiltTransaction — allowlist & safety invariants', () => {
  it('accepts mixed SPL Token and Token-2022 burnChecked + closeAccount to owner', () => {
    const ownerSigner = createNoopSigner(OWNER);
    const txBase64 = compileV0Base64([
      getSetComputeUnitLimitInstruction({ units: 40_000 }),
      getSetComputeUnitPriceInstruction({ microLamports: 10_000n }),
      getSplBurnCheckedInstruction({
        account: TOKEN_ACCOUNT_1,
        mint: MINT_1,
        authority: ownerSigner,
        amount: 500_000n,
        decimals: 6,
      }),
      getSplCloseAccountInstruction({
        account: TOKEN_ACCOUNT_1,
        destination: OWNER,
        owner: ownerSigner,
      }),
      getToken2022BurnCheckedInstruction({
        account: TOKEN_ACCOUNT_2,
        mint: MINT_2,
        authority: ownerSigner,
        amount: 100n,
        decimals: 6,
      }),
      getToken2022CloseAccountInstruction({
        account: TOKEN_ACCOUNT_2,
        destination: OWNER,
        owner: ownerSigner,
      }),
    ]);

    const decoded = decodeBuiltTransaction(txBase64, OWNER, {
      allowedPrograms: CLEANUP_PROGRAM_ALLOWLIST,
    });

    expect(decoded.allowed).toBe(true);
    expect(decoded.violations).toEqual([]);
    expect(decoded.closeDestinations).toEqual([OWNER, OWNER]);
    expect(decoded.programIds).toContain(COMPUTE_BUDGET_PROGRAM_ID);
    expect(decoded.programIds).toContain(TOKEN_PROGRAM_ID);
    expect(decoded.programIds).toContain(TOKEN_2022_PROGRAM_ID);
    expect(decoded.humanSummary).toContain('burn 2 token balances');
    expect(decoded.humanSummary).toContain('close 2 accounts to owner');
  });

  it('accepts self-owned create_ata + self SOL transfer + syncNative + Jupiter swap', () => {
    const ownerSigner = createNoopSigner(OWNER);
    const jupiterIx: Instruction = {
      programAddress: address(JUPITER_SWAP_PROGRAM_ID),
      accounts: [{ address: OWNER, role: AccountRole.WRITABLE_SIGNER }],
      data: new Uint8Array([1, 2, 3, 4]),
    };

    const txBase64 = compileV0Base64([
      getSetComputeUnitLimitInstruction({ units: 350_000 }),
      getCreateAssociatedTokenIdempotentInstruction({
        payer: ownerSigner,
        ata: OWNER_WSOL_ATA,
        owner: OWNER,
        mint: address(NATIVE_WSOL_MINT),
      }),
      getTransferSolInstruction({
        source: ownerSigner,
        destination: OWNER_WSOL_ATA,
        amount: 1_000_000n,
      }),
      getSyncNativeInstruction({ account: OWNER_WSOL_ATA }),
      jupiterIx,
      getSplCloseAccountInstruction({
        account: OWNER_WSOL_ATA,
        destination: OWNER,
        owner: ownerSigner,
      }),
    ]);

    const decoded = decodeBuiltTransaction(txBase64, OWNER, {
      allowedPrograms: PROGRAM_ALLOWLIST,
    });

    expect(decoded.allowed).toBe(true);
    expect(decoded.violations).toEqual([]);
    expect(decoded.closeDestinations).toEqual([OWNER]);
    expect(decoded.humanSummary).toContain('1 Jupiter swap');
    expect(decoded.humanSummary).toContain('1 self-ATA SOL wrap');
    expect(decoded.humanSummary).toContain('ensure 1 owner ATA');
  });

  it('rejects Jupiter program inside cleanup transactions', () => {
    const jupiterIx: Instruction = {
      programAddress: address(JUPITER_SWAP_PROGRAM_ID),
      accounts: [{ address: OWNER, role: AccountRole.WRITABLE_SIGNER }],
      data: new Uint8Array([1, 2, 3]),
    };
    const txBase64 = compileV0Base64([jupiterIx]);

    const decoded = decodeBuiltTransaction(txBase64, OWNER, {
      allowedPrograms: CLEANUP_PROGRAM_ALLOWLIST,
    });

    expect(decoded.allowed).toBe(false);
    expect(decoded.violations.some((v) => v.includes('Disallowed program invoked'))).toBe(true);
  });

  it('rejects any unexpected program ID not in allowlist', () => {
    const rogueIx: Instruction = {
      programAddress: ROGUE_PROGRAM,
      accounts: [{ address: OWNER, role: AccountRole.READONLY_SIGNER }],
      data: new Uint8Array([104, 105]),
    };
    const txBase64 = compileV0Base64([rogueIx]);

    const decoded = decodeBuiltTransaction(txBase64, OWNER, {
      allowedPrograms: PROGRAM_ALLOWLIST,
    });

    expect(decoded.allowed).toBe(false);
    expect(decoded.violations.some((v) => v.includes(ROGUE_PROGRAM))).toBe(true);
  });

  it('rejects closeAccount whose destination is a third-party attacker', () => {
    const ownerSigner = createNoopSigner(OWNER);
    const txBase64 = compileV0Base64([
      getSplCloseAccountInstruction({
        account: TOKEN_ACCOUNT_1,
        destination: ATTACKER,
        owner: ownerSigner,
      }),
    ]);

    const decoded = decodeBuiltTransaction(txBase64, OWNER, {
      allowedPrograms: CLEANUP_PROGRAM_ALLOWLIST,
    });

    expect(decoded.allowed).toBe(false);
    expect(decoded.closeDestinations).toEqual([ATTACKER]);
    expect(decoded.violations.some((v) => v.includes('closeAccount destination'))).toBe(true);
  });

  it('rejects Token-2022 closeAccount whose destination is a third-party attacker', () => {
    const ownerSigner = createNoopSigner(OWNER);
    const txBase64 = compileV0Base64([
      getToken2022CloseAccountInstruction({
        account: TOKEN_ACCOUNT_2,
        destination: ATTACKER,
        owner: ownerSigner,
      }),
    ]);

    const decoded = decodeBuiltTransaction(txBase64, OWNER, {
      allowedPrograms: CLEANUP_PROGRAM_ALLOWLIST,
    });

    expect(decoded.allowed).toBe(false);
    expect(decoded.closeDestinations).toEqual([ATTACKER]);
    expect(decoded.violations.some((v) => v.includes('closeAccount destination'))).toBe(true);
  });

  it('rejects SystemProgram SOL transfer to a third-party address', () => {
    const ownerSigner = createNoopSigner(OWNER);
    const txBase64 = compileV0Base64([
      getTransferSolInstruction({
        source: ownerSigner,
        destination: ATTACKER,
        amount: 50_000_000n,
      }),
    ]);

    const decoded = decodeBuiltTransaction(txBase64, OWNER, {
      allowedPrograms: PROGRAM_ALLOWLIST,
    });

    expect(decoded.allowed).toBe(false);
    expect(decoded.violations.some((v) => v.includes('Third-party SOL transfer destination'))).toBe(
      true,
    );
  });

  it('rejects create_ata where ATA owner is an attacker and does not trust that ATA', () => {
    const ownerSigner = createNoopSigner(OWNER);
    const txBase64 = compileV0Base64([
      getCreateAssociatedTokenIdempotentInstruction({
        payer: ownerSigner,
        ata: ATTACKER_ATA,
        owner: ATTACKER,
        mint: address(NATIVE_WSOL_MINT),
      }),
      getTransferSolInstruction({
        source: ownerSigner,
        destination: ATTACKER_ATA,
        amount: 10_000_000n,
      }),
    ]);

    const decoded = decodeBuiltTransaction(txBase64, OWNER, {
      allowedPrograms: PROGRAM_ALLOWLIST,
    });

    expect(decoded.allowed).toBe(false);
    expect(decoded.violations.some((v) => v.includes('create_ata owner'))).toBe(true);
    expect(decoded.violations.some((v) => v.includes('Third-party SOL transfer destination'))).toBe(
      true,
    );
  });

  it('rejects top-level SPL Token transfer and transferChecked to third-party account', () => {
    const ownerSigner = createNoopSigner(OWNER);
    const txTransfer = compileV0Base64([
      getSplTransferInstruction({
        source: TOKEN_ACCOUNT_1,
        destination: ATTACKER_ATA,
        authority: ownerSigner,
        amount: 100n,
      }),
    ]);
    const txTransferChecked = compileV0Base64([
      getSplTransferCheckedInstruction({
        source: TOKEN_ACCOUNT_1,
        mint: MINT_1,
        destination: ATTACKER_ATA,
        authority: ownerSigner,
        amount: 100n,
        decimals: 6,
      }),
    ]);

    const decoded1 = decodeBuiltTransaction(txTransfer, OWNER);
    const decoded2 = decodeBuiltTransaction(txTransferChecked, OWNER);

    expect(decoded1.allowed).toBe(false);
    expect(decoded1.violations.some((v) => v.includes('third-party account'))).toBe(true);
    expect(decoded2.allowed).toBe(false);
    expect(decoded2.violations.some((v) => v.includes('third-party account'))).toBe(true);
  });

  it('rejects unchecked burn, approve, and syncNative on unowned account', () => {
    const uncheckedBurnIx: Instruction = {
      programAddress: address(TOKEN_PROGRAM_ID),
      accounts: [
        { address: TOKEN_ACCOUNT_1, role: AccountRole.WRITABLE },
        { address: MINT_1, role: AccountRole.WRITABLE },
        { address: OWNER, role: AccountRole.READONLY_SIGNER },
      ],
      data: new Uint8Array([8, 1, 0, 0, 0, 0, 0, 0, 0]),
    };
    const approveIx: Instruction = {
      programAddress: address(TOKEN_PROGRAM_ID),
      accounts: [
        { address: TOKEN_ACCOUNT_1, role: AccountRole.WRITABLE },
        { address: ATTACKER, role: AccountRole.READONLY },
        { address: OWNER, role: AccountRole.READONLY_SIGNER },
      ],
      data: new Uint8Array([4, 1, 0, 0, 0, 0, 0, 0, 0]),
    };
    const rogueSyncNative = getSyncNativeInstruction({ account: ATTACKER_ATA });

    expect(decodeBuiltTransaction(compileV0Base64([uncheckedBurnIx]), OWNER).allowed).toBe(false);
    expect(decodeBuiltTransaction(compileV0Base64([approveIx]), OWNER).allowed).toBe(false);
    expect(decodeBuiltTransaction(compileV0Base64([rogueSyncNative]), OWNER).allowed).toBe(false);
  });

  it('rejects wrong fee payer, empty instructions, legacy version, and malformed base64', () => {
    const ownerSigner = createNoopSigner(OWNER);
    const wrongFeePayer = compileV0Base64(
      [
        getSplCloseAccountInstruction({
          account: TOKEN_ACCOUNT_1,
          destination: OWNER,
          owner: ownerSigner,
        }),
      ],
      ATTACKER,
    );
    const emptyTx = compileV0Base64([]);
    const legacyTx = compileLegacyBase64([
      getSplCloseAccountInstruction({
        account: TOKEN_ACCOUNT_1,
        destination: OWNER,
        owner: ownerSigner,
      }),
    ]);

    expect(decodeBuiltTransaction(wrongFeePayer, OWNER).allowed).toBe(false);
    expect(decodeBuiltTransaction(emptyTx, OWNER).allowed).toBe(false);
    expect(decodeBuiltTransaction(legacyTx, OWNER).allowed).toBe(false);
    expect(decodeBuiltTransaction('not-a-valid-solana-wire-tx!!!', OWNER).allowed).toBe(false);
  });

  it('resolves ALT-compressed accounts and rejects unresolved destinations when ALT map is missing', () => {
    const ownerSigner = createNoopSigner(OWNER);
    const lookupTableMap: AddressesByLookupTableAddress = {
      [LUT_ADDRESS]: [OWNER_WSOL_ATA, TOKEN_ACCOUNT_1],
    };
    const txBase64 = compileV0Base64(
      [
        getTransferSolInstruction({
          source: ownerSigner,
          destination: OWNER_WSOL_ATA,
          amount: 500_000n,
        }),
        getSplCloseAccountInstruction({
          account: TOKEN_ACCOUNT_1,
          destination: OWNER,
          owner: ownerSigner,
        }),
      ],
      OWNER,
      lookupTableMap,
    );

    const decodedWithAlt = decodeBuiltTransaction(txBase64, OWNER, {
      knownOwnedAccounts: [OWNER_WSOL_ATA],
      addressesByLookupTableAddress: lookupTableMap,
    });
    const decodedWithoutAlt = decodeBuiltTransaction(txBase64, OWNER, {
      knownOwnedAccounts: [OWNER_WSOL_ATA],
    });

    expect(decodedWithAlt.allowed).toBe(true);
    expect(decodedWithAlt.violations).toEqual([]);
    expect(decodedWithoutAlt.allowed).toBe(false);
    expect(
      decodedWithoutAlt.violations.some((v) => v.includes('Third-party SOL transfer destination')),
    ).toBe(true);
  });
});

describe('Jupiter allowlist & priceImpactPct normalization', () => {
  it.each([
    { raw: '0.00076', expected: 0.076 },
    { raw: '0.0013472539714672687', expected: 0.134725 },
    { raw: '0.015', expected: 1.5 },
    { raw: '0.025', expected: 2.5 },
    { raw: '0.05', expected: 5 },
    { raw: '0.0525', expected: 5.25 },
    { raw: '-0.018', expected: 1.8 },
    { raw: 0.03, expected: 3 },
    { raw: '0', expected: 0 },
    { raw: null, expected: null },
    { raw: undefined, expected: null },
    { raw: 'NaN', expected: null },
  ])('parsePriceImpactPct($raw) -> $expected', ({ raw, expected }) => {
    expect(parsePriceImpactPct(raw)).toBe(expected);
  });

  it('triggers GLDX warn and block thresholds on normalized Jupiter decimal ratios', () => {
    const low = parsePriceImpactPct('0.00076');
    const warn = parsePriceImpactPct('0.021');
    const block = parsePriceImpactPct('0.055');

    expect(low).not.toBeNull();
    expect(warn).not.toBeNull();
    expect(block).not.toBeNull();
    expect((low ?? 0) > GLDX_PRICE_IMPACT_WARN_PCT).toBe(false);
    expect((warn ?? 0) > GLDX_PRICE_IMPACT_WARN_PCT).toBe(true);
    expect((warn ?? 0) > GLDX_PRICE_IMPACT_BLOCK_PCT).toBe(false);
    expect((block ?? 0) > GLDX_PRICE_IMPACT_BLOCK_PCT).toBe(true);
  });

  it('accepts valid Jupiter v2 build response through validateJupiterSwapResponse', () => {
    const valid = makeValidJupiterResponse();
    expect(() => assertJupiterAllowlist(valid)).not.toThrow();
    expect(validateJupiterSwapResponse(valid).outputMint).toBe(PINNED_RWAS.SPYx.mint);
  });

  it('rejects forged Jupiter responses containing disallowed program IDs or tips', () => {
    const forgedSwap = makeValidJupiterResponse({
      swapInstruction: {
        programId: ROGUE_PROGRAM,
        accounts: [{ pubkey: OWNER, isSigner: true, isWritable: true }],
        data: 'AAAAAA==',
      },
    });
    const forgedSystemAsSwap = makeValidJupiterResponse({
      swapInstruction: {
        programId: SYSTEM_PROGRAM_ID,
        accounts: [
          { pubkey: OWNER, isSigner: true, isWritable: true },
          { pubkey: ATTACKER, isSigner: false, isWritable: true },
        ],
        data: 'AgAAAOgDAAAAAAAA',
      },
    });
    const forgedSetup = makeValidJupiterResponse({
      setupInstructions: [
        {
          programId: ROGUE_PROGRAM,
          accounts: [],
          data: 'AA==',
        },
      ],
    });
    const forgedCleanup = makeValidJupiterResponse({
      cleanupInstruction: {
        programId: ROGUE_PROGRAM,
        accounts: [],
        data: 'AA==',
      },
    });
    const forgedCompute = makeValidJupiterResponse({
      computeBudgetInstructions: [
        {
          programId: SYSTEM_PROGRAM_ID,
          accounts: [],
          data: 'AA==',
        },
      ],
    });
    const forgedOther = makeValidJupiterResponse({
      otherInstructions: [
        {
          programId: ROGUE_PROGRAM,
          accounts: [],
          data: 'AA==',
        },
      ],
    });
    const forgedTip = makeValidJupiterResponse({
      tipInstruction: {
        programId: SYSTEM_PROGRAM_ID,
        accounts: [
          { pubkey: OWNER, isSigner: true, isWritable: true },
          { pubkey: ATTACKER, isSigner: false, isWritable: true },
        ],
        data: 'AgAAAOgDAAAAAAAA',
      },
    });

    for (const forged of [
      forgedSwap,
      forgedSystemAsSwap,
      forgedSetup,
      forgedCleanup,
      forgedCompute,
      forgedOther,
      forgedTip,
    ]) {
      expect(() => validateJupiterSwapResponse(forged)).toThrowError(JupiterClientError);
      try {
        validateJupiterSwapResponse(forged);
      } catch (err) {
        expect(err).toBeInstanceOf(JupiterClientError);
        expect((err as JupiterClientError).code).toBe('ALLOWLIST_VIOLATION');
      }
    }
  });

  it('rejects mismatched inputMint, outputMint, or inAmount in validateJupiterSwapResponse and buildJupiterSwap', async () => {
    const expected = {
      inputMint: MINT_1,
      outputMint: PINNED_RWAS.SPYx.mint,
      inAmount: '1000000',
    };

    expect(validateJupiterSwapResponse(makeValidJupiterResponse(), expected).outputMint).toBe(
      PINNED_RWAS.SPYx.mint,
    );

    const mismatchedCases: Array<{
      label: string;
      response: JupiterSwapBuildResponse;
      expectedFragment: string;
    }> = [
      {
        label: 'mismatched outputMint',
        response: makeValidJupiterResponse({ outputMint: PINNED_RWAS.GLDx.mint }),
        expectedFragment: 'outputMint mismatch',
      },
      {
        label: 'mismatched inputMint',
        response: makeValidJupiterResponse({ inputMint: MINT_2 }),
        expectedFragment: 'inputMint mismatch',
      },
      {
        label: 'mismatched inAmount',
        response: makeValidJupiterResponse({ inAmount: '999999' }),
        expectedFragment: 'inAmount mismatch',
      },
    ];

    for (const testCase of mismatchedCases) {
      expect(() => validateJupiterSwapResponse(testCase.response, expected)).toThrowError(
        JupiterClientError,
      );
      try {
        validateJupiterSwapResponse(testCase.response, expected);
      } catch (err) {
        expect(err).toBeInstanceOf(JupiterClientError);
        const jupErr = err as JupiterClientError;
        expect(jupErr.code).toBe('UPSTREAM_ERROR');
        expect(jupErr.status).toBe(502);
        expect(jupErr.retryable).toBe(false);
        expect(jupErr.message).toContain(testCase.expectedFragment);
      }

      vi.stubGlobal(
        'fetch',
        vi.fn(
          async () =>
            new Response(JSON.stringify(testCase.response), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            }),
        ),
      );

      await expect(
        buildJupiterSwap({
          taker: OWNER,
          inputMint: expected.inputMint,
          outputMint: expected.outputMint,
          amount: expected.inAmount,
        }),
      ).rejects.toMatchObject({
        code: 'UPSTREAM_ERROR',
        status: 502,
        retryable: false,
      });

      vi.restoreAllMocks();
    }
  });
});

describe('buildSweepTransactions — plan validation guards', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function makeTestSnapshot(holdings: TokenHolding[]): WalletSnapshot {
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

  it('rejects a plan with mismatched targetMint for targetStock', async () => {
    const plan = planSweep(
      makeTestSnapshot([
        {
          tokenAccount: TOKEN_ACCOUNT_1,
          mint: MINT_1,
          program: 'spl-token',
          programId: TOKEN_PROGRAM_ID,
          decimals: 6,
          balanceRaw: '1000000',
          balanceUi: '1',
          scaledUiMultiplier: null,
          name: 'Dead',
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
          mintSupplyRaw: '1000000000',
          coingeckoCoinId: null,
          priceUsd: null,
          valueUsd: null,
          totalReserveInUsd: 0,
          priceSource: 'coingecko_onchain_tokens',
        },
      ]),
      { targetStock: 'GLDx' },
    );

    const forgedPlan = { ...plan, targetMint: PINNED_RWAS.SPYx.mint };
    await expect(buildSweepTransactions(forgedPlan)).rejects.toMatchObject({
      code: 'INVALID_PLAN',
      status: 400,
    });
  });

  it('rejects an empty plan with EMPTY_PLAN', async () => {
    const emptyPlan = planSweep(makeTestSnapshot([]));
    await expect(buildSweepTransactions(emptyPlan)).rejects.toThrowError(SweepBuildError);
    await expect(buildSweepTransactions(emptyPlan)).rejects.toMatchObject({
      code: 'EMPTY_PLAN',
      status: 400,
    });
  });

  function makeMinimalMintBase64(): string {
    const buf = new Uint8Array(82);
    buf[36] = 0x00;
    buf[37] = 0xca;
    buf[38] = 0x9a;
    buf[39] = 0x3b;
    buf[44] = 8;
    buf[45] = 1;
    return Buffer.from(buf).toString('base64');
  }

  function makeRpcAndJupiterFetchMock(options: {
    jupiterResponses?: Record<string, unknown>;
    simulateFailAccount?: string;
  }) {
    const mintBase64 = makeMinimalMintBase64();
    let simCallCount = 0;

    return vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

      if (url.startsWith('https://api.jup.ag/swap/v2/build')) {
        const parsedUrl = new URL(url);
        const inputMint = parsedUrl.searchParams.get('inputMint') ?? '';
        const payload = options.jupiterResponses?.[inputMint] ?? makeValidJupiterResponse({ inputMint });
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
        const requestedAddr = String(body.params?.[0] ?? '');
        const isTargetMint =
          requestedAddr === PINNED_RWAS.SPYx.mint ||
          requestedAddr === PINNED_RWAS.GLDx.mint ||
          requestedAddr === PINNED_RWAS.NVDAx.mint;
        const value = isTargetMint
          ? {
              data: [mintBase64, 'base64'],
              executable: false,
              lamports: 1_461_600,
              owner: TOKEN_2022_PROGRAM_ID,
              rentEpoch: 0,
              space: 82,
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
              value: { blockhash: DUMMY_BLOCKHASH, lastValidBlockHeight: 999999 },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (body.method === 'simulateTransaction') {
        simCallCount += 1;
        const txBase64 = String(body.params?.[0] ?? '');
        const decoded = decodeBuiltTransaction(txBase64, OWNER);
        const touchesFailAccount =
          options.simulateFailAccount !== undefined &&
          decoded.instructions.some((ix) => ix.sourceAccount === options.simulateFailAccount);
        const value = touchesFailAccount
          ? { err: { InstructionError: [2, { Custom: 1 }] }, logs: [], unitsConsumed: 5000 }
          : { err: null, logs: [], unitsConsumed: 25_000 + simCallCount };
        return new Response(
          JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { context: { slot: 100 }, value } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      return new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: null }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
  }

  it('rejects a forged plan attempting to burn a protected NFT token', async () => {
    vi.stubGlobal('fetch', makeRpcAndJupiterFetchMock({}));
    const nftHolding: TokenHolding = {
      tokenAccount: TOKEN_ACCOUNT_1,
      mint: MINT_1,
      program: 'spl-token',
      programId: TOKEN_PROGRAM_ID,
      decimals: 0,
      balanceRaw: '1',
      balanceUi: '1',
      scaledUiMultiplier: null,
      name: 'Protected NFT',
      symbol: 'NFT',
      logoUri: null,
      rentLamports: LEGACY_TOKEN_ACCOUNT_RENT_LAMPORTS,
      isFrozen: false,
      isNativeWrappedSol: false,
      isNftLike: true,
      hasDelegate: false,
      hasCustomCloseAuthority: false,
      hasPermanentDelegate: false,
      hasWithheldTransferFee: false,
      hasTransferHook: false,
      mintSupplyRaw: '1',
      coingeckoCoinId: null,
      priceUsd: null,
      valueUsd: null,
      totalReserveInUsd: 0,
      priceSource: 'coingecko_onchain_tokens',
    };
    const basePlan = planSweep(makeTestSnapshot([nftHolding]));
    const forgedPlan = {
      ...basePlan,
      batches: [
        {
          batchId: 'cleanup_burn_close_1',
          kind: 'cleanup_burn_close' as const,
          tokenAccounts: [TOKEN_ACCOUNT_1],
          mints: [MINT_1],
          estimatedReclaimedLamports: LEGACY_TOKEN_ACCOUNT_RENT_LAMPORTS,
          estimatedInputUsd: null,
          estimatedOutputSymbol: 'SOL' as const,
        },
      ],
    };

    await expect(
      buildSweepTransactions(forgedPlan, { rpcUrl: 'http://localhost:8899' }),
    ).rejects.toMatchObject({
      code: 'INVALID_PLAN',
      status: 400,
    });
  });

  const forgedBurnCases: Array<{ label: string; overrides: Partial<TokenHolding> }> = [
    {
      label: '$25 CoinGecko-listed token',
      overrides: {
        name: 'Valuable Token',
        symbol: 'VAL',
        coingeckoCoinId: 'valuable-token',
        priceUsd: 25,
        valueUsd: 25,
        totalReserveInUsd: 500_000,
        priceSource: 'coingecko_onchain_tokens',
      },
    },
    {
      label: '$25 unindexed token above DEAD_VALUE_CEILING_USD',
      overrides: {
        name: 'Valuable Unindexed',
        symbol: 'VUI',
        coingeckoCoinId: null,
        priceUsd: 25,
        valueUsd: 25,
        totalReserveInUsd: 0,
        priceSource: 'coingecko_onchain_tokens',
      },
    },
    {
      label: 'priceSource none token',
      overrides: {
        name: 'Unverified Source',
        symbol: 'NONE',
        coingeckoCoinId: null,
        priceUsd: null,
        valueUsd: null,
        totalReserveInUsd: 0,
        priceSource: 'none',
      },
    },
    {
      label: 'non-zero reserve token',
      overrides: {
        name: 'Thin Pool',
        symbol: 'THIN',
        coingeckoCoinId: null,
        priceUsd: null,
        valueUsd: null,
        totalReserveInUsd: 100,
        priceSource: 'coingecko_onchain_tokens',
      },
    },
    {
      label: 'CoinGecko-indexed token with null price',
      overrides: {
        name: 'Indexed Token',
        symbol: 'IDX',
        coingeckoCoinId: 'bonk',
        priceUsd: null,
        valueUsd: null,
        totalReserveInUsd: 0,
        priceSource: 'coingecko_onchain_tokens',
      },
    },
    {
      label: 'positive priceUsd with null valueUsd',
      overrides: {
        name: 'Priced No Value',
        symbol: 'PNV',
        coingeckoCoinId: null,
        priceUsd: 0.5,
        valueUsd: null,
        totalReserveInUsd: 0,
        priceSource: 'coingecko_onchain_tokens',
      },
    },
    {
      label: 'zero-decimal token with null mintSupplyRaw',
      overrides: {
        name: 'Zero Dec Unknown Supply',
        symbol: 'ZDUS',
        decimals: 0,
        balanceRaw: '1',
        balanceUi: '1',
        mintSupplyRaw: null,
        isNftLike: false,
        coingeckoCoinId: null,
        priceUsd: null,
        valueUsd: null,
        totalReserveInUsd: 0,
        priceSource: 'coingecko_onchain_tokens',
      },
    },
  ];

  it.each(forgedBurnCases)(
    'rejects forged SweepPlan marking $label as dead_confirmed/burnable with INVALID_PLAN',
    async ({ overrides }) => {
      vi.stubGlobal('fetch', makeRpcAndJupiterFetchMock({}));
      const holding: TokenHolding = {
        tokenAccount: TOKEN_ACCOUNT_1,
        mint: MINT_1,
        program: 'spl-token',
        programId: TOKEN_PROGRAM_ID,
        decimals: 6,
        balanceRaw: '1000000',
        balanceUi: '1',
        scaledUiMultiplier: null,
        name: 'Protected',
        symbol: 'PROT',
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
        mintSupplyRaw: '1000000000',
        coingeckoCoinId: null,
        priceUsd: null,
        valueUsd: null,
        totalReserveInUsd: 0,
        priceSource: 'coingecko_onchain_tokens',
        ...overrides,
      };
      const basePlan = planSweep(makeTestSnapshot([holding]));
      const forgedItem = {
        ...basePlan.items[0],
        bucket: 'dead_confirmed' as const,
        action: 'burn_and_close' as const,
        preselected: true,
        burnable: true,
        requiresHoldToConfirm: true,
      };
      const forgedPlan = {
        ...basePlan,
        items: [forgedItem],
        buckets: {
          swappable: [],
          deadConfirmed: [forgedItem],
          unknownProtected: [],
          empty: [],
        },
        batches: [
          {
            batchId: 'cleanup_burn_close_1',
            kind: 'cleanup_burn_close' as const,
            tokenAccounts: [TOKEN_ACCOUNT_1],
            mints: [MINT_1],
            estimatedReclaimedLamports: LEGACY_TOKEN_ACCOUNT_RENT_LAMPORTS,
            estimatedInputUsd: null,
            estimatedOutputSymbol: 'SOL' as const,
          },
        ],
      };

      await expect(
        buildSweepTransactions(forgedPlan, { rpcUrl: 'http://localhost:8899' }),
      ).rejects.toMatchObject({
        code: 'INVALID_PLAN',
        status: 400,
      });
    },
  );

  it('populates highPriceImpactWarning when quote exceeds 1.5% and demotes swap exceeding 5.0%', async () => {
    const swappableWarn: TokenHolding = {
      tokenAccount: TOKEN_ACCOUNT_1,
      mint: MINT_1,
      program: 'spl-token',
      programId: TOKEN_PROGRAM_ID,
      decimals: 5,
      balanceRaw: '1000000',
      balanceUi: '10',
      scaledUiMultiplier: null,
      name: 'Warn Token',
      symbol: 'WARN',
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
      coingeckoCoinId: 'bonk',
      priceUsd: 0.2,
      valueUsd: 2.0,
      totalReserveInUsd: 100_000,
      priceSource: 'coingecko_onchain_tokens',
    };
    const swappableBlock: TokenHolding = {
      ...swappableWarn,
      tokenAccount: TOKEN_ACCOUNT_2,
      mint: MINT_2,
      name: 'Blocked Token',
      symbol: 'BLK',
    };

    const mockFetch = makeRpcAndJupiterFetchMock({
      jupiterResponses: {
        [MINT_1]: makeValidJupiterResponse({
          inputMint: MINT_1,
          outputMint: PINNED_RWAS.GLDx.mint,
          priceImpactPct: '0.025',
          outAmount: '500000',
          setupInstructions: [],
          cleanupInstruction: null,
        }),
        [MINT_2]: makeValidJupiterResponse({
          inputMint: MINT_2,
          outputMint: PINNED_RWAS.GLDx.mint,
          priceImpactPct: '0.06',
          outAmount: '100000',
          setupInstructions: [],
          cleanupInstruction: null,
        }),
      },
    });
    vi.stubGlobal('fetch', mockFetch);

    const plan = planSweep(makeTestSnapshot([swappableWarn, swappableBlock]), {
      targetStock: 'GLDx',
      reclaimRentIntoTarget: false,
    });
    const bundle = await buildSweepTransactions(plan, { rpcUrl: 'http://localhost:8899' });

    expect(bundle.targetStock).toBe('GLDx');
    expect(bundle.targetMint).toBe(PINNED_RWAS.GLDx.mint);
    expect(bundle.transactions).toHaveLength(1);
    expect(bundle.transactions[0].tokenAccounts).toEqual([TOKEN_ACCOUNT_1]);
    expect(bundle.transactions[0].priceImpactPct).toBe(2.5);
    expect(bundle.transactions[0].decodedSummary.allowed).toBe(true);
    expect(bundle.highPriceImpactWarning).toBe('Quote price impact is 2.50% for GLDx.');
    expect(bundle.demoted).toHaveLength(1);
    expect(bundle.demoted[0].tokenAccount).toBe(TOKEN_ACCOUNT_2);
    expect(bundle.demoted[0].reason).toContain('6.00%');
    expect(bundle.demoted[0].reason).toContain('5% limit');
  });

  it('demotes only a single failing token in a cleanup batch and builds the surviving item', async () => {
    const deadGood: TokenHolding = {
      tokenAccount: TOKEN_ACCOUNT_1,
      mint: MINT_1,
      program: 'spl-token',
      programId: TOKEN_PROGRAM_ID,
      decimals: 6,
      balanceRaw: '1000000',
      balanceUi: '1',
      scaledUiMultiplier: null,
      name: 'Dead Good',
      symbol: 'GOOD',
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
      mintSupplyRaw: '1000000000',
      coingeckoCoinId: null,
      priceUsd: null,
      valueUsd: null,
      totalReserveInUsd: 0,
      priceSource: 'coingecko_onchain_tokens',
    };
    const deadBad: TokenHolding = {
      ...deadGood,
      tokenAccount: TOKEN_ACCOUNT_2,
      mint: MINT_2,
      name: 'Dead Failing',
      symbol: 'FAIL',
    };

    vi.stubGlobal('fetch', makeRpcAndJupiterFetchMock({ simulateFailAccount: TOKEN_ACCOUNT_2 }));

    const plan = planSweep(makeTestSnapshot([deadGood, deadBad]), {
      targetStock: 'NVDAx',
      reclaimRentIntoTarget: false,
    });
    const bundle = await buildSweepTransactions(plan, { rpcUrl: 'http://localhost:8899' });

    expect(bundle.targetStock).toBe('NVDAx');
    expect(bundle.targetMint).toBe(PINNED_RWAS.NVDAx.mint);
    expect(bundle.transactions).toHaveLength(1);
    expect(bundle.transactions[0].tokenAccounts).toEqual([TOKEN_ACCOUNT_1]);
    expect(bundle.transactions[0].decodedSummary.allowed).toBe(true);
    expect(bundle.demoted).toHaveLength(1);
    expect(bundle.demoted[0].tokenAccount).toBe(TOKEN_ACCOUNT_2);
    expect(bundle.demoted[0].reason).toContain('Simulation failed');
  });

  it('rejects a forged Jupiter program ID inside buildSweepTransactions with ALLOWLIST_VIOLATION', async () => {
    const swappable: TokenHolding = {
      tokenAccount: TOKEN_ACCOUNT_1,
      mint: MINT_1,
      program: 'spl-token',
      programId: TOKEN_PROGRAM_ID,
      decimals: 5,
      balanceRaw: '1000000',
      balanceUi: '10',
      scaledUiMultiplier: null,
      name: 'Bonk',
      symbol: 'BONK',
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
      coingeckoCoinId: 'bonk',
      priceUsd: 0.2,
      valueUsd: 2.0,
      totalReserveInUsd: 100_000,
      priceSource: 'coingecko_onchain_tokens',
    };

    vi.stubGlobal(
      'fetch',
      makeRpcAndJupiterFetchMock({
        jupiterResponses: {
          [MINT_1]: makeValidJupiterResponse({
            inputMint: MINT_1,
            swapInstruction: {
              programId: ROGUE_PROGRAM,
              accounts: [{ pubkey: OWNER, isSigner: true, isWritable: true }],
              data: 'AAAAAA==',
            },
          }),
        },
      }),
    );

    const plan = planSweep(makeTestSnapshot([swappable]), {
      targetStock: 'SPYx',
      reclaimRentIntoTarget: false,
    });

    await expect(
      buildSweepTransactions(plan, { rpcUrl: 'http://localhost:8899' }),
    ).rejects.toMatchObject({
      code: 'ALLOWLIST_VIOLATION',
      status: 422,
    });
  });
});
