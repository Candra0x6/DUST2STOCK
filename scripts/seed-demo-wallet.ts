import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import {
  address,
  appendTransactionMessageInstructions,
  createKeyPairSignerFromBytes,
  createSolanaRpc,
  createTransactionMessage,
  devnet,
  generateKeyPairSigner,
  getBase64EncodedWireTransaction,
  getSignatureFromTransaction,
  lamports,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  type Address,
  type Instruction,
  type KeyPairSigner,
  type Signature,
} from '@solana/kit';
import { getCreateAccountInstruction } from '@solana-program/system';
import {
  TOKEN_PROGRAM_ADDRESS,
  findAssociatedTokenPda as findSplAssociatedTokenPda,
  getBurnCheckedInstruction as getSplBurnCheckedInstruction,
  getCloseAccountInstruction as getSplCloseAccountInstruction,
  getCreateAssociatedTokenIdempotentInstruction as getSplCreateAtaInstruction,
  getInitializeMint2Instruction as getSplInitializeMint2Instruction,
  getMintSize as getSplMintSize,
  getMintToCheckedInstruction as getSplMintToCheckedInstruction,
} from '@solana-program/token';
import {
  TOKEN_2022_PROGRAM_ADDRESS,
  extension,
  findAssociatedTokenPda as findToken2022AssociatedTokenPda,
  getBurnCheckedInstruction as getToken2022BurnCheckedInstruction,
  getCloseAccountInstruction as getToken2022CloseAccountInstruction,
  getCreateAssociatedTokenIdempotentInstruction as getToken2022CreateAtaInstruction,
  getInitializeMetadataPointerInstruction,
  getInitializeMint2Instruction as getToken2022InitializeMint2Instruction,
  getInitializeMintCloseAuthorityInstruction,
  getInitializeTokenMetadataInstruction,
  getMintSize as getToken2022MintSize,
  getMintToCheckedInstruction as getToken2022MintToCheckedInstruction,
} from '@solana-program/token-2022';
import { z } from 'zod';

type DemoTokenProgram = 'spl-token' | 'token-2022';
type Token2022Variant = 'metadata_only' | 'metadata_and_close_authority';

interface DemoTokenSpec {
  name: string;
  symbol: string;
  program: DemoTokenProgram;
  decimals: number;
  amountRaw: bigint;
  token2022Variant?: Token2022Variant;
}

interface SeededTokenRecord {
  name: string;
  symbol: string;
  program: DemoTokenProgram;
  programId: string;
  extensions: string[];
  mint: string;
  tokenAccount: string;
  decimals: number;
  amountRaw: string;
  signature: string;
}

interface SeedManifest {
  version: 1;
  cluster: 'localnet' | 'mainnet-beta';
  walletAddress: string;
  createdAt: string;
  tokens: Array<{
    name: string;
    symbol: string;
    program: DemoTokenProgram;
    programId: string;
    extensions: string[];
    mint: string;
    tokenAccount: string;
    decimals: number;
    amountRaw: string;
  }>;
}

interface ParsedCliArgs {
  target: 'local' | 'mainnet';
  mode: 'roundtrip' | 'seed' | 'reset';
  keypairPath: string | null;
  confirmMainnet: boolean;
  manifestPath: string;
  keepManifest: boolean;
  count: number;
  rpcUrl: string;
  help: boolean;
}

interface CostEstimate {
  tokenCount: number;
  splTokenCount: number;
  token2022Count: number;
  mintRentLamports: number;
  ataRentLamports: number;
  estimatedFeesLamports: number;
  totalEstimatedLamports: number;
  totalEstimatedSol: string;
  reclaimableAtaRentSol: string;
}

interface OnChainTokenAccountEntry {
  tokenAccount: string;
  mint: string;
  program: DemoTokenProgram;
  amountRaw: bigint;
  decimals: number;
  lamports: bigint;
}

const LOCAL_DEFAULT_RPC = 'http://127.0.0.1:8899';
const MAINNET_DEFAULT_RPC = 'https://api.mainnet-beta.solana.com';
const DEFAULT_MAINNET_MANIFEST = '.scratch/seed-manifest.json';
const DEFAULT_LOCAL_MANIFEST = '/tmp/dust2stock-local-seed-manifest.json';
const LAMPORTS_PER_SOL = 1_000_000_000;
const BASE_TX_FEE_LAMPORTS = 5_000n;
const RESET_MAX_PAIRS_PER_TX = 8;
const SPL_ATA_BYTES = 165n;
const TOKEN_2022_ATA_BYTES = 170n;

