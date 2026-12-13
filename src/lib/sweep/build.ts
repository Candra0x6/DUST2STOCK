import 'server-only';
import {
  AccountRole,
  address,
  appendTransactionMessageInstructions,
  compileTransaction,
  compressTransactionMessageUsingAddressLookupTables,
  createNoopSigner,
  createSolanaRpc,
  createTransactionMessage,
  fetchEncodedAccount,
  getBase64EncodedWireTransaction,
  getBase64Encoder,
  getTransactionSize,
  isSome,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  type Address,
  type AddressesByLookupTableAddress,
  type Instruction,
} from '@solana/kit';
import {
  getSetComputeUnitLimitInstruction,
  getSetComputeUnitPriceInstruction,
} from '@solana-program/compute-budget';
import {
  getBurnCheckedInstruction as getSplBurnCheckedInstruction,
  getCloseAccountInstruction as getSplCloseAccountInstruction,
} from '@solana-program/token';
import {
  fetchMint,
  findAssociatedTokenPda,
  getBurnCheckedInstruction as getToken2022BurnCheckedInstruction,
  getCloseAccountInstruction as getToken2022CloseAccountInstruction,
  isExtension,
} from '@solana-program/token-2022';
import {
  buildJupiterSwap,
  JupiterClientError,
  parsePriceImpactPct,
  type JupiterRawInstruction,
  type JupiterSwapBuildResponse,
} from '../jupiter/client';
import {
  CLEANUP_PROGRAM_ALLOWLIST,
  COMPUTE_BUDGET_PROGRAM_ID,
  CU_PER_BURN_CLOSE_PAIR,
  CU_PER_CLOSE_ONLY,
  CU_PER_SWAP_AND_CLOSE,
  CU_SIMULATION_BUFFER,
  DEAD_VALUE_CEILING_USD,
  DEFAULT_SLIPPAGE_BPS,
  FEE_RESERVE_PER_TX_LAMPORTS,
  GLDX_PRICE_IMPACT_BLOCK_PCT,
  GLDX_PRICE_IMPACT_WARN_PCT,
  JUPITER_MAX_ACCOUNTS_BUDGET,
  JUPITER_MAX_BYTES_BUDGET,
  MIN_RENT_BUY_LAMPORTS,
  NATIVE_WSOL_MINT,
  PINNED_RWAS,
  PINNED_RWA_MINT_SET,
  PROGRAM_ALLOWLIST,
  SPYX_ATA_RENT_LAMPORTS,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  TRANSACTION_VERSION,
  TX_MAX_BYTES_V0,
  TX_MAX_CU,
} from './constants';
import { decodeBuiltTransaction } from './decode';
import type {
  BuiltBundle,
  BuiltTransactionItem,
  DemotedItem,
  PlannedHolding,
  SweepBatch,
  SweepBatchKind,
  SweepPlan,
} from './types';

export type SweepBuildErrorCode =
  | 'INVALID_PLAN'
  | 'EMPTY_PLAN'
  | 'MINT_PAUSED'
  | 'ALLOWLIST_VIOLATION'
  | 'ALL_ITEMS_DEMOTED'
  | 'JUPITER_ERROR'
  | 'RPC_ERROR';

export class SweepBuildError extends Error {
  readonly code: SweepBuildErrorCode;
  readonly status: number;
  readonly retryable: boolean;

  constructor(
    code: SweepBuildErrorCode,
    message: string,
    status: number,
    retryable: boolean,
  ) {
    super(message);
    this.name = 'SweepBuildError';
    this.code = code;
    this.status = status;
    this.retryable = retryable;
  }
}

export interface BuildSweepOptions {
  rpcUrl?: string;
}

type RpcClient = ReturnType<typeof createSolanaRpc>;

interface BlockhashContext {
  blockhash: Parameters<typeof setTransactionMessageLifetimeUsingBlockhash>[0]['blockhash'];
  lastValidBlockHeight: bigint;
}

