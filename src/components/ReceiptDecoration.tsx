import { Scissors } from 'lucide-react';

export function SerratedEdge({
  position,
  paperColor = '#faf7f0',
  edgeColor = '#d4cbb9',
}: {
  position: 'top' | 'bottom';
  paperColor?: string;
  edgeColor?: string;
}) {
  const toothCount = 36;
  const viewWidth = toothCount * 16;
  const points: string[] = [];

  if (position === 'top') {
    points.push(`0,10`);
    for (let i = 0; i < toothCount; i += 1) {
      const xStart = i * 16;
      points.push(`${xStart + 8},2`);
      points.push(`${xStart + 16},10`);
    }
    points.push(`${viewWidth},10`);
  } else {
    points.push(`0,0`);
    for (let i = 0; i < toothCount; i += 1) {
      const xStart = i * 16;
      points.push(`${xStart + 8},8`);
      points.push(`${xStart + 16},0`);
    }
    points.push(`${viewWidth},0`);
  }

  const polygonPoints =
    position === 'top'
      ? `${points.join(' ')} ${viewWidth},12 0,12`
      : `0,0 ${points.join(' ')} ${viewWidth},0`;

  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${viewWidth} 10`}
      preserveAspectRatio="none"
      className="block h-2.5 w-full select-none"
    >
      <polygon points={polygonPoints} fill={paperColor} />
      <polyline
        points={points.join(' ')}
        fill="none"
        stroke={edgeColor}
        strokeWidth="1.2"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

export function ReceiptBarcode({
  code,
  monochrome = false,
}: {
  code: string;
  monochrome?: boolean;
}) {
  const bars: Array<{ x: number; w: number }> = [];
  let cursor = 6;
  const seed = code.padEnd(28, 'D2S0X').slice(0, 36);

  for (let i = 0; i < seed.length; i += 1) {
    const charCode = seed.charCodeAt(i);
    const barWidth = (charCode % 3) + 1.2;
    const gapWidth = ((charCode >> 2) % 2) + 1.4;
    bars.push({ x: cursor, w: barWidth });
    cursor += barWidth + gapWidth;
  }

  const totalWidth = Math.max(cursor + 6, 180);
  const fill = monochrome ? '#000000' : '#181715';

  return (
    <div className="flex flex-col items-center gap-1">
      <svg
        aria-hidden="true"
        viewBox={`0 0 ${totalWidth} 32`}
        className="h-8 w-full max-w-[260px]"
        preserveAspectRatio="none"
      >
        {bars.map((bar, idx) => (
          <rect
            key={idx}
            x={bar.x}
            y={2}
            width={bar.w}
            height={28}
            fill={fill}
          />
        ))}
      </svg>
      <p className="text-[10px] tracking-[0.24em] text-ink-muted">
        *{code.slice(0, 18).toUpperCase()}*
      </p>
    </div>
  );
}

export function PerforationLine({ label = 'TEAR ALONG PERFORATION' }: { label?: string }) {
  return (
    <div
      className="flex items-center gap-2 py-1 text-[10px] font-semibold uppercase tracking-[0.2em] text-ink-muted"
      aria-hidden="true"
    >
      <span className="flex-1 border-t border-dashed border-ink/50" />
      <Scissors className="h-3 w-3 shrink-0" />
      <span>{label}</span>
      <span className="flex-1 border-t border-dashed border-ink/50" />
    </div>
  );
}