const DEMO_SPL_SPECS: readonly DemoTokenSpec[] = [
  {
    name: 'Bagholder Soup',
    symbol: 'BSOUP',
    program: 'spl-token',
    decimals: 6,
    amountRaw: 420_000_000n,
  },
  {
    name: 'Paper Hands Club',
    symbol: 'PAPER',
    program: 'spl-token',
    decimals: 6,
    amountRaw: 69_000_000n,
  },
  {
    name: 'Exit Liquidity Voucher',
    symbol: 'EXITL',
    program: 'spl-token',
    decimals: 6,
    amountRaw: 1_337_000_000n,
  },
  {
    name: 'Dead Cat Bounce',
    symbol: 'DCATB',
    program: 'spl-token',
    decimals: 9,
    amountRaw: 888_000_000_000n,
  },
  {
    name: 'Zero Volume Legend',
    symbol: 'ZVOL',
    program: 'spl-token',
    decimals: 6,
    amountRaw: 100_000_000_000n,
  },
  {
    name: 'Abandoned Dev Token',
    symbol: 'ABNDN',
    program: 'spl-token',
    decimals: 6,
    amountRaw: 500_000_000n,
  },
  {
    name: 'Rug Pull Receipt',
    symbol: 'RUGR',
    program: 'spl-token',
    decimals: 6,
    amountRaw: 999_000_000n,
  },
  {
    name: 'Hopium Reserve Note',
    symbol: 'HOPI',
    program: 'spl-token',
    decimals: 6,
    amountRaw: 777_000_000n,
  },
  {
    name: 'Unverified Airdrop Dust',
    symbol: 'ADUST',
    program: 'spl-token',
    decimals: 9,
    amountRaw: 250_000_000_000n,
  },
  {
    name: 'Diamond Dust Forever',
    symbol: 'DDUST',
    program: 'spl-token',
    decimals: 6,
    amountRaw: 314_159_000n,
  },
];

const DEMO_TOKEN_2022_SPECS: readonly DemoTokenSpec[] = [
  {
    name: 'Token22 Ghost Coupon',
    symbol: 'GHOST',
    program: 'token-2022',
    decimals: 6,
    amountRaw: 404_000_000n,
    token2022Variant: 'metadata_only',
  },
  {
    name: 'Closeable Zombie Chip',
    symbol: 'ZOMBIE',
    program: 'token-2022',
    decimals: 6,
    amountRaw: 666_000_000n,
    token2022Variant: 'metadata_and_close_authority',
  },
];

const SeedManifestSchema = z.object({
  version: z.literal(1),
  cluster: z.enum(['localnet', 'mainnet-beta']),
  walletAddress: z.string().min(32),
  createdAt: z.string().min(1),
  tokens: z.array(
    z.object({
      name: z.string().min(1),
      symbol: z.string().min(1),
      program: z.enum(['spl-token', 'token-2022']),
      programId: z.string().min(32),
      extensions: z.array(z.string()),
      mint: z.string().min(32),
      tokenAccount: z.string().min(32),
      decimals: z.number().int().min(0).max(18),
      amountRaw: z.string().regex(/^\d+$/),
    }),
  ),
});

const KeypairFileSchema = z.array(z.number().int().min(0).max(255)).length(64);

const ParsedTokenAccountInfoSchema = z.object({
  mint: z.string(),
  tokenAmount: z.object({
    amount: z.string().regex(/^\d+$/),
    decimals: z.number().int().min(0).max(18),
  }),
});

function formatSol(valueLamports: bigint): string {
  return (Number(valueLamports) / LAMPORTS_PER_SOL).toFixed(6);
}

function selectTokenSpecs(count: number): DemoTokenSpec[] {
  const clamped = Math.max(1, Math.min(12, count));
  if (clamped === 1) {
    return [DEMO_SPL_SPECS[0]];
  }
  if (clamped === 2) {
    return [DEMO_SPL_SPECS[0], DEMO_TOKEN_2022_SPECS[0]];
  }
  const splCount = Math.min(DEMO_SPL_SPECS.length, clamped - DEMO_TOKEN_2022_SPECS.length);
  return [
    ...DEMO_SPL_SPECS.slice(0, splCount),
    ...DEMO_TOKEN_2022_SPECS,
  ];
}

function printUsage(): void {
  const lines = [
    'Dust2Stock Demo Wallet Seeding & Reset Script',
    '',
    'Usage:',
    '  pnpm exec tsx scripts/seed-demo-wallet.ts --local [--count 1..12]',
    '  pnpm exec tsx scripts/seed-demo-wallet.ts --mainnet --keypair <path> [--count 1..12] [--confirm-mainnet]',
    '  pnpm exec tsx scripts/seed-demo-wallet.ts --reset --mainnet --keypair <path> --manifest <path> --confirm-mainnet',
    '',
    'Flags:',
    '  --local             Run ephemeral seed + verify + reset + verify dry-run against local Surfpool (default)',
    '  --mainnet           Target Solana mainnet-beta (requires --keypair and --confirm-mainnet to execute)',
    '  --seed-only         With --local, run seed + verify only without running reset',
    '  --reset             Burn and close seeded token accounts listed in --manifest',
    '  --keypair <path>    Path to throwaway Solana CLI 64-byte JSON keypair file (never reads .env*)',
    '  --confirm-mainnet   Explicit confirmation required before sending any mainnet transaction',
    '  --manifest <path>   Public-only JSON manifest path (default: .scratch/seed-manifest.json on mainnet)',
    '  --keep-manifest     Keep temporary manifest file after --local roundtrip',
    '  --count <1..12>     Number of worthless tokens to seed (default: 12 = 10 SPL + 2 Token-2022)',
    '  --rpc-url <url>     Custom RPC URL (defaults to http://127.0.0.1:8899 on --local, env SOLANA_RPC_URL on --mainnet)',
    '  --help              Show this help text',
  ];
  console.log(lines.join('\n'));
}

