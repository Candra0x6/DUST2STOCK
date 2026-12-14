'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import QRCode from 'qrcode';
import { ArrowLeft, Printer, Scissors } from 'lucide-react';
import { BACKED_LEGAL_NOTICE, COINGECKO_ATTRIBUTION } from '@/lib/sweep/constants';
import {
  buildDemoPrintPayload,
  formatReceiptTimestamp,
  formatSolFromLamports,
  formatUsd,
  loadPrintPayload,
  truncateAddress,
  truncatePlainText,
  type PrintReceiptPayload,
} from '@/components/receipt-utils';
import { ReceiptBarcode } from '@/components/ReceiptDecoration';

export function PrintReceiptView() {
  const [payload, setPayload] = useState<PrintReceiptPayload>(() =>
    buildDemoPrintPayload('SPYx'),
  );
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  useEffect(() => {
    const stored = loadPrintPayload();
    if (stored) {
      setPayload(stored);
    }
  }, []);

  const qrTargetUrl = payload.finalSignature
    ? `https://solscan.io/tx/${payload.finalSignature}`
    : 'https://dust2stock.vercel.app';

  useEffect(() => {
    let active = true;
    void QRCode.toDataURL(qrTargetUrl, {
      width: 176,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#000000',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (active) {
          setQrDataUrl(url);
        }
      })
      .catch(() => {
        if (active) {
          setQrDataUrl(null);
        }
      });

    return () => {
      active = false;
    };
  }, [qrTargetUrl]);

  return (
    <div className="min-h-screen bg-desk px-3 py-6 print:min-h-0 print:bg-white print:p-0">
      <div className="mx-auto mb-5 flex max-w-md flex-wrap items-center justify-between gap-2 border border-ink bg-paper p-3 shadow-[3px_3px_0px_#181715] print:hidden">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 border border-ink bg-paper px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-ink transition-colors hover:bg-desk focus-visible:outline-2 focus-visible:outline-ink"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Back to Dust2Stock</span>
        </Link>

        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 border border-ink bg-ink px-3.5 py-1.5 text-xs font-bold uppercase tracking-wider text-paper transition-colors hover:bg-stamp focus-visible:outline-2 focus-visible:outline-ink"
        >
          <Printer className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Print Receipt</span>
        </button>

        <p className="w-full text-[10px] text-ink-muted">
          Formatted for 80 mm thermal printers with centered narrow-strip fallback on A4/Letter.
          {payload.mode === 'demo' ? ' Showing 12-dead demo prop.' : ' Showing completed live sweep.'}
        </p>
      </div>

      <article
        aria-label="80 mm Printable Memecoin Graveyard Receipt and Certificate"
        className="print-80mm-shell px-3 py-4 font-mono text-[10px] leading-snug text-black shadow-md print:shadow-none"
      >
        <header className="space-y-1 border-b border-dashed border-black pb-2.5 text-center">
          <p className="text-sm font-bold tracking-[0.18em]">DUST2STOCK</p>
          <p className="text-[10px] font-bold uppercase tracking-[0.12em]">
            MEMECOIN GRAVEYARD RECEIPT
          </p>
          {payload.mode === 'demo' ? (
            <p className="inline-block border border-black px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider">
              DEMO PROP · FIXTURE DATA
            </p>
          ) : null}
          <div className="pt-1 text-left text-[9px]">
            <p>WALLET: {truncateAddress(payload.walletAddress)}</p>
            <p>CLUSTER: {payload.cluster.toUpperCase()}</p>
            <p>DATE: {formatReceiptTimestamp(payload.timestamp)}</p>
          </div>
        </header>

        <section className="mt-2.5 space-y-1 border-b border-dashed border-black pb-2.5">
          <p className="font-bold uppercase tracking-wider">
            DEAD TOKENS BURNED ({payload.deadItems.length})
          </p>
          {payload.deadItems.length === 0 ? (
            <p className="text-[9px]">None</p>
          ) : (
            <ul className="space-y-1">
              {payload.deadItems.map((item, idx) => (
                <li key={`${item.symbol}_${idx}`} className="border-b border-dotted border-black/40 pb-1 last:border-b-0">
                  <div className="flex items-baseline justify-between gap-1 font-bold">
                    <span className="truncate">
                      {truncatePlainText(item.symbol, 12, 'DEAD')}
                    </span>
                    <span className="shrink-0">$0.00</span>
                  </div>
                  <div className="flex items-baseline justify-between gap-1 text-[9px]">
                    <span className="truncate">
                      {truncatePlainText(item.name, 40, 'Unknown Token')}
                    </span>
                    <span className="shrink-0">
                      +{formatSolFromLamports(item.rentLamports)} SOL
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="mt-2.5 space-y-1 border-b border-dashed border-black pb-2.5">
          <p className="font-bold uppercase tracking-wider">
            SWAPPABLE DUST ({payload.swappableItems.length})
          </p>
          {payload.swappableItems.length === 0 ? (
            <p className="text-[9px]">None</p>
          ) : (
            <ul className="space-y-1">
              {payload.swappableItems.map((item, idx) => (
                <li key={`${item.symbol}_${idx}`} className="flex items-baseline justify-between gap-1">
                  <span className="truncate">
                    {truncatePlainText(item.symbol, 12, 'DUST')} ({truncatePlainText(item.balanceUi, 12, '0')})
                  </span>
                  <span className="shrink-0 font-bold">{formatUsd(item.valueUsd)}</span>
                </li>
              ))}
            </ul>
          )}
          {payload.emptyItems.length > 0 ? (
            <p className="pt-1 text-[9px]">
              EMPTY ACCOUNTS CLOSED: {payload.emptyItems.length}
            </p>
          ) : null}
        </section>

        <section className="mt-2.5 space-y-1 border-b border-dashed border-black pb-2.5 text-[9.5px]">
          <div className="flex justify-between font-bold">
            <span>SWAPPABLE DUST USD</span>
            <span>{formatUsd(payload.estimatedSwapInputUsd)}</span>
          </div>
          <div className="flex justify-between">
            <span>ACCOUNTS SWEPT</span>
            <span>{payload.sweptTokenCount}</span>
          </div>
          <div className="flex justify-between">
            <span>RENT RECLAIMED</span>
            <span>{formatSolFromLamports(payload.reclaimedLamports)} SOL</span>
          </div>
          <p className="text-[8.5px]">
            ~0.002 SOL per legacy account (older accounts hold more rent than new ones will).
          </p>
          <p className="pt-1 text-center text-[8.5px] font-bold">{COINGECKO_ATTRIBUTION}</p>
        </section>

        <div className="print-80mm-cut my-3 flex items-center justify-center gap-1 border-t border-dashed border-black pt-2 text-[8.5px] font-bold uppercase tracking-[0.14em]">
          <Scissors className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>TEAR HERE · MINI CERTIFICATE</span>
        </div>

        <section className="print-80mm-block space-y-2 border-2 border-black p-2.5 text-center">
          <p className="text-[9px] font-bold uppercase tracking-[0.16em]">
            FRACTIONAL STOCK CERTIFICATE
          </p>
          <p className="text-xs font-bold uppercase">
            {payload.targetStockName} ({payload.targetStock})
          </p>

          <div className="border-y border-dashed border-black py-1.5">
            <p className="text-[8.5px] uppercase">EST. SCALED UI AMOUNT</p>
            <p className="text-base font-bold">
              Est. ~{payload.receivedOutputUi} {payload.targetStock}
            </p>
            <p className="mt-0.5 text-[8px]">
              Quoted scaled UI amount; verify exact settled balance on Solscan.
            </p>
          </div>

          <div className="space-y-0.5 text-left text-[9px]">
            <p>OWNER: {truncateAddress(payload.walletAddress)}</p>
            <p>MINT: {truncateAddress(payload.targetMint)}</p>
            <p>SWEPT: {payload.sweptTokenCount} ACCOUNTS</p>
            <p>RENT: {formatSolFromLamports(payload.reclaimedLamports)} SOL</p>
            {payload.finalSignature ? (
              <p>TX: {truncateAddress(payload.finalSignature)}</p>
            ) : (
              <p>URL: dust2stock.vercel.app</p>
            )}
          </div>

          <div className="flex flex-col items-center gap-1 pt-1">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt={`QR code for ${qrTargetUrl}`}
                width={132}
                height={132}
                className="h-[132px] w-[132px] border border-black bg-white p-1"
              />
            ) : (
              <div className="flex h-[132px] w-[132px] items-center justify-center border border-black text-[9px]">
                QR LOADING...
              </div>
            )}
            <p className="break-all text-[8px]">{qrTargetUrl}</p>
          </div>

          <div className="pt-1">
            <ReceiptBarcode
              code={payload.finalSignature ?? `D2S${payload.walletAddress}`}
              monochrome
            />
          </div>

          <footer className="space-y-1 border-t border-dashed border-black pt-2 text-[8px] leading-tight">
            <p>{BACKED_LEGAL_NOTICE}</p>
            <p className="font-bold">{COINGECKO_ATTRIBUTION}</p>
          </footer>
        </section>
      </article>
    </div>
  );
}