interface CompiledAndSimulatedResult {
  serializedBase64: string;
  byteLength: number;
  unitsConsumed: number | null;
  simulationError: string | null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseUnsignedBigInt(value: string | null): bigint | null {
  if (value === null || !/^\d+$/.test(value)) {
    return null;
  }
  return BigInt(value);
}

function isPinnedTargetMint(mint: string): boolean {
  return PINNED_RWA_MINT_SET.has(mint);
}

function formatSimulationError(err: unknown): string {
  if (typeof err === 'string') {
    return err;
  }
  try {
    return JSON.stringify(err, (_key, value) =>
      typeof value === 'bigint' ? value.toString() : value,
    );
  } catch {
    return 'Transaction simulation failed';
  }
}

function formatScaledUiAmount(rawAmount: bigint, decimals: number, multiplierStr: string): string {
  if (rawAmount === 0n) {
    return '0';
  }
  const multiplier = Number.parseFloat(multiplierStr);
  const safeMultiplier = Number.isFinite(multiplier) && multiplier > 0 ? multiplier : 1;
  const uiNumber = (Number(rawAmount) / 10 ** decimals) * safeMultiplier;
  if (!Number.isFinite(uiNumber)) {
    return '0';
  }
  return uiNumber.toFixed(decimals).replace(/\.?0+$/, '') || '0';
}

function decodeBase64Data(base64Data: string): Uint8Array {
  if (!base64Data) {
    return new Uint8Array(0);
  }
  return new Uint8Array(getBase64Encoder().encode(base64Data));
}

function toAccountRole(isSigner: boolean, isWritable: boolean): AccountRole {
  if (isSigner && isWritable) {
    return AccountRole.WRITABLE_SIGNER;
  }
  if (isSigner) {
    return AccountRole.READONLY_SIGNER;
  }
  if (isWritable) {
    return AccountRole.WRITABLE;
  }
  return AccountRole.READONLY;
}

function jupiterInstructionToKit(raw: JupiterRawInstruction): Instruction {
  return {
    programAddress: address(raw.programId),
    accounts: raw.accounts.map((acc) => ({
      address: address(acc.pubkey),
      role: toAccountRole(acc.isSigner, acc.isWritable),
    })),
    data: decodeBase64Data(raw.data),
  };
}

function toLookupTableMap(
  rawMap: Readonly<Record<string, readonly string[]>>,
): AddressesByLookupTableAddress {
  const result: Record<Address, Address[]> = {};
  for (const [lutAddr, entries] of Object.entries(rawMap)) {
    result[address(lutAddr)] = entries.map((entry) => address(entry));
  }
  return result;
}

function cleanupClosesAccount(
  cleanupInstruction: JupiterRawInstruction | null | undefined,
  tokenAccount: string,
): boolean {
  if (!cleanupInstruction) {
    return false;
  }
  const data = decodeBase64Data(cleanupInstruction.data);
  if (
    (cleanupInstruction.programId === TOKEN_PROGRAM_ID ||
      cleanupInstruction.programId === TOKEN_2022_PROGRAM_ID) &&
    data[0] === 9
  ) {
    return cleanupInstruction.accounts[0]?.pubkey === tokenAccount;
  }
  return false;
}

function isComputeUnitLimitInstruction(ix: Instruction): boolean {
  return ix.programAddress === COMPUTE_BUDGET_PROGRAM_ID && ix.data?.[0] === 2;
}

function buildBurnAndCloseInstructions(
  holding: PlannedHolding['holding'],
  walletAddress: string,
): Instruction[] {
  const ownerSigner = createNoopSigner(address(walletAddress));
  const accountAddr = address(holding.tokenAccount);
  const mintAddr = address(holding.mint);
  const destinationAddr = address(walletAddress);
  const amount = BigInt(holding.balanceRaw);

  if (holding.program === 'token-2022') {
    return [
      getToken2022BurnCheckedInstruction({
        account: accountAddr,
        mint: mintAddr,
        authority: ownerSigner,
        amount,
        decimals: holding.decimals,
      }),
      getToken2022CloseAccountInstruction({
        account: accountAddr,
        destination: destinationAddr,
        owner: ownerSigner,
      }),
    ];
  }

  return [
    getSplBurnCheckedInstruction({
      account: accountAddr,
      mint: mintAddr,
      authority: ownerSigner,
      amount,
      decimals: holding.decimals,
    }),
    getSplCloseAccountInstruction({
      account: accountAddr,
      destination: destinationAddr,
      owner: ownerSigner,
    }),
  ];
}

function buildCloseOnlyInstruction(
  holding: PlannedHolding['holding'],
  walletAddress: string,
): Instruction {
  const ownerSigner = createNoopSigner(address(walletAddress));
  const accountAddr = address(holding.tokenAccount);
  const destinationAddr = address(walletAddress);

  if (holding.program === 'token-2022') {
    return getToken2022CloseAccountInstruction({
      account: accountAddr,
      destination: destinationAddr,
      owner: ownerSigner,
    });
  }

  return getSplCloseAccountInstruction({
    account: accountAddr,
    destination: destinationAddr,
    owner: ownerSigner,
  });
}

async function compileAndSimulate(
  rpc: RpcClient,
  walletAddress: string,
  blockhashContext: BlockhashContext,
  instructions: readonly Instruction[],
  lookupTableMap?: AddressesByLookupTableAddress,
): Promise<CompiledAndSimulatedResult> {
  const feePayerSigner = createNoopSigner(address(walletAddress));
  const baseMessage = pipe(
    createTransactionMessage({ version: TRANSACTION_VERSION }),
    (m) => setTransactionMessageFeePayerSigner(feePayerSigner, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(blockhashContext, m),
    (m) => appendTransactionMessageInstructions(instructions, m),
  );

  const message =
    lookupTableMap && Object.keys(lookupTableMap).length > 0
      ? compressTransactionMessageUsingAddressLookupTables(baseMessage, lookupTableMap)
      : baseMessage;

  const compiledTx = compileTransaction(message);
  const byteLength = getTransactionSize(compiledTx);
  const serializedBase64 = getBase64EncodedWireTransaction(compiledTx);

  if (byteLength > TX_MAX_BYTES_V0) {
    return {
      serializedBase64,
      byteLength,
      unitsConsumed: null,
      simulationError: `Transaction size ${byteLength} bytes exceeds ${TX_MAX_BYTES_V0} byte v0 limit`,
    };
  }

  const simResponse = await rpc
    .simulateTransaction(serializedBase64, {
      encoding: 'base64',
      sigVerify: false,
      replaceRecentBlockhash: true,
      commitment: 'confirmed',
    })
    .send();

  const unitsConsumed =
    simResponse.value.unitsConsumed !== undefined && simResponse.value.unitsConsumed !== null
      ? Number(simResponse.value.unitsConsumed)
      : null;

  return {
    serializedBase64,
    byteLength,
    unitsConsumed,
    simulationError: simResponse.value.err ? formatSimulationError(simResponse.value.err) : null,
  };
}

function buildInstructionsWithAdjustedCuLimit(
  instructions: readonly Instruction[],
  units: number,
): Instruction[] {
  const clamped = Math.min(TX_MAX_CU, Math.max(10_000, units));
  let replaced = false;
  const next = instructions.map((ix) => {
    if (isComputeUnitLimitInstruction(ix)) {
      replaced = true;
      return getSetComputeUnitLimitInstruction({ units: clamped });
    }
    return ix;
  });
  if (!replaced) {
    return [getSetComputeUnitLimitInstruction({ units: clamped }), ...next];
  }
  return next;
}

function buildCleanupInstructionsForItems(
  kind: 'cleanup_burn_close' | 'cleanup_close_only' | 'unwrap_wsol',
  items: readonly PlannedHolding[],
  walletAddress: string,
  cuUnits: number,
): Instruction[] {
  const header: Instruction[] = [
    getSetComputeUnitLimitInstruction({ units: cuUnits }),
    getSetComputeUnitPriceInstruction({ microLamports: 10_000n }),
  ];

  const body: Instruction[] = [];
  for (const item of items) {
    if (kind === 'cleanup_burn_close') {
      body.push(...buildBurnAndCloseInstructions(item.holding, walletAddress));
    } else {
      body.push(buildCloseOnlyInstruction(item.holding, walletAddress));
    }
  }
  return [...header, ...body];
}

function buildSwapInstructionsFromJupiter(
  jupiterResp: JupiterSwapBuildResponse,
  sourceHolding: PlannedHolding['holding'] | null,
  walletAddress: string,
): Instruction[] {
  const computeInstructions = jupiterResp.computeBudgetInstructions
    .map(jupiterInstructionToKit)
    .filter((ix) => !isComputeUnitLimitInstruction(ix));

  const setupInstructions = jupiterResp.setupInstructions.map(jupiterInstructionToKit);
  const swapInstruction = jupiterInstructionToKit(jupiterResp.swapInstruction);
  const cleanupInstructions = jupiterResp.cleanupInstruction
    ? [jupiterInstructionToKit(jupiterResp.cleanupInstruction)]
    : [];
  const otherInstructions = jupiterResp.otherInstructions.map(jupiterInstructionToKit);

  const instructions: Instruction[] = [
    getSetComputeUnitLimitInstruction({ units: TX_MAX_CU }),
    ...computeInstructions,
    ...setupInstructions,
    swapInstruction,
    ...cleanupInstructions,
    ...otherInstructions,
  ];

  if (
    sourceHolding &&
    !cleanupClosesAccount(jupiterResp.cleanupInstruction, sourceHolding.tokenAccount)
  ) {
    instructions.push(buildCloseOnlyInstruction(sourceHolding, walletAddress));
  }

  return instructions;
}

function verifyDecodedAndReturnSummary(
  serializedBase64: string,
  walletAddress: string,
  allowedPrograms: ReadonlySet<string>,
  knownOwnedAccounts: readonly string[],
  lookupTableMap?: AddressesByLookupTableAddress,
) {
  const decoded = decodeBuiltTransaction(serializedBase64, walletAddress, {
    allowedPrograms,
    knownOwnedAccounts,
    addressesByLookupTableAddress: lookupTableMap,
  });

  if (!decoded.allowed) {
    throw new SweepBuildError(
      'ALLOWLIST_VIOLATION',
      `Transaction safety check failed: ${decoded.violations.join('; ')}`,
      422,
      false,
    );
  }
  return decoded;
}

export async function buildSweepTransactions(
  plan: SweepPlan,
  options?: BuildSweepOptions,
): Promise<BuiltBundle> {
  if (!plan || !plan.walletAddress || !plan.targetMint) {
    throw new SweepBuildError('INVALID_PLAN', 'Invalid sweep plan payload', 400, false);
  }
  const targetConfig = PINNED_RWAS[plan.targetStock];
  if (!targetConfig || plan.targetMint !== targetConfig.mint) {
    throw new SweepBuildError(
      'INVALID_PLAN',
      `Target mint ${plan.targetMint} does not match pinned mint for ${String(plan.targetStock)}`,
      400,
      false,
    );
  }
  if (plan.batches.length === 0) {
    throw new SweepBuildError('EMPTY_PLAN', 'Sweep plan contains no executable batches', 400, false);
  }

  const rpcUrl =
    options?.rpcUrl?.trim() ||
    process.env.SOLANA_RPC_URL?.trim() ||
    'https://api.mainnet-beta.solana.com';
  const rpc = createSolanaRpc(rpcUrl);

  const walletAddr = address(plan.walletAddress);
  const targetMintAddr = address(plan.targetMint);

  let scaledUiMultiplier = targetConfig.defaultScaledUiMultiplier;
  let targetAtaExists = false;
  let targetAtaAddress: Address;
  let wsolAtaAddress: Address;
  let blockhashContext: BlockhashContext;

  try {
    const [mintAccount, targetAtaPda, wsolAtaPda, latestBlockhash] = await Promise.all([
      fetchMint(rpc, targetMintAddr),
      findAssociatedTokenPda({
        owner: walletAddr,
        tokenProgram: address(TOKEN_2022_PROGRAM_ID),
        mint: targetMintAddr,
      }),
      findAssociatedTokenPda({
        owner: walletAddr,
        tokenProgram: address(TOKEN_PROGRAM_ID),
        mint: address(NATIVE_WSOL_MINT),
      }),
      rpc.getLatestBlockhash({ commitment: 'confirmed' }).send(),
    ]);

    targetAtaAddress = targetAtaPda[0];
    wsolAtaAddress = wsolAtaPda[0];
    blockhashContext = {
      blockhash: latestBlockhash.value.blockhash,
      lastValidBlockHeight: latestBlockhash.value.lastValidBlockHeight,
    };

    if (isSome(mintAccount.data.extensions)) {
      const nowSeconds = BigInt(Math.floor(Date.now() / 1000));
      for (const ext of mintAccount.data.extensions.value) {
        if (isExtension('PausableConfig', ext) && ext.paused) {
          throw new SweepBuildError(
            'MINT_PAUSED',
            `Target mint ${plan.targetStock} (${plan.targetMint}) is currently paused on-chain`,
            400,
            false,
          );
        }
        if (isExtension('ScaledUiAmountConfig', ext)) {
          const useNew =
            ext.newMultiplierEffectiveTimestamp > 0n &&
            nowSeconds >= ext.newMultiplierEffectiveTimestamp &&
            ext.newMultiplier > 0;
          scaledUiMultiplier = String(useNew ? ext.newMultiplier : ext.multiplier);
        }
      }
    }

    const targetAtaAccount = await fetchEncodedAccount(rpc, targetAtaAddress);
    targetAtaExists = targetAtaAccount.exists;
  } catch (err) {
    if (err instanceof SweepBuildError) {
      throw err;
    }
    const message = err instanceof Error ? err.message : 'Failed to fetch mint or blockhash from RPC';
    throw new SweepBuildError('RPC_ERROR', message.slice(0, 200), 502, true);
  }

  const knownOwnedAccounts: string[] = [targetAtaAddress, wsolAtaAddress];
  const holdingByTokenAccount = new Map<string, PlannedHolding>();
  for (const item of plan.items) {
    holdingByTokenAccount.set(item.holding.tokenAccount, item);
  }

  const transactions: BuiltTransactionItem[] = [];
  const demoted: DemotedItem[] = [];
  let reclaimedLamportsTotal = 0;
  let totalOutputRaw = 0n;
  let maxWarnPriceImpactPct = 0;
  let highPriceImpactWarning: string | null = null;
  let jupiterCallCount = 0;
  const jupiterMinSpacingMs = process.env.JUPITER_API_KEY?.trim() ? 1050 : 2050;

  const nonRentBatches = plan.batches.filter((b) => b.kind !== 'rent_buy');
  const rentBuyBatch: SweepBatch | undefined = plan.batches.find((b) => b.kind === 'rent_buy');

  for (const batch of nonRentBatches) {
    if (
      batch.kind === 'cleanup_burn_close' ||
      batch.kind === 'cleanup_close_only' ||
      batch.kind === 'unwrap_wsol'
    ) {
      const batchItems = batch.tokenAccounts
        .map((acc) => holdingByTokenAccount.get(acc))
        .filter((item): item is PlannedHolding => item !== undefined);

      if (batchItems.length === 0) {
        continue;
      }

      if (batch.kind === 'cleanup_burn_close') {
        for (const item of batchItems) {
          const h = item.holding;
          const mintSupply = parseUnsignedBigInt(h.mintSupplyRaw);
          const balanceRaw = parseUnsignedBigInt(h.balanceRaw);
          const unsafeBurn =
            !item.burnable ||
            item.bucket !== 'dead_confirmed' ||
            balanceRaw === null ||
            balanceRaw <= 0n ||
            h.isNativeWrappedSol ||
            h.mint === NATIVE_WSOL_MINT ||
            h.isNftLike ||
            h.isFrozen ||
            h.hasPermanentDelegate ||
            h.hasWithheldTransferFee ||
            h.hasCustomCloseAuthority ||
            h.hasTransferHook ||
            isPinnedTargetMint(h.mint) ||
            h.coingeckoCoinId !== null ||
            h.totalReserveInUsd !== 0 ||
            (h.priceSource !== 'coingecko_onchain_tokens' &&
              h.priceSource !== 'geckoterminal_public') ||
            (h.valueUsd !== null &&
              (!Number.isFinite(h.valueUsd) || h.valueUsd >= DEAD_VALUE_CEILING_USD)) ||
            (h.priceUsd !== null &&
              (!Number.isFinite(h.priceUsd) ||
                (h.priceUsd > 0 &&
                  (h.valueUsd === null || h.valueUsd >= DEAD_VALUE_CEILING_USD)))) ||
            (h.decimals === 0 && (mintSupply === null || mintSupply <= 1n));
          if (unsafeBurn) {
            throw new SweepBuildError(
              'INVALID_PLAN',
              `Refusing to build burn instruction for protected token account ${h.tokenAccount}`,
              400,
              false,
            );
          }
        }
      }

      const defaultUnitsPerItem =
        batch.kind === 'cleanup_burn_close' ? CU_PER_BURN_CLOSE_PAIR : CU_PER_CLOSE_ONLY;
      let survivingItems = [...batchItems];
      let instructions = buildCleanupInstructionsForItems(
        batch.kind,
        survivingItems,
        plan.walletAddress,
        Math.max(20_000, survivingItems.length * defaultUnitsPerItem),
      );

      let simResult: CompiledAndSimulatedResult;
      try {
        simResult = await compileAndSimulate(
          rpc,
          plan.walletAddress,
          blockhashContext,
          instructions,
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : 'RPC simulation error';
        throw new SweepBuildError('RPC_ERROR', message.slice(0, 200), 502, true);
      }

      if (simResult.simulationError) {
        if (survivingItems.length === 1) {
          const failed = survivingItems[0];
          demoted.push({
            tokenAccount: failed.holding.tokenAccount,
            mint: failed.holding.mint,
            symbol: failed.holding.symbol,
            reason: `Simulation failed: ${simResult.simulationError}`,
          });
          survivingItems = [];
        } else {
          const verified: PlannedHolding[] = [];
          for (const candidate of survivingItems) {
            const singleIx = buildCleanupInstructionsForItems(
              batch.kind,
              [candidate],
              plan.walletAddress,
              Math.max(20_000, defaultUnitsPerItem),
            );
            const singleSim = await compileAndSimulate(
              rpc,
              plan.walletAddress,
              blockhashContext,
              singleIx,
            );
            if (singleSim.simulationError) {
              demoted.push({
                tokenAccount: candidate.holding.tokenAccount,
                mint: candidate.holding.mint,
                symbol: candidate.holding.symbol,
                reason: `Simulation failed: ${singleSim.simulationError}`,
              });
            } else {
              verified.push(candidate);
            }
          }
          survivingItems = verified;
          if (survivingItems.length > 0) {
            instructions = buildCleanupInstructionsForItems(
              batch.kind,
              survivingItems,
              plan.walletAddress,
              Math.max(20_000, survivingItems.length * defaultUnitsPerItem),
            );
            simResult = await compileAndSimulate(
              rpc,
              plan.walletAddress,
              blockhashContext,
              instructions,
            );
            if (simResult.simulationError) {
              for (const rem of survivingItems) {
                demoted.push({
                  tokenAccount: rem.holding.tokenAccount,
                  mint: rem.holding.mint,
                  symbol: rem.holding.symbol,
                  reason: `Batch simulation failed: ${simResult.simulationError}`,
                });
              }
              survivingItems = [];
            }
          }
        }
      }

      if (survivingItems.length === 0) {
        continue;
      }

      if (simResult.unitsConsumed !== null) {
        const bufferedCu = Math.ceil(simResult.unitsConsumed * CU_SIMULATION_BUFFER);
        instructions = buildInstructionsWithAdjustedCuLimit(instructions, bufferedCu);
        simResult = await compileAndSimulate(
          rpc,
          plan.walletAddress,
          blockhashContext,
          instructions,
        );
        if (simResult.simulationError) {
          for (const rem of survivingItems) {
            demoted.push({
              tokenAccount: rem.holding.tokenAccount,
              mint: rem.holding.mint,
              symbol: rem.holding.symbol,
              reason: `Adjusted CU simulation failed: ${simResult.simulationError}`,
            });
          }
          continue;
        }
      }

      const decodedSummary = verifyDecodedAndReturnSummary(
        simResult.serializedBase64,
        plan.walletAddress,
        CLEANUP_PROGRAM_ALLOWLIST,
        knownOwnedAccounts,
      );

      for (const item of survivingItems) {
        reclaimedLamportsTotal += item.holding.rentLamports;
        if (batch.kind === 'unwrap_wsol') {
          reclaimedLamportsTotal += Number(BigInt(item.holding.balanceRaw));
        }
      }

      transactions.push({
        id: batch.batchId,
        index: transactions.length,
        kind: batch.kind,
        transactionVersion: TRANSACTION_VERSION,
        serializedBase64: simResult.serializedBase64,
        byteLength: simResult.byteLength,
        recentBlockhash: blockhashContext.blockhash,
        lastValidBlockHeight: Number(blockhashContext.lastValidBlockHeight),
        tokenAccounts: survivingItems.map((i) => i.holding.tokenAccount),
        simulated: true,
        simulationUnitsConsumed: simResult.unitsConsumed,
        simulationError: null,
        estimatedOutputRaw: null,
        estimatedOutputUi: null,
        priceImpactPct: null,
        decodedSummary,
      });
      continue;
    }

    if (batch.kind === 'swap_and_close') {
      const targetAccount = batch.tokenAccounts[0];
      const item = targetAccount ? holdingByTokenAccount.get(targetAccount) : undefined;
      if (!item) {
        continue;
      }

      if (jupiterCallCount > 0) {
        await sleep(jupiterMinSpacingMs);
      }
      jupiterCallCount += 1;

      let jupiterResp: JupiterSwapBuildResponse;
      try {
        jupiterResp = await buildJupiterSwap({
          taker: plan.walletAddress,
          inputMint: item.holding.mint,
          outputMint: plan.targetMint,
          amount: item.holding.balanceRaw,
          slippageBps: DEFAULT_SLIPPAGE_BPS,
          maxBytes: JUPITER_MAX_BYTES_BUDGET,
          maxAccounts: JUPITER_MAX_ACCOUNTS_BUDGET,
          transactionVersion: TRANSACTION_VERSION,
        });
      } catch (err) {
        if (err instanceof JupiterClientError && err.code === 'ALLOWLIST_VIOLATION') {
          throw new SweepBuildError('ALLOWLIST_VIOLATION', err.message, 422, false);
        }
        const reason = err instanceof Error ? err.message : 'Jupiter quote unavailable';
        demoted.push({
          tokenAccount: item.holding.tokenAccount,
          mint: item.holding.mint,
          symbol: item.holding.symbol,
          reason,
        });
        continue;
      }

      const priceImpactPct = parsePriceImpactPct(jupiterResp.priceImpactPct);
      if (priceImpactPct !== null && priceImpactPct > GLDX_PRICE_IMPACT_BLOCK_PCT) {
        demoted.push({
          tokenAccount: item.holding.tokenAccount,
          mint: item.holding.mint,
          symbol: item.holding.symbol,
          reason: `Price impact (${priceImpactPct.toFixed(2)}%) exceeds ${GLDX_PRICE_IMPACT_BLOCK_PCT}% limit for ${plan.targetStock}`,
        });
        continue;
      }

      if (
        priceImpactPct !== null &&
        priceImpactPct > GLDX_PRICE_IMPACT_WARN_PCT &&
        priceImpactPct > maxWarnPriceImpactPct
      ) {
        maxWarnPriceImpactPct = priceImpactPct;
        highPriceImpactWarning = `Quote price impact is ${priceImpactPct.toFixed(2)}% for ${plan.targetStock}.`;
      }

      const lookupTableMap = toLookupTableMap(jupiterResp.addressesByLookupTableAddress);
      let instructions = buildSwapInstructionsFromJupiter(
        jupiterResp,
        item.holding,
        plan.walletAddress,
      );

      let simResult: CompiledAndSimulatedResult;
      try {
        simResult = await compileAndSimulate(
          rpc,
          plan.walletAddress,
          blockhashContext,
          instructions,
          lookupTableMap,
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : 'RPC simulation error';
        throw new SweepBuildError('RPC_ERROR', message.slice(0, 200), 502, true);
      }

      if (simResult.simulationError) {
        demoted.push({
          tokenAccount: item.holding.tokenAccount,
          mint: item.holding.mint,
          symbol: item.holding.symbol,
          reason: `Swap simulation failed: ${simResult.simulationError}`,
        });
        continue;
      }

      const targetCu =
        simResult.unitsConsumed !== null
          ? Math.max(100_000, Math.ceil(simResult.unitsConsumed * CU_SIMULATION_BUFFER))
          : CU_PER_SWAP_AND_CLOSE;
      instructions = buildInstructionsWithAdjustedCuLimit(instructions, targetCu);
      simResult = await compileAndSimulate(
        rpc,
        plan.walletAddress,
        blockhashContext,
        instructions,
        lookupTableMap,
      );
      if (simResult.simulationError) {
        demoted.push({
          tokenAccount: item.holding.tokenAccount,
          mint: item.holding.mint,
          symbol: item.holding.symbol,
          reason: `Adjusted CU simulation failed: ${simResult.simulationError}`,
        });
        continue;
      }

      const decodedSummary = verifyDecodedAndReturnSummary(
        simResult.serializedBase64,
        plan.walletAddress,
        PROGRAM_ALLOWLIST,
        knownOwnedAccounts,
        lookupTableMap,
      );

      const outRaw = BigInt(jupiterResp.outAmount);
      totalOutputRaw += outRaw;
      reclaimedLamportsTotal += item.holding.rentLamports;

      transactions.push({
        id: batch.batchId,
        index: transactions.length,
        kind: 'swap_and_close',
        transactionVersion: TRANSACTION_VERSION,
        serializedBase64: simResult.serializedBase64,
        byteLength: simResult.byteLength,
        recentBlockhash: blockhashContext.blockhash,
        lastValidBlockHeight: Number(blockhashContext.lastValidBlockHeight),
        tokenAccounts: [item.holding.tokenAccount],
        simulated: true,
        simulationUnitsConsumed: simResult.unitsConsumed,
        simulationError: null,
        estimatedOutputRaw: jupiterResp.outAmount,
        estimatedOutputUi: formatScaledUiAmount(outRaw, targetConfig.decimals, scaledUiMultiplier),
        priceImpactPct,
        decodedSummary,
      });
    }
  }

  if (rentBuyBatch) {
    const feeReserveForAll = (transactions.length + 1) * FEE_RESERVE_PER_TX_LAMPORTS;
    const targetAtaReserve = targetAtaExists ? 0 : SPYX_ATA_RENT_LAMPORTS;
    const netRentLamports = reclaimedLamportsTotal - feeReserveForAll - targetAtaReserve;

    if (netRentLamports >= MIN_RENT_BUY_LAMPORTS) {
      if (jupiterCallCount > 0) {
        await sleep(jupiterMinSpacingMs);
      }

      try {
        const jupiterResp = await buildJupiterSwap({
          taker: plan.walletAddress,
          inputMint: NATIVE_WSOL_MINT,
          outputMint: plan.targetMint,
          amount: String(netRentLamports),
          slippageBps: DEFAULT_SLIPPAGE_BPS,
          maxBytes: JUPITER_MAX_BYTES_BUDGET,
          maxAccounts: JUPITER_MAX_ACCOUNTS_BUDGET,
          transactionVersion: TRANSACTION_VERSION,
        });

        const priceImpactPct = parsePriceImpactPct(jupiterResp.priceImpactPct);
        if (priceImpactPct !== null && priceImpactPct > GLDX_PRICE_IMPACT_BLOCK_PCT) {
          demoted.push({
            tokenAccount: plan.walletAddress,
            mint: NATIVE_WSOL_MINT,
            symbol: 'SOL',
            reason: `Rent buy price impact (${priceImpactPct.toFixed(2)}%) exceeds ${GLDX_PRICE_IMPACT_BLOCK_PCT}% limit for ${plan.targetStock}`,
          });
        } else {
          if (
            priceImpactPct !== null &&
            priceImpactPct > GLDX_PRICE_IMPACT_WARN_PCT &&
            priceImpactPct > maxWarnPriceImpactPct
          ) {
            maxWarnPriceImpactPct = priceImpactPct;
            highPriceImpactWarning = `Quote price impact is ${priceImpactPct.toFixed(2)}% for ${plan.targetStock}.`;
          }

          const lookupTableMap = toLookupTableMap(jupiterResp.addressesByLookupTableAddress);
          let instructions = buildSwapInstructionsFromJupiter(
            jupiterResp,
            null,
            plan.walletAddress,
          );

          let simResult = await compileAndSimulate(
            rpc,
            plan.walletAddress,
            blockhashContext,
            instructions,
            lookupTableMap,
          );

          if (!simResult.simulationError) {
            const targetCu =
              simResult.unitsConsumed !== null
                ? Math.max(100_000, Math.ceil(simResult.unitsConsumed * CU_SIMULATION_BUFFER))
                : CU_PER_SWAP_AND_CLOSE;
            instructions = buildInstructionsWithAdjustedCuLimit(instructions, targetCu);
            simResult = await compileAndSimulate(
              rpc,
              plan.walletAddress,
              blockhashContext,
              instructions,
              lookupTableMap,
            );
          }

          if (simResult.simulationError) {
            demoted.push({
              tokenAccount: plan.walletAddress,
              mint: NATIVE_WSOL_MINT,
              symbol: 'SOL',
              reason: `Rent buy simulation failed: ${simResult.simulationError}`,
            });
          } else {
            const decodedSummary = verifyDecodedAndReturnSummary(
              simResult.serializedBase64,
              plan.walletAddress,
              PROGRAM_ALLOWLIST,
              knownOwnedAccounts,
              lookupTableMap,
            );

            const outRaw = BigInt(jupiterResp.outAmount);
            totalOutputRaw += outRaw;

            transactions.push({
              id: rentBuyBatch.batchId,
              index: transactions.length,
              kind: 'rent_buy',
              transactionVersion: TRANSACTION_VERSION,
              serializedBase64: simResult.serializedBase64,
              byteLength: simResult.byteLength,
              recentBlockhash: blockhashContext.blockhash,
              lastValidBlockHeight: Number(blockhashContext.lastValidBlockHeight),
              tokenAccounts: [],
              simulated: true,
              simulationUnitsConsumed: simResult.unitsConsumed,
              simulationError: null,
              estimatedOutputRaw: jupiterResp.outAmount,
              estimatedOutputUi: formatScaledUiAmount(outRaw, targetConfig.decimals, scaledUiMultiplier),
              priceImpactPct,
              decodedSummary,
            });
          }
        }
      } catch (err) {
        if (err instanceof SweepBuildError) {
          throw err;
        }
        if (err instanceof JupiterClientError && err.code === 'ALLOWLIST_VIOLATION') {
          throw new SweepBuildError('ALLOWLIST_VIOLATION', err.message, 422, false);
        }
        demoted.push({
          tokenAccount: plan.walletAddress,
          mint: NATIVE_WSOL_MINT,
          symbol: 'SOL',
          reason: err instanceof Error ? err.message : 'Rent buy swap build failed',
        });
      }
    }
  }

  if (transactions.length === 0) {
    throw new SweepBuildError(
      'ALL_ITEMS_DEMOTED',
      'No sweep transactions passed simulation; all items were demoted.',
      422,
      false,
    );
  }

  const normalizedTransactions: BuiltTransactionItem[] = transactions.map((tx, idx) => ({
    ...tx,
    index: idx,
  }));

  const kindTag = normalizedTransactions.map((tx) => tx.id).join(',');
  return {
    bundleId: `bundle_${plan.planId.replace(/^plan_/, '')}_${kindTag.length}`,
    walletAddress: plan.walletAddress,
    targetStock: plan.targetStock,
    targetMint: plan.targetMint,
    targetScaledUiMultiplier: scaledUiMultiplier,
    builtAt: new Date().toISOString(),
    transactions: normalizedTransactions,
    demoted,
    estimatedTotalOutputRaw: totalOutputRaw.toString(),
    estimatedTotalOutputUi: formatScaledUiAmount(totalOutputRaw, targetConfig.decimals, scaledUiMultiplier),
    estimatedReclaimedLamports: reclaimedLamportsTotal,
    highPriceImpactWarning,
    targetMintPaused: false,
  };
}

export function isValidCleanupProgramSet(kind: SweepBatchKind, programIds: readonly string[]): boolean {
  const allowset =
    kind === 'swap_and_close' || kind === 'rent_buy' ? PROGRAM_ALLOWLIST : CLEANUP_PROGRAM_ALLOWLIST;
  return programIds.every((id) => allowset.has(id));
}