function parseCliArgs(argv: string[]): ParsedCliArgs {
  let target: 'local' | 'mainnet' = 'local';
  let sawLocal = false;
  let sawMainnet = false;
  let resetFlag = false;
  let seedOnlyFlag = false;
  let keypairPath: string | null = null;
  let confirmMainnet = false;
  let manifestPathArg: string | null = null;
  let keepManifest = false;
  let count = 12;
  let rpcUrlArg: string | null = null;
  let help = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      help = true;
    } else if (arg === '--local') {
      sawLocal = true;
      target = 'local';
    } else if (arg === '--mainnet') {
      sawMainnet = true;
      target = 'mainnet';
    } else if (arg === '--reset') {
      resetFlag = true;
    } else if (arg === '--seed-only') {
      seedOnlyFlag = true;
    } else if (arg === '--confirm-mainnet') {
      confirmMainnet = true;
    } else if (arg === '--keep-manifest') {
      keepManifest = true;
    } else if (arg === '--keypair') {
      const value = argv[i + 1];
      if (!value || value.startsWith('--')) {
        throw new Error('--keypair requires a file path argument.');
      }
      keypairPath = value;
      i += 1;
    } else if (arg === '--manifest') {
      const value = argv[i + 1];
      if (!value || value.startsWith('--')) {
        throw new Error('--manifest requires a file path argument.');
      }
      manifestPathArg = value;
      i += 1;
    } else if (arg === '--count') {
      const value = argv[i + 1];
      const parsed = value ? Number.parseInt(value, 10) : Number.NaN;
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 12) {
        throw new Error('--count must be an integer between 1 and 12.');
      }
      count = parsed;
      i += 1;
    } else if (arg === '--rpc-url') {
      const value = argv[i + 1];
      if (!value || value.startsWith('--')) {
        throw new Error('--rpc-url requires a URL argument.');
      }
      rpcUrlArg = value;
      i += 1;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (sawLocal && sawMainnet) {
    throw new Error('Specify only one of --local or --mainnet.');
  }

  const mode: ParsedCliArgs['mode'] = resetFlag
    ? 'reset'
    : target === 'local' && !seedOnlyFlag
      ? 'roundtrip'
      : 'seed';

  const manifestPath =
    manifestPathArg ??
    (target === 'mainnet' ? DEFAULT_MAINNET_MANIFEST : DEFAULT_LOCAL_MANIFEST);

  const envRpcUrl = target === 'mainnet' ? process.env.SOLANA_RPC_URL?.trim() : undefined;
  const rpcUrl =
    rpcUrlArg ??
    (target === 'local'
      ? LOCAL_DEFAULT_RPC
      : envRpcUrl && envRpcUrl.length > 0
        ? envRpcUrl
        : MAINNET_DEFAULT_RPC);

  return {
    target,
    mode,
    keypairPath,
    confirmMainnet,
    manifestPath: resolve(manifestPath),
    keepManifest,
    count,
    rpcUrl,
    help,
  };
}

async function loadKeypairFromFile(filePath: string): Promise<KeyPairSigner> {
  const resolvedPath = resolve(filePath);
  const raw = await readFile(resolvedPath, 'utf8');
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(raw);
  } catch {
    throw new Error('Keypair file must be valid JSON containing a 64-byte array.');
  }
  const validated = KeypairFileSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new Error('Keypair file must be a 64-byte Solana CLI keypair JSON array.');
  }
  return createKeyPairSignerFromBytes(new Uint8Array(validated.data));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolvePromise) => {
    setTimeout(resolvePromise, ms);
  });
}

async function waitForSignatureConfirmation(
  rpc: ReturnType<typeof createSolanaRpc>,
  signature: Signature,
): Promise<void> {
  const maxAttempts = 45;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const response = await rpc
      .getSignatureStatuses([signature], { searchTransactionHistory: true })
      .send();
    const status = response.value[0];
    if (status) {
      if (status.err) {
        const errText = JSON.stringify(status.err, (_k, v) =>
          typeof v === 'bigint' ? v.toString() : v,
        );
        throw new Error(`Transaction ${signature} failed on-chain: ${errText}`);
      }
      if (
        status.confirmationStatus === 'confirmed' ||
        status.confirmationStatus === 'finalized'
      ) {
        return;
      }
    }
    await sleep(400);
  }
  throw new Error(`Timed out waiting for confirmation of signature ${signature}.`);
}

