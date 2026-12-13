import {
  CLEANUP_MAX_PAIRS_PER_TX,
  CLOSE_ONLY_MAX_PER_TX,
  DEAD_VALUE_CEILING_USD,
  FEE_RESERVE_PER_TX_LAMPORTS,
  MIN_RENT_BUY_LAMPORTS,
  NATIVE_WSOL_MINT,
  PINNED_RWAS,
  PINNED_RWA_MINT_SET,
  POOL_RESERVE_FLOOR_USD,
  PROTECTED_VALUE_CEILING_USD,
  SPYX_ATA_RENT_LAMPORTS,
  SWAP_VALUE_FLOOR_USD,
  TARGET_STOCK_MINTS,
} from './constants';
import type {
  PlannedHolding,
  SweepBatch,
  SweepPlan,
  SweepPlanOptions,
  TargetStockSymbol,
  TokenHolding,
  WalletSnapshot,
} from './types';

function parseRawBigInt(value: string): bigint {
  try {
    return /^\d+$/.test(value) ? BigInt(value) : 0n;
  } catch {
    return 0n;
  }
}

function hashDeterministicId(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const part2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${part1}${part2}`;
}

function chunkArray<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function classifyHolding(
  holding: TokenHolding,
  targetStock: TargetStockSymbol,
  swapFloorUsd: number,
  reserveFloorUsd: number,
  valueCeilingUsd: number,
): PlannedHolding {
  const balance = parseRawBigInt(holding.balanceRaw);
  const isWsol = holding.isNativeWrappedSol || holding.mint === NATIVE_WSOL_MINT;
  const isNft = holding.isNftLike || (holding.decimals === 0 && holding.mintSupplyRaw === '1');
  const cannotClose =
    holding.isFrozen || holding.hasCustomCloseAuthority || holding.hasWithheldTransferFee;

  if (balance === 0n && !cannotClose && !PINNED_RWA_MINT_SET.has(holding.mint)) {
    return {
      holding,
      bucket: 'empty',
      action: 'close_only',
      preselected: true,
      burnable: false,
      requiresHoldToConfirm: false,
      reason: 'Zero-balance token account; closing reclaims rent.',
      estimatedRentLamports: holding.rentLamports,
      estimatedSwapValueUsd: null,
    };
  }

  if (isWsol) {
    if (cannotClose) {
      return {
        holding,
        bucket: 'unknown_protected',
        action: 'skip',
        preselected: false,
        burnable: false,
        requiresHoldToConfirm: false,
        reason: 'Wrapped SOL account is frozen or has custom close/fee restrictions.',
        estimatedRentLamports: 0,
        estimatedSwapValueUsd: null,
      };
    }
    return {
      holding,
      bucket: 'unknown_protected',
      action: 'unwrap_wsol',
      preselected: false,
      burnable: false,
      requiresHoldToConfirm: false,
      reason: 'Wrapped SOL; unwrap via closeAccount (never burned).',
      estimatedRentLamports: holding.rentLamports,
      estimatedSwapValueUsd: holding.valueUsd,
    };
  }

  if (isNft) {
    return {
      holding,
      bucket: 'unknown_protected',
      action: 'skip',
      preselected: false,
      burnable: false,
      requiresHoldToConfirm: false,
      reason: 'NFT-like single-supply token; protected from burn.',
      estimatedRentLamports: 0,
      estimatedSwapValueUsd: null,
    };
  }

  if (holding.isFrozen) {
    return {
      holding,
      bucket: 'unknown_protected',
      action: 'skip',
      preselected: false,
      burnable: false,
      requiresHoldToConfirm: false,
      reason: 'Account is frozen; cannot burn or close.',
      estimatedRentLamports: 0,
      estimatedSwapValueUsd: null,
    };
  }

  if (holding.hasPermanentDelegate) {
    return {
      holding,
      bucket: 'unknown_protected',
      action: 'skip',
      preselected: false,
      burnable: false,
      requiresHoldToConfirm: false,
      reason: 'Mint has a permanent delegate extension; protected.',
      estimatedRentLamports: 0,
      estimatedSwapValueUsd: null,
    };
  }

  if (holding.hasWithheldTransferFee) {
    return {
      holding,
      bucket: 'unknown_protected',
      action: 'skip',
      preselected: false,
      burnable: false,
      requiresHoldToConfirm: false,
      reason: 'Account holds withheld Token-2022 transfer fees; protected.',
      estimatedRentLamports: 0,
      estimatedSwapValueUsd: null,
    };
  }

  if (holding.hasCustomCloseAuthority) {
    return {
      holding,
      bucket: 'unknown_protected',
      action: 'skip',
      preselected: false,
      burnable: false,
      requiresHoldToConfirm: false,
      reason: 'Account has a custom close authority; owner cannot close directly.',
      estimatedRentLamports: 0,
      estimatedSwapValueUsd: null,
    };
  }

  if (holding.hasTransferHook) {
    return {
      holding,
      bucket: 'unknown_protected',
      action: 'skip',
      preselected: false,
      burnable: false,
      requiresHoldToConfirm: false,
      reason: 'Mint uses a Token-2022 transfer hook; protected.',
      estimatedRentLamports: 0,
      estimatedSwapValueUsd: null,
    };
  }

  if (PINNED_RWA_MINT_SET.has(holding.mint)) {
    return {
      holding,
      bucket: 'unknown_protected',
      action: 'skip',
      preselected: false,
      burnable: false,
      requiresHoldToConfirm: false,
      reason: 'Target xStock holding; preserved.',
      estimatedRentLamports: 0,
      estimatedSwapValueUsd: null,
    };
  }

  if (holding.valueUsd !== null && holding.valueUsd > valueCeilingUsd) {
    return {
      holding,
      bucket: 'unknown_protected',
      action: 'skip',
      preselected: false,
      burnable: false,
      requiresHoldToConfirm: false,
      reason: `Value ($${holding.valueUsd.toFixed(2)}) exceeds $${valueCeilingUsd.toFixed(2)} sweep protection ceiling.`,
      estimatedRentLamports: 0,
      estimatedSwapValueUsd: holding.valueUsd,
    };
  }

  if (
    holding.coingeckoCoinId !== null &&
    holding.priceUsd !== null &&
    holding.priceUsd > 0 &&
    ((holding.valueUsd !== null && holding.valueUsd < swapFloorUsd) ||
      holding.totalReserveInUsd === null ||
      holding.totalReserveInUsd < reserveFloorUsd)
  ) {
    const subReason =
      holding.valueUsd !== null && holding.valueUsd < swapFloorUsd
        ? `Value ($${holding.valueUsd.toFixed(4)}) is below $${swapFloorUsd.toFixed(2)} swap floor.`
        : `Pool reserve is below $${reserveFloorUsd} threshold.`;
    return {
      holding,
      bucket: 'unknown_protected',
      action: 'skip',
      preselected: false,
      burnable: false,
      requiresHoldToConfirm: false,
      reason: `Indexed asset excluded from burn: ${subReason}`,
      estimatedRentLamports: 0,
      estimatedSwapValueUsd: holding.valueUsd,
    };
  }

  if (
    balance > 0n &&
    holding.valueUsd !== null &&
    holding.valueUsd >= swapFloorUsd &&
    holding.valueUsd <= valueCeilingUsd &&
    holding.totalReserveInUsd !== null &&
    holding.totalReserveInUsd >= reserveFloorUsd
  ) {
    return {
      holding,
      bucket: 'swappable',
      action: 'swap_and_close',
      preselected: true,
      burnable: false,
      requiresHoldToConfirm: false,
      reason: `Liquid dust ($${holding.valueUsd.toFixed(2)}) with $${Math.round(holding.totalReserveInUsd).toLocaleString('en-US')} reserve; swap to ${targetStock} and close.`,
      estimatedRentLamports: holding.rentLamports,
      estimatedSwapValueUsd: holding.valueUsd,
    };
  }

  const mintSupply = holding.mintSupplyRaw !== null ? parseRawBigInt(holding.mintSupplyRaw) : null;
  const isPlainFungible = holding.decimals > 0 || (mintSupply !== null && mintSupply > 1n);
  const hasZeroOrDustPrice =
    holding.valueUsd === null
      ? holding.priceUsd === null || holding.priceUsd === 0
      : holding.valueUsd < DEAD_VALUE_CEILING_USD;
  const hasConfirmedSource =
    holding.priceSource === 'coingecko_onchain_tokens' ||
    holding.priceSource === 'geckoterminal_public';

  if (
    balance > 0n &&
    isPlainFungible &&
    hasZeroOrDustPrice &&
    holding.totalReserveInUsd === 0 &&
    holding.coingeckoCoinId === null &&
    hasConfirmedSource
  ) {
    return {
      holding,
      bucket: 'dead_confirmed',
      action: 'burn_and_close',
      preselected: true,
      burnable: true,
      requiresHoldToConfirm: true,
      reason: 'Confirmed zero-liquidity dead token; burn balance and close to reclaim rent.',
      estimatedRentLamports: holding.rentLamports,
      estimatedSwapValueUsd: null,
    };
  }

  let fallbackReason = 'Unverified token metadata; protected from burn.';
  if (holding.totalReserveInUsd === null || holding.priceSource === 'none') {
    fallbackReason = 'Market reserve unverified; protected from burn.';
  } else if (holding.totalReserveInUsd > 0 && holding.totalReserveInUsd < reserveFloorUsd) {
    fallbackReason = `Thin pool reserve ($${holding.totalReserveInUsd.toFixed(2)}) below $${reserveFloorUsd} floor; protected from burn.`;
  } else if (!isPlainFungible) {
    fallbackReason = 'Zero-decimal token without confirmed fungible supply; protected from burn.';
  } else if (holding.valueUsd !== null && holding.valueUsd < swapFloorUsd) {
    fallbackReason = `Value ($${holding.valueUsd.toFixed(4)}) below $${swapFloorUsd.toFixed(2)} swap floor; protected from burn.`;
  }

  return {
    holding,
    bucket: 'unknown_protected',
    action: 'skip',
    preselected: false,
    burnable: false,
    requiresHoldToConfirm: false,
    reason: fallbackReason,
    estimatedRentLamports: 0,
    estimatedSwapValueUsd: holding.valueUsd,
  };
}

export function planSweep(
  snapshot: WalletSnapshot,
  options?: SweepPlanOptions,
  createdAt?: string,
): SweepPlan {
  const targetStock: TargetStockSymbol = options?.targetStock ?? 'SPYx';
  const targetMint = PINNED_RWAS[targetStock]?.mint ?? TARGET_STOCK_MINTS.SPYx;
  const swapFloorUsd = options?.swapFloorUsd ?? SWAP_VALUE_FLOOR_USD;
  const reserveFloorUsd = options?.reserveFloorUsd ?? POOL_RESERVE_FLOOR_USD;
  const valueCeilingUsd = options?.valueCeilingUsd ?? PROTECTED_VALUE_CEILING_USD;
  const reclaimRentIntoTarget = options?.reclaimRentIntoTarget ?? true;
  const requestedBatchSize = options?.cleanupBatchSize ?? CLEANUP_MAX_PAIRS_PER_TX;
  const cleanupBatchSize = Math.max(1, Math.min(CLEANUP_MAX_PAIRS_PER_TX, requestedBatchSize));
  const feeReservePerTx = options?.feeReserveLamports ?? FEE_RESERVE_PER_TX_LAMPORTS;
  const planTimestamp = createdAt ?? snapshot.scannedAt;

  const items = snapshot.holdings.map((holding) =>
    classifyHolding(holding, targetStock, swapFloorUsd, reserveFloorUsd, valueCeilingUsd),
  );

  const swappable = items.filter((item) => item.bucket === 'swappable');
  const deadConfirmed = items.filter((item) => item.bucket === 'dead_confirmed');
  const unknownProtected = items.filter((item) => item.bucket === 'unknown_protected');
  const empty = items.filter((item) => item.bucket === 'empty');

  const selectionSet =
    options?.selectedTokenAccounts !== undefined
      ? new Set(options.selectedTokenAccounts)
      : null;

  const selectedItems = items.filter((item) => {
    if (item.action === 'skip') {
      return false;
    }
    if (selectionSet !== null) {
      return selectionSet.has(item.holding.tokenAccount);
    }
    return item.preselected;
  });

  const selectedBurnItems = selectedItems.filter(
    (item) =>
      item.action === 'burn_and_close' &&
      item.burnable &&
      item.bucket === 'dead_confirmed',
  );
  const selectedCloseOnlyItems = selectedItems.filter((item) => item.action === 'close_only');
  const selectedUnwrapItems = selectedItems.filter((item) => item.action === 'unwrap_wsol');
  const selectedSwapItems = selectedItems.filter((item) => item.action === 'swap_and_close');

  const batches: SweepBatch[] = [];

  const burnChunks = chunkArray(selectedBurnItems, cleanupBatchSize);
  burnChunks.forEach((chunk, idx) => {
    const reclaimed = chunk.reduce((sum, item) => sum + item.holding.rentLamports, 0);
    batches.push({
      batchId: `cleanup_burn_close_${idx + 1}`,
      kind: 'cleanup_burn_close',
      tokenAccounts: chunk.map((item) => item.holding.tokenAccount),
      mints: chunk.map((item) => item.holding.mint),
      estimatedReclaimedLamports: reclaimed,
      estimatedInputUsd: null,
      estimatedOutputSymbol: 'SOL',
    });
  });

  const closeChunks = chunkArray(selectedCloseOnlyItems, CLOSE_ONLY_MAX_PER_TX);
  closeChunks.forEach((chunk, idx) => {
    const reclaimed = chunk.reduce((sum, item) => sum + item.holding.rentLamports, 0);
    batches.push({
      batchId: `cleanup_close_only_${idx + 1}`,
      kind: 'cleanup_close_only',
      tokenAccounts: chunk.map((item) => item.holding.tokenAccount),
      mints: chunk.map((item) => item.holding.mint),
      estimatedReclaimedLamports: reclaimed,
      estimatedInputUsd: null,
      estimatedOutputSymbol: 'SOL',
    });
  });

  selectedUnwrapItems.forEach((item, idx) => {
    const balanceLamports = Number(parseRawBigInt(item.holding.balanceRaw));
    batches.push({
      batchId: `unwrap_wsol_${idx + 1}`,
      kind: 'unwrap_wsol',
      tokenAccounts: [item.holding.tokenAccount],
      mints: [item.holding.mint],
      estimatedReclaimedLamports: item.holding.rentLamports + balanceLamports,
      estimatedInputUsd: item.estimatedSwapValueUsd,
      estimatedOutputSymbol: 'SOL',
    });
  });

  selectedSwapItems.forEach((item, idx) => {
    batches.push({
      batchId: `swap_and_close_${idx + 1}`,
      kind: 'swap_and_close',
      tokenAccounts: [item.holding.tokenAccount],
      mints: [item.holding.mint],
      estimatedReclaimedLamports: item.holding.rentLamports,
      estimatedInputUsd: item.estimatedSwapValueUsd,
      estimatedOutputSymbol: targetStock,
    });
  });

  const estimatedReclaimedLamports = batches.reduce(
    (sum, batch) => sum + batch.estimatedReclaimedLamports,
    0,
  );

  const hasTargetAta = snapshot.holdings.some((h) => h.mint === targetMint);
  const needsTargetAtaRent =
    !hasTargetAta && (selectedSwapItems.length > 0 || reclaimRentIntoTarget);
  const estimatedTargetAtaRentLamports =
    selectedItems.length > 0 && needsTargetAtaRent ? SPYX_ATA_RENT_LAMPORTS : 0;

  const baseTxCount = batches.length;
  const potentialTotalFees = (baseTxCount + 1) * feeReservePerTx;
  const netRentCandidate =
    estimatedReclaimedLamports - potentialTotalFees - estimatedTargetAtaRentLamports;

  let estimatedNetworkFeesLamports = baseTxCount * feeReservePerTx;
  let estimatedNetRentForBuyLamports = 0;

  if (reclaimRentIntoTarget && selectedItems.length > 0 && netRentCandidate >= MIN_RENT_BUY_LAMPORTS) {
    estimatedNetworkFeesLamports = potentialTotalFees;
    estimatedNetRentForBuyLamports = netRentCandidate;
    batches.push({
      batchId: 'rent_buy_1',
      kind: 'rent_buy',
      tokenAccounts: [],
      mints: [NATIVE_WSOL_MINT],
      estimatedReclaimedLamports: netRentCandidate,
      estimatedInputUsd: null,
      estimatedOutputSymbol: targetStock,
    });
  }

  const estimatedSwapInputUsd = selectedSwapItems.reduce(
    (sum, item) => sum + (item.estimatedSwapValueUsd ?? 0),
    0,
  );

  const signatureSeed = [
    snapshot.walletAddress,
    targetStock,
    planTimestamp,
    items.length,
    reclaimRentIntoTarget ? '1' : '0',
    cleanupBatchSize,
    selectedItems.map((i) => i.holding.tokenAccount).join(','),
    batches.map((b) => b.batchId).join(','),
  ].join('|');

  return {
    planId: `plan_${hashDeterministicId(signatureSeed)}`,
    walletAddress: snapshot.walletAddress,
    targetStock,
    targetMint,
    createdAt: planTimestamp,
    items,
    buckets: {
      swappable,
      deadConfirmed,
      unknownProtected,
      empty,
    },
    batches,
    summary: {
      swappableCount: swappable.length,
      deadCount: deadConfirmed.length,
      emptyCount: empty.length,
      unknownProtectedCount: unknownProtected.length,
      selectedBurnCount: selectedBurnItems.length,
      selectedSwapCount: selectedSwapItems.length,
      selectedCloseCount: selectedItems.length,
      estimatedReclaimedLamports,
      estimatedNetworkFeesLamports,
      estimatedTargetAtaRentLamports,
      estimatedNetRentForBuyLamports,
      estimatedSwapInputUsd,
      requiresBurnHoldConfirm: selectedBurnItems.length > 0,
    },
  };
}
