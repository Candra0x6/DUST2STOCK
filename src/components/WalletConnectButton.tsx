'use client';

import { useState } from 'react';
import { useWalletConnection } from '@solana/react-hooks';
import { LogOut, Wallet } from 'lucide-react';

function truncateAddress(address: string): string {
  if (address.length <= 10) {
    return address;
  }
  return `${address.slice(0, 4)}...${address.slice(-4)}`;
}

export function WalletConnectButton() {
  const {
    connectors,
    connect,
    disconnect,
    connected,
    connecting,
    currentConnector,
    isReady,
    wallet,
    error,
  } = useWalletConnection();
  const [showList, setShowList] = useState(false);

  const address = wallet?.account.address.toString() ?? null;
  const errorText = error instanceof Error ? error.message : error ? String(error) : null;

  if (!isReady) {
    return (
      <button
        type="button"
        disabled
        className="inline-flex h-9 items-center gap-2 rounded-sm border border-ink/15 bg-paper px-3 text-xs font-semibold text-ink-muted"
      >
        <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Loading…</span>
      </button>
    );
  }

  if (connected && address) {
    return (
      <div className="flex items-center gap-1.5">
        <div className="inline-flex h-9 items-center gap-2 rounded-sm border border-ink/20 bg-paper px-3 text-xs">
          <span className="inline-block h-1.5 w-1.5 rounded-full bg-gain" aria-hidden="true" />
          <span className="hidden text-[11px] font-medium text-ink-muted sm:inline">
            {currentConnector?.name ?? 'Wallet'}
          </span>
          <span className="font-mono text-[11px] font-semibold text-ink">
            {truncateAddress(address)}
          </span>
        </div>
        <button
          type="button"
          onClick={() => void disconnect()}
          aria-label="Disconnect wallet"
          title="Disconnect"
          className="inline-flex h-9 items-center gap-1.5 rounded-sm border border-ink/20 bg-paper px-2.5 text-xs font-semibold text-stamp transition-colors hover:border-stamp/50 hover:bg-stamp-tint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
        >
          <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Disconnect</span>
        </button>
      </div>
    );
  }

  if (connectors.length === 0) {
    return (
      <button
        type="button"
        disabled
        title="Install Phantom, Backpack, or Solflare to connect."
        className="inline-flex h-9 items-center gap-1.5 rounded-sm border border-ink/15 bg-paper/70 px-3 text-xs font-semibold text-ink-muted"
      >
        <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
        <span>No Wallet</span>
      </button>
    );
  }

  return (
    <div className="relative flex flex-col items-end">
      <button
        type="button"
        disabled={connecting}
        onClick={() => {
          if (connectors.length === 1) {
            void connect(connectors[0].id);
            return;
          }
          setShowList((prev) => !prev);
        }}
        className="inline-flex h-9 items-center gap-2 rounded-sm bg-ink px-3.5 text-xs font-semibold text-paper transition-colors hover:bg-ink/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:opacity-60"
      >
        <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{connecting ? 'Connecting…' : 'Connect Wallet'}</span>
      </button>

      {showList && connectors.length > 1 ? (
        <div
          role="menu"
          aria-label="Available Solana wallets"
          className="surface-card absolute top-11 right-0 z-30 flex min-w-48 flex-col rounded-sm border border-ink/20 bg-paper p-1"
        >
          {connectors.map((connector) => (
            <button
              key={connector.id}
              type="button"
              role="menuitem"
              disabled={connecting}
              onClick={() => {
                setShowList(false);
                void connect(connector.id);
              }}
              className="flex items-center justify-between rounded-xs px-3 py-2 text-left text-xs font-medium text-ink transition-colors hover:bg-desk focus-visible:outline-2 focus-visible:outline-ink"
            >
              <span>{connector.name}</span>
              <span className="text-[10px] text-ink-muted">Connect</span>
            </button>
          ))}
        </div>
      ) : null}

      {errorText ? (
        <p role="alert" className="mt-1 max-w-xs text-right text-[10px] text-stamp">
          {errorText.slice(0, 140)}
        </p>
      ) : null}
    </div>
  );
}