async function sendAndConfirmInstructions(
  rpc: ReturnType<typeof createSolanaRpc>,
  payer: KeyPairSigner,
  instructions: readonly Instruction[],
): Promise<Signature> {
  const { value: latestBlockhash } = await rpc
    .getLatestBlockhash({ commitment: 'confirmed' })
    .send();

  const txMessage = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(payer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(latestBlockhash, m),
    (m) => appendTransactionMessageInstructions(instructions, m),
  );

  const signedTx = await signTransactionMessageWithSigners(txMessage);
  const signature = getSignatureFromTransaction(signedTx);
  const encodedWire = getBase64EncodedWireTransaction(signedTx);

  await rpc
    .sendTransaction(encodedWire, {
      encoding: 'base64',
      preflightCommitment: 'confirmed',
    })
    .send();

  await waitForSignatureConfirmation(rpc, signature);
  return signature;
}

async function requestLocalAirdrop(
  rpcUrl: string,
  rpc: ReturnType<typeof createSolanaRpc>,
  recipient: Address,
  amountLamports: bigint,
): Promise<void> {
  const localAirdropRpc = createSolanaRpc(devnet(rpcUrl));
  const sig = await localAirdropRpc
    .requestAirdrop(recipient, lamports(amountLamports), { commitment: 'confirmed' })
    .send();
  await waitForSignatureConfirmation(rpc, sig);
}

function getToken2022MintSpaceAndRentSpace(
  spec: DemoTokenSpec,
  mintAddress: Address,
  authorityAddress: Address,
): {
  initialSpace: bigint;
  rentSpace: bigint;
  extensions: string[];
} {
  const metadataPointerExt = extension('MetadataPointer', {
    authority: authorityAddress,
    metadataAddress: mintAddress,
  });
  const tokenMetadataExt = extension('TokenMetadata', {
    updateAuthority: authorityAddress,
    mint: mintAddress,
    name: spec.name,
    symbol: spec.symbol,
    uri: '',
    additionalMetadata: new Map<string, string>(),
  });

  if (spec.token2022Variant === 'metadata_and_close_authority') {
    const closeAuthorityExt = extension('MintCloseAuthority', {
      closeAuthority: authorityAddress,
    });
    return {
      initialSpace: BigInt(getToken2022MintSize([metadataPointerExt, closeAuthorityExt])),
      rentSpace: BigInt(
        getToken2022MintSize([metadataPointerExt, closeAuthorityExt, tokenMetadataExt]),
      ),
      extensions: ['metadataPointer', 'mintCloseAuthority', 'tokenMetadata'],
    };
  }

  return {
    initialSpace: BigInt(getToken2022MintSize([metadataPointerExt])),
    rentSpace: BigInt(getToken2022MintSize([metadataPointerExt, tokenMetadataExt])),
    extensions: ['metadataPointer', 'tokenMetadata'],
  };
}

async function estimateSeedingCost(
  rpc: ReturnType<typeof createSolanaRpc>,
  specs: readonly DemoTokenSpec[],
  walletAddress: Address,
): Promise<CostEstimate> {
  const splMintSpace = BigInt(getSplMintSize());
  const [splMintRent, splAtaRent, token2022AtaRent] = await Promise.all([
    rpc.getMinimumBalanceForRentExemption(splMintSpace).send(),
    rpc.getMinimumBalanceForRentExemption(SPL_ATA_BYTES).send(),
    rpc.getMinimumBalanceForRentExemption(TOKEN_2022_ATA_BYTES).send(),
  ]);

  let mintRentTotal = 0n;
  let ataRentTotal = 0n;
  let splTokenCount = 0;
  let token2022Count = 0;

  for (const spec of specs) {
    if (spec.program === 'spl-token') {
      splTokenCount += 1;
      mintRentTotal += BigInt(splMintRent);
      ataRentTotal += BigInt(splAtaRent);
    } else {
      token2022Count += 1;
      const sizing = getToken2022MintSpaceAndRentSpace(spec, walletAddress, walletAddress);
      const token2022MintRent = await rpc
        .getMinimumBalanceForRentExemption(sizing.rentSpace)
        .send();
      mintRentTotal += BigInt(token2022MintRent);
      ataRentTotal += BigInt(token2022AtaRent);
    }
  }

  const estimatedFees = BigInt(specs.length) * BASE_TX_FEE_LAMPORTS * 2n;
  const totalEstimated = mintRentTotal + ataRentTotal + estimatedFees;

  return {
    tokenCount: specs.length,
    splTokenCount,
    token2022Count,
    mintRentLamports: Number(mintRentTotal),
    ataRentLamports: Number(ataRentTotal),
    estimatedFeesLamports: Number(estimatedFees),
    totalEstimatedLamports: Number(totalEstimated),
    totalEstimatedSol: formatSol(totalEstimated),
    reclaimableAtaRentSol: formatSol(ataRentTotal),
  };
}

