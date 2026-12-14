import Link from 'next/link';
import { Printer, Skull } from 'lucide-react';
import { SweepTerminal } from '@/components/SweepTerminal';
import { WalletConnectButton } from '@/components/WalletConnectButton';
import { BACKED_LEGAL_NOTICE, COINGECKO_ATTRIBUTION } from '@/lib/sweep/constants';

export default function HomePage() {
  return (
    <div className="mx-auto flex min-h-screen w-full max-w-5xl flex-col justify-between px-4 py-5 sm:px-6">
      <header className="flex items-center justify-between gap-3 border-b border-ink/15 pb-4">
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className="inline-flex h-8 w-8 items-center justify-center rounded-sm bg-ink text-paper shadow-xs"
          >
            <Skull className="h-4 w-4" />
          </span>
          <div className="flex items-center gap-2.5">
            <h1 className="font-sans text-lg font-bold tracking-tight text-ink">
              DUST2STOCK
            </h1>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-ink/15 bg-paper/90 px-2 py-0.5 text-[10px] font-semibold text-ink-muted">
              <span className="h-1.5 w-1.5 rounded-full bg-gain" aria-hidden="true" />
              <span>Mainnet</span>
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href="/receipt/print"
            aria-label="Open 80 mm thermal print view"
            title="80 mm Print View"
            className="inline-flex h-9 items-center gap-1.5 rounded-sm border border-ink/20 bg-paper px-3 text-xs font-semibold text-ink transition-colors hover:border-ink/45 hover:bg-paper/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            <Printer className="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
            <span className="hidden sm:inline">Print</span>
          </Link>
          <WalletConnectButton />
        </div>
      </header>

      <main className="my-6 flex-1">
        <SweepTerminal />
      </main>

      <footer className="flex flex-col gap-1 border-t border-ink/15 pt-3.5 text-[11px] text-ink-muted sm:flex-row sm:items-center sm:justify-between sm:gap-4">
        <span className="shrink-0 font-semibold text-ink">{COINGECKO_ATTRIBUTION}</span>
        <p className="truncate text-[10px] text-ink-muted/90" title={BACKED_LEGAL_NOTICE}>
          {BACKED_LEGAL_NOTICE}
        </p>
      </footer>
    </div>
  );
}
