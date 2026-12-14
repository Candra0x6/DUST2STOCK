import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { IBM_Plex_Mono, Space_Grotesk } from 'next/font/google';
import { Providers } from '@/components/Providers';
import './globals.css';

const displaySans = Space_Grotesk({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-display',
  display: 'swap',
});

const receiptMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-receipt-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Dust2Stock — Memecoin Graveyard to S&P 500',
  description:
    'Sweep dead and dusty Solana SPL tokens and reclaim legacy account rent into fractional tokenized stocks (SPYx, NVDAx, GLDx).',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html lang="en" className={`${displaySans.variable} ${receiptMono.variable}`}>
      <body className="desk-surface min-h-screen font-sans text-ink antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