async function seedSingleSplToken(
  rpc: ReturnType<typeof createSolanaRpc>,
  payer: KeyPairSigner,
  spec: DemoTokenSpec,
): Promise<SeededTokenRecord> {
  const mintSigner = await generateKeyPairSigner();
  const mintSpace = BigInt(getSplMintSize());
  const mintRent = await rpc.getMinimumBalanceForRentExemption(mintSpace).send();
  const [ataAddress] = await findSplAssociatedTokenPda({
    owner: payer.address,
    tokenProgram: TOKEN_PROGRAM_ADDRESS,
    mint: mintSigner.address,
  });

  const instructions: Instruction[] = [
    getCreateAccountInstruction({
      payer,
      newAccount: mintSigner,
      lamports: mintRent,
      space: mintSpace,
      programAddress: TOKEN_PROGRAM_ADDRESS,
    }),
    getSplInitializeMint2Instruction({
      mint: mintSigner.address,
      decimals: spec.decimals,
      mintAuthority: payer.address,
      freezeAuthority: null,
    }),
    getSplCreateAtaInstruction({
      payer,
      ata: ataAddress,
      owner: payer.address,
      mint: mintSigner.address,
      tokenProgram: TOKEN_PROGRAM_ADDRESS,
    }),
    getSplMintToCheckedInstruction({
      mint: mintSigner.address,
      token: ataAddress,
      mintAuthority: payer,
      amount: spec.amountRaw,
      decimals: spec.decimals,
    }),
  ];

  const signature = await sendAndConfirmInstructions(rpc, payer, instructions);

  return {
    name: spec.name,
    symbol: spec.symbol,
    program: 'spl-token',
    programId: TOKEN_PROGRAM_ADDRESS,
    extensions: [],
    mint: mintSigner.address,
    tokenAccount: ataAddress,
    decimals: spec.decimals,
    amountRaw: spec.amountRaw.toString(),
    signature,
  };
}

