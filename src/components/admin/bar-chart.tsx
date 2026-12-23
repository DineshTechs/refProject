"use client";

import { useState } from "react";

/**
 * Single-series bar chart (one measure, one axis). Thin bars with rounded
 * data-ends, recessive grid, hover tooltip with hit targets wider than bars.
 */
export function BarChart({ data, label, height = 180, compact = false }: { data: { x: string; y: number; sub?: string }[]; label: string; height?: number; /** Short axis numbers (12K, 3.4M) for large values. */ compact?: boolean }) {
  const [hover, setHover] = useState<number | null>(null);
  if (!data.length) return <p className="py-10 text-center text-sm text-muted-foreground">No data for this period.</p>;
  const max = Math.max(1, ...data.map((d) => d.y));
  const nice = niceMax(max);
  const W = 720;
  const padL = 36;
  const padB = 22;
  const innerW = W - padL - 8;
  const innerH = height - padB - 8;
  const slot = innerW / data.length;
  const barW = Math.max(2, Math.min(24, slot * 0.6));
  const ticks = [0, nice / 2, nice];
  const labelEvery = Math.ceil(data.length / 8);

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${height}`} className="w-full" role="img" aria-label={label}>
        {ticks.map((t) => {
          const y = 8 + innerH - (t / nice) * innerH;
          return (
            <g key={t}>
              <line x1={padL} x2={W - 8} y1={y} y2={y} stroke="currentColor" className="text-border" strokeWidth={1} />
              <text x={padL - 6} y={y + 4} textAnchor="end" className="fill-muted-foreground text-[10px]">
                {compact ? short(t) : Number.isInteger(t) ? t : t.toFixed(1)}
              </text>
            </g>
          );
        })}
        {data.map((d, i) => {
          const h = (d.y / nice) * innerH;
          const x = padL + i * slot + (slot - barW) / 2;
          const y = 8 + innerH - h;
          const r = Math.min(4, barW / 2, h);
          return (
            <g key={d.x} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={padL + i * slot} y={8} width={slot} height={innerH} fill="transparent" />
              {h > 0 ? (
                <path
                  d={`M${x},${y + innerH - innerH + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + barW - r} Q${x + barW},${y} ${x + barW},${y + r} V${8 + innerH} H${x} Z`}
                  className={hover === i ? "fill-primary" : "fill-primary/80"}
                />
              ) : null}
              {i % labelEvery === 0 ? (
                <text x={padL + i * slot + slot / 2} y={height - 6} textAnchor="middle" className="fill-muted-foreground text-[10px]">
                  {d.x.slice(5)}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
      {hover !== null ? (
        <div
          className="pointer-events-none absolute top-0 rounded-md border bg-popover px-2 py-1 text-xs shadow"
          style={{ left: `${((padL + hover * slot + slot / 2) / W) * 100}%`, transform: "translateX(-50%)" }}
        >
          <div className="font-medium">{data[hover].x}</div>
          <div>
            {compact ? data[hover].y.toLocaleString("en-IN") : data[hover].y} {label.toLowerCase()}
          </div>
          {data[hover].sub ? <div className="text-muted-foreground">{data[hover].sub}</div> : null}
        </div>
      ) : null}
    </div>
  );
}

const short = (n: number) => new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n);

function niceMax(n: number) {
  const p = Math.pow(10, Math.floor(Math.log10(n)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= n) return m * p;
  return 10 * p;
}
