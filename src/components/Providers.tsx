'use client';

import type { ReactNode } from 'react';
import { useState } from 'react';
import { autoDiscover, createClient } from '@solana/client';
import { SolanaProvider } from '@solana/react-hooks';

function createDust2StockClient() {
  return createClient({
    cluster: 'mainnet-beta',
    walletConnectors: autoDiscover(),
  });
}

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(createDust2StockClient);
  return <SolanaProvider client={client}>{children}</SolanaProvider>;
}