async function seedSingleToken2022(
  rpc: ReturnType<typeof createSolanaRpc>,
  payer: KeyPairSigner,
  spec: DemoTokenSpec,
): Promise<SeededTokenRecord> {
  const mintSigner = await generateKeyPairSigner();
  const sizing = getToken2022MintSpaceAndRentSpace(
    spec,
    mintSigner.address,
    payer.address,
  );
  const mintRent = await rpc.getMinimumBalanceForRentExemption(sizing.rentSpace).send();
  const [ataAddress] = await findToken2022AssociatedTokenPda({
    owner: payer.address,
    tokenProgram: TOKEN_2022_PROGRAM_ADDRESS,
    mint: mintSigner.address,
  });

  const instructions: Instruction[] = [
    getCreateAccountInstruction({
      payer,
      newAccount: mintSigner,
      lamports: mintRent,
      space: sizing.initialSpace,
      programAddress: TOKEN_2022_PROGRAM_ADDRESS,
    }),
    getInitializeMetadataPointerInstruction({
      mint: mintSigner.address,
      authority: payer.address,
      metadataAddress: mintSigner.address,
    }),
  ];

  if (spec.token2022Variant === 'metadata_and_close_authority') {
    instructions.push(
      getInitializeMintCloseAuthorityInstruction({
        mint: mintSigner.address,
        closeAuthority: payer.address,
      }),
    );
  }

  instructions.push(
    getToken2022InitializeMint2Instruction({
      mint: mintSigner.address,
      decimals: spec.decimals,
      mintAuthority: payer.address,
      freezeAuthority: null,
    }),
    getInitializeTokenMetadataInstruction({
      metadata: mintSigner.address,
      updateAuthority: payer.address,
      mint: mintSigner.address,
      mintAuthority: payer,
      name: spec.name,
      symbol: spec.symbol,
      uri: '',
    }),
    getToken2022CreateAtaInstruction({
      payer,
      ata: ataAddress,
      owner: payer.address,
      mint: mintSigner.address,
      tokenProgram: TOKEN_2022_PROGRAM_ADDRESS,
    }),
    getToken2022MintToCheckedInstruction({
      mint: mintSigner.address,
      token: ataAddress,
      mintAuthority: payer,
      amount: spec.amountRaw,
      decimals: spec.decimals,
    }),
  );

  const signature = await sendAndConfirmInstructions(rpc, payer, instructions);

  return {
    name: spec.name,
    symbol: spec.symbol,
    program: 'token-2022',
    programId: TOKEN_2022_PROGRAM_ADDRESS,
    extensions: sizing.extensions,
    mint: mintSigner.address,
    tokenAccount: ataAddress,
    decimals: spec.decimals,
    amountRaw: spec.amountRaw.toString(),
    signature,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function fetchOwnedSeededAccounts(
  rpc: ReturnType<typeof createSolanaRpc>,
  owner: Address,
  targetMints: ReadonlySet<string>,
): Promise<OnChainTokenAccountEntry[]> {
  const [splRes, token2022Res] = await Promise.all([
    rpc
      .getTokenAccountsByOwner(
        owner,
        { programId: TOKEN_PROGRAM_ADDRESS },
        { encoding: 'jsonParsed', commitment: 'confirmed' },
      )
      .send(),
    rpc
      .getTokenAccountsByOwner(
        owner,
        { programId: TOKEN_2022_PROGRAM_ADDRESS },
        { encoding: 'jsonParsed', commitment: 'confirmed' },
      )
      .send(),
  ]);

  const entries: OnChainTokenAccountEntry[] = [];

  const collect = (
    items: readonly { pubkey: Address; account: { lamports: bigint; data: unknown } }[],
    program: DemoTokenProgram,
  ) => {
    for (const item of items) {
      const data = item.account.data;
      if (!isRecord(data) || !('parsed' in data)) {
        continue;
      }
      const parsed = data.parsed;
      if (!isRecord(parsed) || parsed.type !== 'account') {
        continue;
      }
      const info = ParsedTokenAccountInfoSchema.safeParse(parsed.info);
      if (!info.success) {
        continue;
      }
      if (!targetMints.has(info.data.mint)) {
        continue;
      }
      entries.push({
        tokenAccount: item.pubkey,
        mint: info.data.mint,
        program,
        amountRaw: BigInt(info.data.tokenAmount.amount),
        decimals: info.data.tokenAmount.decimals,
        lamports: BigInt(item.account.lamports),
      });
    }
  };

  collect(splRes.value, 'spl-token');
  collect(token2022Res.value, 'token-2022');
  return entries;
}

async function writePublicManifest(
  manifestPath: string,
  manifest: SeedManifest,
): Promise<void> {
  await mkdir(dirname(manifestPath), { recursive: true });
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
}

async function readPublicManifest(manifestPath: string): Promise<SeedManifest> {
  const raw = await readFile(manifestPath, 'utf8');
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(raw);
  } catch {
    throw new Error(`Manifest at ${manifestPath} is not valid JSON.`);
  }
  const validated = SeedManifestSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new Error(`Manifest at ${manifestPath} failed schema validation.`);
  }
  return validated.data;
}

async function runSeed(
  rpc: ReturnType<typeof createSolanaRpc>,
  payer: KeyPairSigner,
  cluster: 'localnet' | 'mainnet-beta',
  specs: readonly DemoTokenSpec[],
  manifestPath: string,
): Promise<{
  tokens: SeededTokenRecord[];
  signatures: string[];
  solSpentLamports: number;
  solSpent: string;
  manifestPath: string;
}> {
  const balanceBefore = BigInt(
    (await rpc.getBalance(payer.address, { commitment: 'confirmed' }).send()).value,
  );

  const tokens: SeededTokenRecord[] = [];
  for (const spec of specs) {
    const record =
      spec.program === 'spl-token'
        ? await seedSingleSplToken(rpc, payer, spec)
        : await seedSingleToken2022(rpc, payer, spec);
    tokens.push(record);
  }

  const balanceAfter = BigInt(
    (await rpc.getBalance(payer.address, { commitment: 'confirmed' }).send()).value,
  );
  const spentLamports = balanceBefore > balanceAfter ? balanceBefore - balanceAfter : 0n;

  const manifest: SeedManifest = {
    version: 1,
    cluster,
    walletAddress: payer.address,
    createdAt: new Date().toISOString(),
    tokens: tokens.map((token) => ({
      name: token.name,
      symbol: token.symbol,
      program: token.program,
      programId: token.programId,
      extensions: token.extensions,
      mint: token.mint,
      tokenAccount: token.tokenAccount,
      decimals: token.decimals,
      amountRaw: token.amountRaw,
    })),
  };

  await writePublicManifest(manifestPath, manifest);

  return {
    tokens,
    signatures: tokens.map((t) => t.signature),
    solSpentLamports: Number(spentLamports),
    solSpent: formatSol(spentLamports),
    manifestPath,
  };
}

