import type { Metadata } from 'next';
import '@/styles/print-80mm.css';
import { PrintReceiptView } from '@/components/PrintReceiptView';

export const metadata: Metadata = {
  title: 'Dust2Stock — 80 mm Thermal Receipt & Stock Certificate',
  description:
    'Monochrome 80 mm thermal printer layout for the Dust2Stock Memecoin Graveyard Receipt and Fractional Stock Certificate.',
};

export default function ReceiptPrintPage() {
  return <PrintReceiptView />;
}
