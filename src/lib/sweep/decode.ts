import {
  getBase64Encoder,
  getCompiledTransactionMessageDecoder,
  getTransactionDecoder,
  type Address,
} from '@solana/kit';
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  COMPUTE_BUDGET_PROGRAM_ID,
  JUPITER_SWAP_PROGRAM_ID,
  PROGRAM_ALLOWLIST,
  PROGRAM_LABELS,
  SYSTEM_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
} from './constants';
import type {
  DecodedInstructionKind,
  DecodedInstructionSummary,
  DecodedTransactionSummary,
} from './types';

export interface DecodeTransactionOptions {
  knownOwnedAccounts?: readonly string[];
  addressesByLookupTableAddress?: Readonly<Record<string, readonly Address[]>>;
  allowedPrograms?: ReadonlySet<string>;
}

interface ResolvedAccountRef {
  address: string;
  resolved: boolean;
}

function readU32Le(bytes: Uint8Array, offset: number): number | null {
  if (offset + 4 > bytes.length) {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return view.getUint32(offset, true);
}

function readU64Le(bytes: Uint8Array, offset: number): bigint | null {
  if (offset + 8 > bytes.length) {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return view.getBigUint64(offset, true);
}

function buildDynamicAccountLookup(
  compiled: ReturnType<ReturnType<typeof getCompiledTransactionMessageDecoder>['decode']>,
  addressesByLookupTableAddress?: Readonly<Record<string, readonly Address[]>>,
): ResolvedAccountRef[] {
  if (compiled.version !== 0 || !compiled.addressTableLookups) {
    return [];
  }

  const writable: ResolvedAccountRef[] = [];
  const readonly: ResolvedAccountRef[] = [];

  for (const lookup of compiled.addressTableLookups) {
    const tableAddresses = addressesByLookupTableAddress?.[lookup.lookupTableAddress];
    for (const idx of lookup.writableIndexes) {
      const resolvedAddr = tableAddresses?.[idx];
      writable.push(
        resolvedAddr
          ? { address: resolvedAddr, resolved: true }
          : { address: `ALT:${lookup.lookupTableAddress}[${idx}]`, resolved: false },
      );
    }
    for (const idx of lookup.readonlyIndexes) {
      const resolvedAddr = tableAddresses?.[idx];
      readonly.push(
        resolvedAddr
          ? { address: resolvedAddr, resolved: true }
          : { address: `ALT:${lookup.lookupTableAddress}[${idx}]`, resolved: false },
      );
    }
  }

  return [...writable, ...readonly];
}

function formatProgramLabel(programId: string): string {
  return PROGRAM_LABELS[programId] ?? 'Unknown Program';
}

export function decodeBuiltTransaction(
  serializedBase64: string,
  expectedOwner: string,
  options?: DecodeTransactionOptions,
): DecodedTransactionSummary {
  const allowlist = options?.allowedPrograms ?? PROGRAM_ALLOWLIST;
  const violations: string[] = [];
  const programIds: string[] = [];
  const programIdSet = new Set<string>();
  const closeDestinations: string[] = [];
  const instructions: DecodedInstructionSummary[] = [];
  const ownedAccounts = new Set<string>([expectedOwner, ...(options?.knownOwnedAccounts ?? [])]);

  let compiled: ReturnType<ReturnType<typeof getCompiledTransactionMessageDecoder>['decode']>;
  try {
    const wireBytes = getBase64Encoder().encode(serializedBase64);
    const decodedTx = getTransactionDecoder().decode(wireBytes);
    compiled = getCompiledTransactionMessageDecoder().decode(decodedTx.messageBytes);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Malformed transaction bytes';
    return {
      allowed: false,
      violations: [`Failed to decode transaction: ${message}`],
      programIds: [],
      closeDestinations: [],
      instructions: [],
      humanSummary: 'Invalid transaction bytes; cannot verify.',
    };
  }

  if (compiled.version !== 0) {
    return {
      allowed: false,
      violations: [`Expected v0 transaction, got version ${String(compiled.version)}`],
      programIds: [],
      closeDestinations: [],
      instructions: [],
      humanSummary: `Unsupported transaction version ${String(compiled.version)}.`,
    };
  }

  const staticAccounts = compiled.staticAccounts;
  if (staticAccounts.length === 0 || staticAccounts[0] !== expectedOwner) {
    violations.push(
      `Fee payer (${staticAccounts[0] ?? 'none'}) does not match expected owner (${expectedOwner})`,
    );
  }

  if (compiled.instructions.length === 0) {
    violations.push('Transaction contains no instructions');
  }

  const dynamicAccounts = buildDynamicAccountLookup(
    compiled,
    options?.addressesByLookupTableAddress,
  );

  const resolveIndex = (idx: number): ResolvedAccountRef => {
    if (idx < staticAccounts.length) {
      return { address: staticAccounts[idx], resolved: true };
    }
    const dynamicIdx = idx - staticAccounts.length;
    return (
      dynamicAccounts[dynamicIdx] ?? {
        address: `UNRESOLVED_ACCOUNT[${idx}]`,
        resolved: false,
      }
    );
  };

  for (const ix of compiled.instructions) {
    const programId =
      ix.programAddressIndex < staticAccounts.length
        ? staticAccounts[ix.programAddressIndex]
        : `INVALID_PROGRAM_INDEX[${ix.programAddressIndex}]`;

    if (ix.programAddressIndex >= staticAccounts.length) {
      violations.push(`Instruction programAddressIndex ${ix.programAddressIndex} out of bounds`);
    }

    if (!programIdSet.has(programId)) {
      programIdSet.add(programId);
      programIds.push(programId);
    }

    if (!allowlist.has(programId)) {
      violations.push(`Disallowed program invoked: ${programId}`);
    }

    const accountRefs = (ix.accountIndices ?? []).map(resolveIndex);
    const data = ix.data ? new Uint8Array(ix.data) : new Uint8Array(0);
    const programLabel = formatProgramLabel(programId);

    if (programId === ASSOCIATED_TOKEN_PROGRAM_ID) {
      const discriminator = data.length === 0 ? 0 : data[0];
      if (discriminator === 0 || discriminator === 1) {
        const payer = accountRefs[0]?.address ?? null;
        const ata = accountRefs[1]?.address ?? null;
        const owner = accountRefs[2]?.address ?? null;
        const mint = accountRefs[3]?.address ?? null;

        if (!payer || payer !== expectedOwner) {
          violations.push(`create_ata payer (${payer ?? 'missing'}) does not match owner`);
        }
        if (!owner || owner !== expectedOwner) {
          violations.push(`create_ata owner (${owner ?? 'missing'}) does not match owner`);
        } else if (accountRefs[1]?.resolved && ata) {
          ownedAccounts.add(ata);
        }

        instructions.push({
          programId,
          programLabel,
          kind: 'create_ata',
          description: `Create ATA${discriminator === 1 ? ' (idempotent)' : ''} for mint ${mint ?? 'unknown'}`,
          sourceAccount: payer,
          destinationAccount: ata,
          mint,
          amountRaw: null,
        });
        continue;
      }

      violations.push(`Unexpected Associated Token instruction discriminator ${discriminator}`);
      instructions.push({
        programId,
        programLabel,
        kind: 'unknown',
        description: `Unknown Associated Token instruction (${discriminator})`,
        sourceAccount: accountRefs[0]?.address ?? null,
        destinationAccount: accountRefs[1]?.address ?? null,
        mint: null,
        amountRaw: null,
      });
      continue;
    }

    if (programId === COMPUTE_BUDGET_PROGRAM_ID) {
      const discriminator = data[0];
      let description = 'Compute budget directive';
      let amountRaw: string | null = null;
      if (discriminator === 1) {
        const bytes = readU32Le(data, 1);
        amountRaw = bytes !== null ? String(bytes) : null;
        description = `Request heap frame (${amountRaw ?? '?'} bytes)`;
      } else if (discriminator === 2) {
        const units = readU32Le(data, 1);
        amountRaw = units !== null ? String(units) : null;
        description = `Set compute unit limit (${amountRaw ?? '?'} CU)`;
      } else if (discriminator === 3) {
        const microLamports = readU64Le(data, 1);
        amountRaw = microLamports !== null ? microLamports.toString() : null;
        description = `Set priority fee (${amountRaw ?? '?'} micro-lamports/CU)`;
      } else if (discriminator === 4) {
        const limit = readU32Le(data, 1);
        amountRaw = limit !== null ? String(limit) : null;
        description = `Set loaded accounts data size limit (${amountRaw ?? '?'} bytes)`;
      } else {
        violations.push(`Unexpected Compute Budget instruction discriminator ${String(discriminator)}`);
      }
      instructions.push({
        programId,
        programLabel,
        kind: 'compute_budget',
        description,
        sourceAccount: null,
        destinationAccount: null,
        mint: null,
        amountRaw,
      });
      continue;
    }

    if (programId === SYSTEM_PROGRAM_ID) {
      const discriminator = readU32Le(data, 0);
      if (discriminator === 2) {
        const source = accountRefs[0]?.address ?? null;
        const destination = accountRefs[1]?.address ?? null;
        const lamports = readU64Le(data, 4);
        const amountRaw = lamports !== null ? lamports.toString() : null;

        if (!accountRefs[0]?.resolved || !source || source !== expectedOwner) {
          violations.push(`system_transfer source (${source ?? 'missing'}) does not match owner`);
        }
        if (!accountRefs[1]?.resolved || !destination || !ownedAccounts.has(destination)) {
          violations.push(
            `Third-party SOL transfer destination (${destination ?? 'missing'}) is not owned by user`,
          );
        }

        instructions.push({
          programId,
          programLabel,
          kind: 'system_transfer',
          description: `Transfer ${amountRaw ?? '?'} lamports to user-owned account ${destination ?? '?'}`,
          sourceAccount: source,
          destinationAccount: destination,
          mint: null,
          amountRaw,
        });
        continue;
      }

      violations.push(`Disallowed System Program instruction discriminator ${String(discriminator)}`);
      instructions.push({
        programId,
        programLabel,
        kind: 'unknown',
        description: `System Program instruction (${String(discriminator)})`,
        sourceAccount: accountRefs[0]?.address ?? null,
        destinationAccount: accountRefs[1]?.address ?? null,
        mint: null,
        amountRaw: null,
      });
      continue;
    }

    if (programId === TOKEN_PROGRAM_ID || programId === TOKEN_2022_PROGRAM_ID) {
      const discriminator = data[0];

      if (discriminator === 15) {
        const account = accountRefs[0]?.address ?? null;
        const mint = accountRefs[1]?.address ?? null;
        const authority = accountRefs[2]?.address ?? null;
        const amount = readU64Le(data, 1);
        const amountRaw = amount !== null ? amount.toString() : null;

        if (amount === null || data.length < 10) {
          violations.push('Malformed burnChecked instruction data');
        }
        if (!accountRefs[2]?.resolved || !authority || authority !== expectedOwner) {
          violations.push(`burnChecked authority (${authority ?? 'missing'}) does not match owner`);
        }

        instructions.push({
          programId,
          programLabel,
          kind: 'burn_checked',
          description: `Burn ${amountRaw ?? '?'} raw units from ${account ?? '?'}`,
          sourceAccount: account,
          destinationAccount: null,
          mint,
          amountRaw,
        });
        continue;
      }

      if (discriminator === 9) {
        const account = accountRefs[0]?.address ?? null;
        const destination = accountRefs[1]?.address ?? null;
        const owner = accountRefs[2]?.address ?? null;

        if (destination) {
          closeDestinations.push(destination);
        }

        if (!destination || destination !== expectedOwner) {
          violations.push(
            `closeAccount destination (${destination ?? 'missing'}) does not match owner (${expectedOwner})`,
          );
        }
        if (!owner || owner !== expectedOwner) {
          violations.push(
            `closeAccount owner (${owner ?? 'missing'}) does not match expectedOwner (${expectedOwner})`,
          );
        }

        instructions.push({
          programId,
          programLabel,
          kind: 'close_account',
          description: `Close token account ${account ?? '?'} and return rent to ${destination ?? '?'}`,
          sourceAccount: account,
          destinationAccount: destination,
          mint: null,
          amountRaw: null,
        });
        continue;
      }

      if (discriminator === 17) {
        const account = accountRefs[0]?.address ?? null;
        if (!accountRefs[0]?.resolved || !account || !ownedAccounts.has(account)) {
          violations.push(
            `syncNative target (${account ?? 'missing'}) is not a verified owner-owned account`,
          );
        }
        instructions.push({
          programId,
          programLabel,
          kind: 'unknown',
          description: `Sync native wrapped SOL balance on ${account ?? '?'}`,
          sourceAccount: account,
          destinationAccount: account,
          mint: null,
          amountRaw: null,
        });
        continue;
      }

      if (discriminator === 3 || discriminator === 12 || (discriminator === 26 && data[1] === 1)) {
        const destIndex = discriminator === 3 ? 1 : 2;
        const source = accountRefs[0]?.address ?? null;
        const destination = accountRefs[destIndex]?.address ?? null;
        const mint = discriminator === 3 ? null : (accountRefs[1]?.address ?? null);

        if (!accountRefs[destIndex]?.resolved || !destination || !ownedAccounts.has(destination)) {
          violations.push(
            `Unexpected top-level token transfer to third-party account (${destination ?? 'missing'})`,
          );
        }

        instructions.push({
          programId,
          programLabel,
          kind: 'unknown',
          description: `Token transfer from ${source ?? '?'} to ${destination ?? '?'}`,
          sourceAccount: source,
          destinationAccount: destination,
          mint,
          amountRaw: null,
        });
        continue;
      }

      violations.push(`Unexpected ${programLabel} instruction discriminator ${String(discriminator)}`);
      instructions.push({
        programId,
        programLabel,
        kind: 'unknown',
        description: `${programLabel} instruction (${String(discriminator)})`,
        sourceAccount: accountRefs[0]?.address ?? null,
        destinationAccount: accountRefs[1]?.address ?? null,
        mint: null,
        amountRaw: null,
      });
      continue;
    }

    if (programId === JUPITER_SWAP_PROGRAM_ID) {
      const kind: DecodedInstructionKind = 'jupiter_swap';
      const firstAccount = accountRefs[0]?.address ?? null;
      instructions.push({
        programId,
        programLabel,
        kind,
        description: 'Execute Jupiter v6 routed swap',
        sourceAccount: firstAccount,
        destinationAccount: null,
        mint: null,
        amountRaw: null,
      });
      continue;
    }

    instructions.push({
      programId,
      programLabel,
      kind: 'unknown',
      description: `Invoke ${programLabel}`,
      sourceAccount: accountRefs[0]?.address ?? null,
      destinationAccount: accountRefs[1]?.address ?? null,
      mint: null,
      amountRaw: null,
    });
  }

  const burnCount = instructions.filter((i) => i.kind === 'burn_checked').length;
  const closeCount = instructions.filter((i) => i.kind === 'close_account').length;
  const swapCount = instructions.filter((i) => i.kind === 'jupiter_swap').length;
  const ataCount = instructions.filter((i) => i.kind === 'create_ata').length;
  const solWrapCount = instructions.filter((i) => i.kind === 'system_transfer').length;

  const summaryParts: string[] = [];
  if (swapCount > 0) {
    summaryParts.push(`${swapCount} Jupiter swap`);
  }
  if (solWrapCount > 0) {
    summaryParts.push(`${solWrapCount} self-ATA SOL wrap`);
  }
  if (burnCount > 0) {
    summaryParts.push(`burn ${burnCount} token balance${burnCount === 1 ? '' : 's'}`);
  }
  if (closeCount > 0) {
    summaryParts.push(`close ${closeCount} account${closeCount === 1 ? '' : 's'} to owner`);
  }
  if (ataCount > 0) {
    summaryParts.push(`ensure ${ataCount} owner ATA${ataCount === 1 ? '' : 's'}`);
  }
  if (violations.length > 0) {
    summaryParts.push(`${violations.length} policy violation${violations.length === 1 ? '' : 's'}`);
  }

  return {
    allowed: violations.length === 0,
    violations,
    programIds,
    closeDestinations,
    instructions,
    humanSummary:
      summaryParts.length > 0
        ? summaryParts.join(', ')
        : `${instructions.length} decoded instruction(s)`,
  };
}