async function runReset(
  rpc: ReturnType<typeof createSolanaRpc>,
  payer: KeyPairSigner,
  manifest: SeedManifest,
): Promise<{
  closedAccountCount: number;
  burnedAccountCount: number;
  signatures: string[];
  netLamportsReclaimed: number;
  netSolReclaimed: string;
  remainingAccountCount: number;
}> {
  const targetMints = new Set(manifest.tokens.map((t) => t.mint));
  const openAccounts = await fetchOwnedSeededAccounts(rpc, payer.address, targetMints);

  if (openAccounts.length === 0) {
    return {
      closedAccountCount: 0,
      burnedAccountCount: 0,
      signatures: [],
      netLamportsReclaimed: 0,
      netSolReclaimed: '0.000000',
      remainingAccountCount: 0,
    };
  }

  const balanceBefore = BigInt(
    (await rpc.getBalance(payer.address, { commitment: 'confirmed' }).send()).value,
  );

  const signatures: string[] = [];
  let burnedAccountCount = 0;

  for (let i = 0; i < openAccounts.length; i += RESET_MAX_PAIRS_PER_TX) {
    const batch = openAccounts.slice(i, i + RESET_MAX_PAIRS_PER_TX);
    const instructions: Instruction[] = [];

    for (const account of batch) {
      const accountAddr = address(account.tokenAccount);
      const mintAddr = address(account.mint);

      if (account.amountRaw > 0n) {
        burnedAccountCount += 1;
        if (account.program === 'spl-token') {
          instructions.push(
            getSplBurnCheckedInstruction({
              account: accountAddr,
              mint: mintAddr,
              authority: payer,
              amount: account.amountRaw,
              decimals: account.decimals,
            }),
          );
        } else {
          instructions.push(
            getToken2022BurnCheckedInstruction({
              account: accountAddr,
              mint: mintAddr,
              authority: payer,
              amount: account.amountRaw,
              decimals: account.decimals,
            }),
          );
        }
      }

      if (account.program === 'spl-token') {
        instructions.push(
          getSplCloseAccountInstruction({
            account: accountAddr,
            destination: payer.address,
            owner: payer,
          }),
        );
      } else {
        instructions.push(
          getToken2022CloseAccountInstruction({
            account: accountAddr,
            destination: payer.address,
            owner: payer,
          }),
        );
      }
    }

    const sig = await sendAndConfirmInstructions(rpc, payer, instructions);
    signatures.push(sig);
  }

  const balanceAfter = BigInt(
    (await rpc.getBalance(payer.address, { commitment: 'confirmed' }).send()).value,
  );
  const netReclaimed = balanceAfter > balanceBefore ? balanceAfter - balanceBefore : 0n;
  const remaining = await fetchOwnedSeededAccounts(rpc, payer.address, targetMints);

  return {
    closedAccountCount: openAccounts.length,
    burnedAccountCount,
    signatures,
    netLamportsReclaimed: Number(netReclaimed),
    netSolReclaimed: formatSol(netReclaimed),
    remainingAccountCount: remaining.length,
  };
}

