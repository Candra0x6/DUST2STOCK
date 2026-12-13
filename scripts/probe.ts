import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

interface ProbeResult {
  endpoint: string;
  host: string;
  status: number;
  ok: boolean;
  rateLimitHeaders: Record<string, string>;
  body: unknown;
}

interface RpcTokenAccountItem {
  pubkey: string;
  mint: string;
  program: 'spl-token' | 'token-2022';
  programId: string;
  decimals: number;
  amountRaw: string;
  uiAmountString: string;
  state: string;
  delegate: string | null;
  closeAuthority: string | null;
  isNative: boolean;
  lamports: number;
  extensions: unknown[];
}

const SPYX_MINT = 'XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W';
const GLDX_MINT = 'Xsv9hRk1z5ystj9MhnA7Lq4vjSsLwzL2nxrwmwtD3re';
const NVDX_MINT = 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh';
const BONK_MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const WSOL_MINT = 'So11111111111111111111111111111111111111112';
const DEFAULT_MEMECOIN_WALLET = 'Bv35b964aQLuHiHHMpKxjUwQ2WMGVF4R3LpCpjeYfiLY';

const SPL_TOKEN_PROGRAM_ID = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const TOKEN_2022_PROGRAM_ID = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';

const DEMO_BASE = 'https://api.coingecko.com/api/v3';
const PRO_BASE = 'https://pro-api.coingecko.com/api/v3';
const GECKOTERMINAL_BASE = 'https://api.geckoterminal.com/api/v2';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractSafeHeaders(headers: Headers): Record<string, string> {
  const safe: Record<string, string> = {};
  headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (
      lower.includes('ratelimit') ||
      lower === 'retry-after' ||
      lower === 'content-type' ||
      lower === 'cache-control' ||
      lower === 'cf-cache-status' ||
      lower === 'date'
    ) {
      safe[lower] = value;
    }
  });
  return safe;
}

async function fetchJsonSafe(
  url: string,
  extraHeaders: Record<string, string>,
  endpointLabel: string,
): Promise<ProbeResult> {
  const parsedUrl = new URL(url);
  const response = await fetch(url, {
    method: 'GET',
    headers: {
      accept: 'application/json',
      ...extraHeaders,
    },
  });
  const text = await response.text();
  let body: unknown = text;
  try {
    body = JSON.parse(text) as unknown;
  } catch {
    body = { rawText: text.slice(0, 1000) };
  }
  return {
    endpoint: endpointLabel,
    host: parsedUrl.host,
    status: response.status,
    ok: response.ok,
    rateLimitHeaders: extractSafeHeaders(response.headers),
    body,
  };
}

async function callSolanaRpc(
  rpcUrl: string,
  method: string,
  params: unknown[],
): Promise<unknown> {
  const response = await fetch(rpcUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method,
      params,
    }),
  });
  if (!response.ok) {
    throw new Error(`RPC HTTP ${response.status} on ${method}`);
  }
  const payload = (await response.json()) as unknown;
  if (!isRecord(payload) || 'error' in payload) {
    throw new Error(`RPC error on ${method}: ${JSON.stringify(payload)}`);
  }
  return payload.result;
}

function parseTokenAccountsResult(
  result: unknown,
  program: 'spl-token' | 'token-2022',
  programId: string,
): RpcTokenAccountItem[] {
  if (!isRecord(result) || !Array.isArray(result.value)) {
    return [];
  }
  const items: RpcTokenAccountItem[] = [];
  for (const entry of result.value) {
    if (!isRecord(entry) || typeof entry.pubkey !== 'string' || !isRecord(entry.account)) {
      continue;
    }
    const lamports = typeof entry.account.lamports === 'number' ? entry.account.lamports : 0;
    const data = entry.account.data;
    if (!isRecord(data) || !isRecord(data.parsed) || !isRecord(data.parsed.info)) {
      continue;
    }
    const info = data.parsed.info;
    const tokenAmount = isRecord(info.tokenAmount) ? info.tokenAmount : {};
    const extensions = Array.isArray(info.extensions) ? info.extensions : [];
    items.push({
      pubkey: entry.pubkey,
      mint: typeof info.mint === 'string' ? info.mint : '',
      program,
      programId,
      decimals: typeof tokenAmount.decimals === 'number' ? tokenAmount.decimals : 0,
      amountRaw: typeof tokenAmount.amount === 'string' ? tokenAmount.amount : '0',
      uiAmountString:
        typeof tokenAmount.uiAmountString === 'string' ? tokenAmount.uiAmountString : '0',
      state: typeof info.state === 'string' ? info.state : 'unknown',
      delegate: typeof info.delegate === 'string' ? info.delegate : null,
      closeAuthority: typeof info.closeAuthority === 'string' ? info.closeAuthority : null,
      isNative: Boolean(info.isNative),
      lamports,
      extensions,
    });
  }
  return items;
}