async function main(): Promise<void> {
  const args = parseCliArgs(process.argv.slice(2));
  if (args.help) {
    printUsage();
    return;
  }

  const rpc = createSolanaRpc(args.rpcUrl);

  if (args.target === 'local') {
    const payer = await generateKeyPairSigner();
    await requestLocalAirdrop(args.rpcUrl, rpc, payer.address, 2_000_000_000n);

    if (args.mode === 'reset') {
      const manifest = await readPublicManifest(args.manifestPath);
      const resetResult = await runReset(rpc, payer, manifest);
      console.log(
        JSON.stringify(
          {
            target: 'local',
            mode: 'reset',
            walletAddress: payer.address,
            manifestPath: args.manifestPath,
            reset: resetResult,
          },
          null,
          2,
        ),
      );
      return;
    }

    const specs = selectTokenSpecs(args.count);
    const estimatedCost = await estimateSeedingCost(rpc, specs, payer.address);
    const seedResult = await runSeed(rpc, payer, 'localnet', specs, args.manifestPath);

    const targetMints = new Set(seedResult.tokens.map((t) => t.mint));
    const afterSeedAccounts = await fetchOwnedSeededAccounts(rpc, payer.address, targetMints);
    const splAfterSeed = afterSeedAccounts.filter((a) => a.program === 'spl-token').length;
    const token2022AfterSeed = afterSeedAccounts.filter(
      (a) => a.program === 'token-2022',
    ).length;

    if (args.mode === 'seed') {
      console.log(
        JSON.stringify(
          {
            target: 'local',
            mode: 'seed',
            walletAddress: payer.address,
            estimatedCost,
            seed: {
              tokenCount: seedResult.tokens.length,
              splTokenCount: splAfterSeed,
              token2022Count: token2022AfterSeed,
              solSpentLamports: seedResult.solSpentLamports,
              solSpent: seedResult.solSpent,
              manifestPath: seedResult.manifestPath,
              signatures: seedResult.signatures,
              tokens: seedResult.tokens,
            },
          },
          null,
          2,
        ),
      );
      return;
    }

    const manifest = await readPublicManifest(args.manifestPath);
    const resetResult = await runReset(rpc, payer, manifest);

    if (!args.keepManifest) {
      await rm(args.manifestPath, { force: true });
    }

    const output = {
      target: 'local',
      mode: 'roundtrip',
      walletAddress: payer.address,
      estimatedCost,
      seed: {
        tokenCount: seedResult.tokens.length,
        splTokenCount: splAfterSeed,
        token2022Count: token2022AfterSeed,
        solSpentLamports: seedResult.solSpentLamports,
        solSpent: seedResult.solSpent,
        signatures: seedResult.signatures,
        tokens: seedResult.tokens,
      },
      verificationAfterSeed: {
        totalAccountsFound: afterSeedAccounts.length,
        splTokenAccounts: splAfterSeed,
        token2022Accounts: token2022AfterSeed,
        allNonZeroBalance: afterSeedAccounts.every((a) => a.amountRaw > 0n),
      },
      reset: resetResult,
      manifestCleanedUp: !args.keepManifest,
    };

    console.log(JSON.stringify(output, null, 2));

    if (
      afterSeedAccounts.length !== specs.length ||
      resetResult.remainingAccountCount !== 0
    ) {
      process.exitCode = 1;
    }
    return;
  }

  if (!args.keypairPath) {
    throw new Error('--mainnet requires --keypair <path> pointing to your throwaway wallet keypair file.');
  }

  const payer = await loadKeypairFromFile(args.keypairPath);

  if (args.mode === 'reset') {
    const manifest = await readPublicManifest(args.manifestPath);
    const targetMints = new Set(manifest.tokens.map((t) => t.mint));
    const openAccounts = await fetchOwnedSeededAccounts(rpc, payer.address, targetMints);

    if (!args.confirmMainnet) {
      const reclaimable = openAccounts.reduce((acc, item) => acc + item.lamports, 0n);
      console.log(
        JSON.stringify(
          {
            target: 'mainnet-beta',
            mode: 'reset',
            executed: false,
            reason: 'Pass --confirm-mainnet to execute reset transactions on mainnet-beta.',
            walletAddress: payer.address,
            manifestPath: args.manifestPath,
            openSeededAccounts: openAccounts.length,
            estimatedReclaimableSol: formatSol(reclaimable),
          },
          null,
          2,
        ),
      );
      return;
    }

    const resetResult = await runReset(rpc, payer, manifest);
    console.log(
      JSON.stringify(
        {
          target: 'mainnet-beta',
          mode: 'reset',
          executed: true,
          walletAddress: payer.address,
          manifestPath: args.manifestPath,
          reset: resetResult,
        },
        null,
        2,
      ),
    );
    return;
  }

  const specs = selectTokenSpecs(args.count);
  const estimatedCost = await estimateSeedingCost(rpc, specs, payer.address);
  const currentBalance = BigInt(
    (await rpc.getBalance(payer.address, { commitment: 'confirmed' }).send()).value,
  );

  if (!args.confirmMainnet) {
    console.log(
      JSON.stringify(
        {
          target: 'mainnet-beta',
          mode: 'seed',
          executed: false,
          reason: 'Pass --confirm-mainnet to execute seeding transactions on mainnet-beta.',
          walletAddress: payer.address,
          currentBalanceSol: formatSol(currentBalance),
          sufficientBalance: currentBalance >= BigInt(estimatedCost.totalEstimatedLamports),
          estimatedCost,
          manifestPath: args.manifestPath,
        },
        null,
        2,
      ),
    );
    return;
  }

  if (currentBalance < BigInt(estimatedCost.totalEstimatedLamports)) {
    throw new Error(
      `Insufficient SOL balance (${formatSol(currentBalance)} SOL). Estimated cost for ${specs.length} tokens is ${estimatedCost.totalEstimatedSol} SOL. Retry with a smaller --count or fund the throwaway wallet.`,
    );
  }

  const seedResult = await runSeed(rpc, payer, 'mainnet-beta', specs, args.manifestPath);
  const targetMints = new Set(seedResult.tokens.map((t) => t.mint));
  const afterSeedAccounts = await fetchOwnedSeededAccounts(rpc, payer.address, targetMints);

  console.log(
    JSON.stringify(
      {
        target: 'mainnet-beta',
        mode: 'seed',
        executed: true,
        walletAddress: payer.address,
        estimatedCost,
        seed: {
          tokenCount: seedResult.tokens.length,
          splTokenCount: afterSeedAccounts.filter((a) => a.program === 'spl-token').length,
          token2022Count: afterSeedAccounts.filter((a) => a.program === 'token-2022').length,
          solSpentLamports: seedResult.solSpentLamports,
          solSpent: seedResult.solSpent,
          manifestPath: seedResult.manifestPath,
          signatures: seedResult.signatures,
          tokens: seedResult.tokens,
        },
      },
      null,
      2,
    ),
  );
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(JSON.stringify({ error: message }));
  process.exit(1);
});