async function fetchWalletTokenAccounts(
  rpcUrl: string,
  owner: string,
): Promise<RpcTokenAccountItem[]> {
  const splResult = await callSolanaRpc(rpcUrl, 'getTokenAccountsByOwner', [
    owner,
    { programId: SPL_TOKEN_PROGRAM_ID },
    { encoding: 'jsonParsed' },
  ]);
  await sleep(250);
  const t22Result = await callSolanaRpc(rpcUrl, 'getTokenAccountsByOwner', [
    owner,
    { programId: TOKEN_2022_PROGRAM_ID },
    { encoding: 'jsonParsed' },
  ]);
  return [
    ...parseTokenAccountsResult(splResult, 'spl-token', SPL_TOKEN_PROGRAM_ID),
    ...parseTokenAccountsResult(t22Result, 'token-2022', TOKEN_2022_PROGRAM_ID),
  ];
}

async function discoverMemecoinWallet(rpcUrl: string): Promise<{
  walletAddress: string;
  sourcePool: string | null;
  accounts: RpcTokenAccountItem[];
  candidatesChecked: Array<{ address: string; tokenAccountCount: number }>;
}> {
  const trending = await fetchJsonSafe(
    `${GECKOTERMINAL_BASE}/networks/solana/trending_pools?page=1`,
    {},
    'GET /networks/solana/trending_pools?page=1',
  );
  const candidateAddresses: string[] = [];
  let sourcePool: string | null = null;

  if (isRecord(trending.body) && Array.isArray(trending.body.data)) {
    for (const pool of trending.body.data.slice(0, 3)) {
      if (!isRecord(pool) || !isRecord(pool.attributes)) {
        continue;
      }
      const poolAddress =
        typeof pool.attributes.address === 'string' ? pool.attributes.address : null;
      if (!poolAddress) {
        continue;
      }
      if (!sourcePool) {
        sourcePool = poolAddress;
      }
      await sleep(400);
      const trades = await fetchJsonSafe(
        `${GECKOTERMINAL_BASE}/networks/solana/pools/${poolAddress}/trades`,
        {},
        `GET /networks/solana/pools/${poolAddress}/trades`,
      );
      if (isRecord(trades.body) && Array.isArray(trades.body.data)) {
        for (const trade of trades.body.data) {
          if (!isRecord(trade) || !isRecord(trade.attributes)) {
            continue;
          }
          const trader = trade.attributes.tx_from_address;
          if (typeof trader === 'string' && !candidateAddresses.includes(trader)) {
            candidateAddresses.push(trader);
          }
          if (candidateAddresses.length >= 8) {
            break;
          }
        }
      }
      if (candidateAddresses.length >= 8) {
        break;
      }
    }
  }

  const candidatesChecked: Array<{ address: string; tokenAccountCount: number }> = [];
  let bestAddress = '';
  let bestAccounts: RpcTokenAccountItem[] = [];

  for (const addr of candidateAddresses.slice(0, 5)) {
    try {
      const accounts = await fetchWalletTokenAccounts(rpcUrl, addr);
      candidatesChecked.push({ address: addr, tokenAccountCount: accounts.length });
      if (accounts.length > bestAccounts.length && accounts.length <= 250) {
        bestAddress = addr;
        bestAccounts = accounts;
      }
      if (accounts.length >= 15 && accounts.length <= 150) {
        break;
      }
      await sleep(300);
    } catch {
      candidatesChecked.push({ address: addr, tokenAccountCount: -1 });
    }
  }

  if (!bestAddress && candidatesChecked.length > 0) {
    const fallbackAddr = candidatesChecked[0].address;
    bestAddress = fallbackAddr;
    bestAccounts = await fetchWalletTokenAccounts(rpcUrl, fallbackAddr);
  }

  return {
    walletAddress: bestAddress,
    sourcePool,
    accounts: bestAccounts,
    candidatesChecked,
  };
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

async function writeRaw(rawDir: string, filename: string, data: unknown): Promise<void> {
  await writeFile(path.join(rawDir, filename), `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

async function main(): Promise<void> {
  const apiKey = process.env.COINGECKO_API_KEY;
  if (!apiKey) {
    throw new Error('COINGECKO_API_KEY is missing from environment');
  }
  const rpcUrl = process.env.SOLANA_RPC_URL ?? 'https://api.mainnet-beta.solana.com';
  const rpcConfigured = Boolean(process.env.SOLANA_RPC_URL);

  const rawDir = path.resolve('fixtures/raw');
  await mkdir(rawDir, { recursive: true });

  const demoPing = await fetchJsonSafe(
    `${DEMO_BASE}/ping`,
    { 'x-cg-demo-api-key': apiKey },
    'GET /ping (demo host)',
  );
  await sleep(1200);
  const proPing = await fetchJsonSafe(
    `${PRO_BASE}/ping`,
    { 'x-cg-pro-api-key': apiKey },
    'GET /ping (pro host)',
  );
  await sleep(1200);
  const demoOnchainProbe = await fetchJsonSafe(
    `${DEMO_BASE}/onchain/simple/networks/solana/token_price/${SPYX_MINT}`,
    { 'x-cg-demo-api-key': apiKey },
    'GET /onchain/simple/networks/solana/token_price/{SPYx} (demo host)',
  );
  await sleep(1200);
  const proOnchainProbe = await fetchJsonSafe(
    `${PRO_BASE}/onchain/simple/networks/solana/token_price/${SPYX_MINT}`,
    { 'x-cg-pro-api-key': apiKey },
    'GET /onchain/simple/networks/solana/token_price/{SPYx} (pro host)',
  );

  let detectedTier: 'demo' | 'paid' | 'unknown' = 'unknown';
  let activeBase = DEMO_BASE;
  let activeHeaders: Record<string, string> = { 'x-cg-demo-api-key': apiKey };

  if (proPing.ok && proOnchainProbe.ok) {
    detectedTier = 'paid';
    activeBase = PRO_BASE;
    activeHeaders = { 'x-cg-pro-api-key': apiKey };
  } else if (demoPing.ok && demoOnchainProbe.ok) {
    detectedTier = 'demo';
    activeBase = DEMO_BASE;
    activeHeaders = { 'x-cg-demo-api-key': apiKey };
  }

  await writeRaw(rawDir, 'cg-tier-check.json', {
    probedAt: new Date().toISOString(),
    rpcConfigured,
    detectedTier,
    probes: [demoPing, proPing, demoOnchainProbe, proOnchainProbe],
  });

  const pinnedAccounts = await fetchWalletTokenAccounts(rpcUrl, DEFAULT_MEMECOIN_WALLET);
  const walletDiscovery =
    pinnedAccounts.length > 0
      ? {
          walletAddress: DEFAULT_MEMECOIN_WALLET,
          sourcePool: 'pinned_public_memecoin_trader',
          accounts: pinnedAccounts,
          candidatesChecked: [
            { address: DEFAULT_MEMECOIN_WALLET, tokenAccountCount: pinnedAccounts.length },
          ],
        }
      : await discoverMemecoinWallet(rpcUrl);
  const walletAddress = walletDiscovery.walletAddress;

  const uniqueMints = Array.from(
    new Set(walletDiscovery.accounts.map((a) => a.mint).filter((m) => m.length > 0)),
  );
  const zeroBalanceCount = walletDiscovery.accounts.filter((a) => a.amountRaw === '0').length;
  const token2022Count = walletDiscovery.accounts.filter((a) => a.program === 'token-2022').length;

  await writeRaw(rawDir, 'rpc-token-accounts.json', {
    probedAt: new Date().toISOString(),
    walletAddress,
    sourcePool: walletDiscovery.sourcePool,
    candidatesChecked: walletDiscovery.candidatesChecked,
    totalTokenAccounts: walletDiscovery.accounts.length,
    uniqueMintCount: uniqueMints.length,
    zeroBalanceCount,
    token2022Count,
    accounts: walletDiscovery.accounts,
  });

  await sleep(1500);
  const balancesRes = await fetchJsonSafe(
    `${activeBase}/onchain/wallets/${walletAddress}/balances?networks=solana`,
    activeHeaders,
    `GET /onchain/wallets/${walletAddress}/balances?networks=solana`,
  );
  await writeRaw(rawDir, 'cg-wallet-balances.json', balancesRes);

  await sleep(1500);
  const pnlRes = await fetchJsonSafe(
    `${activeBase}/onchain/wallets/${walletAddress}/pnl?networks=solana`,
    activeHeaders,
    `GET /onchain/wallets/${walletAddress}/pnl?networks=solana`,
  );
  await writeRaw(rawDir, 'cg-wallet-pnl.json', pnlRes);

  await sleep(1500);
  const rwasListRes = await fetchJsonSafe(
    `${activeBase}/rwas/list`,
    activeHeaders,
    'GET /rwas/list',
  );
  await writeRaw(rawDir, 'cg-rwas-list.json', rwasListRes);

  await sleep(1500);
  const rwasIssuersRes = await fetchJsonSafe(
    `${activeBase}/rwas/issuers/list`,
    activeHeaders,
    'GET /rwas/issuers/list',
  );
  await writeRaw(rawDir, 'cg-rwas-issuers-list.json', rwasIssuersRes);

  await sleep(1500);
  const rwasMarketsPage1 = await fetchJsonSafe(
    `${activeBase}/rwas/markets?per_page=250&page=1`,
    activeHeaders,
    'GET /rwas/markets?per_page=250&page=1',
  );
  await sleep(1500);
  const rwasMarketsPage2 = await fetchJsonSafe(
    `${activeBase}/rwas/markets?per_page=250&page=2`,
    activeHeaders,
    'GET /rwas/markets?per_page=250&page=2',
  );
  await writeRaw(rawDir, 'cg-rwas-markets.json', {
    page1: rwasMarketsPage1,
    page2: rwasMarketsPage2,
  });

  const issuerIds: string[] = [];
  if (Array.isArray(rwasIssuersRes.body)) {
    for (const item of rwasIssuersRes.body) {
      if (isRecord(item) && typeof item.id === 'string') {
        const lower = `${item.id} ${String(item.name ?? '')}`.toLowerCase();
        if (lower.includes('backed') || lower.includes('xstock')) {
          issuerIds.push(item.id);
        }
      }
    }
  }

  const filterTests: ProbeResult[] = [];
  for (const assetType of ['etf', 'stock', 'commodity']) {
    await sleep(1500);
    filterTests.push(
      await fetchJsonSafe(
        `${activeBase}/rwas/markets?asset_type=${assetType}&per_page=50&page=1`,
        activeHeaders,
        `GET /rwas/markets?asset_type=${assetType}&per_page=50&page=1`,
      ),
    );
  }
  for (const issuerId of issuerIds.slice(0, 3)) {
    await sleep(1500);
    filterTests.push(
      await fetchJsonSafe(
        `${activeBase}/rwas/markets?issuer=${encodeURIComponent(issuerId)}&per_page=50&page=1`,
        activeHeaders,
        `GET /rwas/markets?issuer=${issuerId}&per_page=50&page=1`,
      ),
    );
  }
  await writeRaw(rawDir, 'cg-rwas-filters.json', {
    matchedIssuerIds: issuerIds,
    filterTests,
  });

  const rwaCandidateIds = new Set<string>();
  if (Array.isArray(rwasListRes.body)) {
    for (const entry of rwasListRes.body) {
      if (!isRecord(entry) || typeof entry.id !== 'string') {
        continue;
      }
      const hay = `${entry.id} ${String(entry.symbol ?? '')} ${String(entry.name ?? '')}`.toLowerCase();
      if (
        hay.includes('spy') ||
        hay.includes('s&p 500') ||
        hay.includes('s&p500') ||
        hay.includes('sp500') ||
        hay.includes('nvda') ||
        hay.includes('nvidia') ||
        hay.includes('gld') ||
        hay.includes('gold') ||
        hay.includes('xstock')
      ) {
        rwaCandidateIds.add(entry.id);
      }
    }
  }

  const priorityRwaIds = Array.from(rwaCandidateIds)
    .filter((id) => {
      const l = id.toLowerCase();
      return (
        l.includes('spy') ||
        l.includes('nvda') ||
        l.includes('nvidia') ||
        l.includes('gld') ||
        l === 'gold' ||
        l.includes('xstock')
      );
    })
    .slice(0, 8);

  const rwaDetails: ProbeResult[] = [];
  for (const id of priorityRwaIds) {
    await sleep(1500);
    rwaDetails.push(
      await fetchJsonSafe(
        `${activeBase}/rwas/${encodeURIComponent(id)}`,
        activeHeaders,
        `GET /rwas/${id}`,
      ),
    );
  }
  await writeRaw(rawDir, 'cg-rwas-details.json', {
    matchedCandidateIds: Array.from(rwaCandidateIds),
    queriedIds: priorityRwaIds,
    details: rwaDetails,
  });

  const targetPlusMemecoin = [SPYX_MINT, GLDX_MINT, NVDX_MINT, BONK_MINT];
  const unindexedTestMint = '11111111111111111111111111111112';
  await sleep(1500);
  const simplePriceRes = await fetchJsonSafe(
    `${activeBase}/onchain/simple/networks/solana/token_price/${[...targetPlusMemecoin, unindexedTestMint].join(',')}?include_market_cap=true&include_24hr_vol=true&include_24hr_change=true&include_total_reserve_in_usd=true`,
    activeHeaders,
    'GET /onchain/simple/networks/solana/token_price/{SPYx,GLDx,NVDAx,BONK,unindexed}',
  );
  await writeRaw(rawDir, 'cg-simple-token-price.json', simplePriceRes);

  const walletSampleMints = uniqueMints.filter((m) => m !== WSOL_MINT);
  const multiQueryAddresses = Array.from(
    new Set([...targetPlusMemecoin, unindexedTestMint, ...walletSampleMints]),
  );
  const chunks = chunkArray(multiQueryAddresses, 30);
  const multiResults: ProbeResult[] = [];
  for (let i = 0; i < chunks.length; i += 1) {
    await sleep(1500);
    const chunk = chunks[i];
    multiResults.push(
      await fetchJsonSafe(
        `${activeBase}/onchain/networks/solana/tokens/multi/${chunk.join(',')}`,
        activeHeaders,
        `GET /onchain/networks/solana/tokens/multi/{batch_${i + 1}_of_${chunk.length}}`,
      ),
    );
  }
  let overLimitTest: ProbeResult | null = null;
  if (multiQueryAddresses.length >= 31) {
    await sleep(1500);
    const overChunk = multiQueryAddresses.slice(0, 31);
    overLimitTest = await fetchJsonSafe(
      `${activeBase}/onchain/networks/solana/tokens/multi/${overChunk.join(',')}`,
      activeHeaders,
      'GET /onchain/networks/solana/tokens/multi/{batch_31_over_limit}',
    );
  }
  await writeRaw(rawDir, 'cg-tokens-multi.json', {
    queriedMintsCount: multiQueryAddresses.length,
    unindexedTestMint,
    queriedMints: multiQueryAddresses,
    batches: multiResults,
    overLimitTest,
  });

  await sleep(1500);
  const xstocksIssuerRes = await fetchJsonSafe(
    `${activeBase}/rwas/issuers/xstocks-ecosystem`,
    activeHeaders,
    'GET /rwas/issuers/xstocks-ecosystem',
  );
  await sleep(1500);
  const simpleCoinsPriceRes = await fetchJsonSafe(
    `${activeBase}/simple/price?ids=sp500-xstock,gold-xstock,nvidia-xstock&vs_currencies=usd&include_24hr_change=true&include_market_cap=true&include_24hr_vol=true`,
    activeHeaders,
    'GET /simple/price?ids=sp500-xstock,gold-xstock,nvidia-xstock',
  );
  await writeRaw(rawDir, 'cg-rwas-xstocks-extra.json', {
    issuerDetail: xstocksIssuerRes,
    simpleCoinsPrice: simpleCoinsPriceRes,
  });

  await sleep(1500);
  const nvdaCoinRes = await fetchJsonSafe(
    `${activeBase}/coins/nvidia-xstock`,
    activeHeaders,
    'GET /coins/nvidia-xstock',
  );
  await writeRaw(rawDir, 'cg-coin-nvidia-xstock.json', nvdaCoinRes);

  await sleep(800);
  const gtMultiRes = await fetchJsonSafe(
    `${GECKOTERMINAL_BASE}/networks/solana/tokens/multi/${targetPlusMemecoin.join(',')}`,
    {},
    'GET (GeckoTerminal public) /networks/solana/tokens/multi/{SPYx,GLDx,NVDAx,BONK}',
  );
  await writeRaw(rawDir, 'gt-tokens-multi.json', gtMultiRes);

  const xstockRpcAccounts = await callSolanaRpc(rpcUrl, 'getMultipleAccounts', [
    [SPYX_MINT, GLDX_MINT, NVDX_MINT],
    { encoding: 'jsonParsed' },
  ]);
  await writeRaw(rawDir, 'rpc-xstock-mints.json', {
    mints: [SPYX_MINT, GLDX_MINT, NVDX_MINT],
    result: xstockRpcAccounts,
  });

  console.log(
    JSON.stringify(
      {
        detectedTier,
        walletAddress,
        walletTokenAccounts: walletDiscovery.accounts.length,
        balancesStatus: balancesRes.status,
        pnlStatus: pnlRes.status,
        rwasListStatus: rwasListRes.status,
        rwasMarketsStatus: rwasMarketsPage1.status,
        simplePriceStatus: simplePriceRes.status,
        tokensMultiStatuses: multiResults.map((r) => r.status),
        nvdaCoinStatus: nvdaCoinRes.status,
        gtMultiStatus: gtMultiRes.status,
      },
      null,
      2,
    ),
  );
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
