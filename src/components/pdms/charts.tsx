"use client";

import Link from "next/link";
import { useRef, useState, type ReactNode } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/**
 * Small chart kit for the dashboard. Marks follow one spec: bars at most 12px
 * thick, square at the baseline and 4px rounded at the data end, a 2px surface
 * gap between stacked segments, hairline solid grid. Text never takes a series
 * colour; a swatch beside it carries identity. Every chart has a table view.
 */

export type Series = { key: string; label: string; color: string };

export const fmtNumber = (n: number) => new Intl.NumberFormat("en-US").format(n);

/** 1.2 bn · 350 m · 12 k — for axes and bar ends. */
export const compact = (n: number) => {
  const a = Math.abs(n);
  if (a >= 1e12) return `${(n / 1e12).toFixed(1)} tn`;
  if (a >= 1e9) return `${(n / 1e9).toFixed(a >= 1e10 ? 0 : 1)} bn`;
  if (a >= 1e6) return `${(n / 1e6).toFixed(a >= 1e7 ? 0 : 1)} m`;
  if (a >= 1e3) return `${(n / 1e3).toFixed(0)} k`;
  return String(Math.round(n));
};

export function Legend({ series, className }: { series: Series[]; className?: string }) {
  return (
    <ul className={cn("flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground", className)}>
      {series.map((s) => (
        <li key={s.key} className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm" style={{ background: s.color }} aria-hidden />
          {s.label}
        </li>
      ))}
    </ul>
  );
}

/** Card with a title, optional legend and a Chart / Table switch. */
export function ChartCard({
  title,
  subtitle,
  legend,
  table,
  action,
  children,
  className,
}: {
  title: string;
  subtitle?: ReactNode;
  legend?: Series[];
  table: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const [asTable, setAsTable] = useState(false);
  return (
    <Card className={cn("flex flex-col", className)}>
      <CardHeader className="gap-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle>{title}</CardTitle>
            {subtitle ? <p className="text-sm text-muted-foreground">{subtitle}</p> : null}
          </div>
          <div className="flex items-center gap-2">
            {action}
            <div role="group" aria-label={`${title}: view`} className="flex rounded-md border border-border p-0.5 text-xs">
              {(["Chart", "Table"] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={(v === "Table") === asTable}
                  onClick={() => setAsTable(v === "Table")}
                  className={cn("rounded px-2 py-0.5", (v === "Table") === asTable ? "bg-muted font-semibold" : "text-muted-foreground hover:bg-muted/60")}
                >
                  {v}
                </button>
              ))}
            </div>
          </div>
        </div>
        {legend && !asTable ? <Legend series={legend} /> : null}
      </CardHeader>
      <CardContent className="flex-1">{asTable ? <div className="overflow-x-auto">{table}</div> : children}</CardContent>
    </Card>
  );
}

/** Plain data table used by every chart's table view. */
export function DataTable({ head, rows, align }: { head: string[]; rows: ReactNode[][]; align?: ("left" | "right")[] }) {
  return (
    <table className="w-full text-sm">
      <thead className="text-left text-xs text-muted-foreground">
        <tr>
          {head.map((h, i) => (
            <th key={h} className={cn("py-1.5 pr-3 font-semibold", align?.[i] === "right" && "text-right")}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i} className="border-t border-border">
            {r.map((c, j) => (
              <td key={j} className={cn("py-1.5 pr-3", align?.[j] === "right" && "text-right tabular-nums")}>
                {c}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// ---- tooltip ----------------------------------------------------------------

type Tip = { x: number; y: number; content: ReactNode } | null;

/** One tooltip per chart, positioned inside the chart's box; follows hover and keyboard focus. */
function useTip() {
  const box = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<Tip>(null);
  const show = (el: HTMLElement, content: ReactNode) => {
    const b = box.current?.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    if (!b) return;
    setTip({ x: r.left - b.left + r.width / 2, y: r.top - b.top, content });
  };
  const bind = (content: ReactNode) => ({
    onPointerEnter: (e: React.PointerEvent<HTMLElement>) => show(e.currentTarget, content),
    onFocus: (e: React.FocusEvent<HTMLElement>) => show(e.currentTarget, content),
    onPointerLeave: () => setTip(null),
    onBlur: () => setTip(null),
  });
  const layer = tip ? (
    <div
      role="tooltip"
      className="pointer-events-none absolute z-20 min-w-36 -translate-x-1/2 -translate-y-full rounded-md border border-border bg-card px-2.5 py-1.5 text-xs shadow-lg"
      style={{ left: Math.max(70, tip.x), top: tip.y - 6 }}
    >
      {tip.content}
    </div>
  ) : null;
  return { box, bind, layer };
}

/** Tooltip line: value first (strong), then the name. */
export const TipLine = ({ color, value, label }: { color?: string; value: ReactNode; label: ReactNode }) => (
  <p className="flex items-center gap-2 whitespace-nowrap">
    {color ? <span className="h-0.5 w-3 rounded" style={{ background: color }} aria-hidden /> : null}
    <span className="font-semibold tabular-nums">{value}</span>
    <span className="text-muted-foreground">{label}</span>
  </p>
);

// ---- horizontal bar list (one series) ---------------------------------------

export type BarRow = { key: string; label: string; value: number; display?: string; href?: string; note?: string };

/** Ranked or ordered horizontal bars in one hue, value at the bar end; rows link to the detail. */
export function BarList({ rows, color = "var(--chart-1)", unit, labelWidth = "8rem" }: { rows: BarRow[]; color?: string; unit?: string; labelWidth?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  const { box, bind, layer } = useTip();
  return (
    <div ref={box} className="relative grid gap-2">
      {rows.map((r) => {
        const w = (r.value / max) * 100;
        const inner = (
          <>
            <span className="truncate text-sm" style={{ width: labelWidth }}>
              {r.label}
            </span>
            <span className="relative flex h-6 flex-1 items-center">
              <span className="absolute inset-y-0 left-0 border-l border-[var(--chart-baseline)]" aria-hidden />
              {r.value > 0 ? <span className="h-3 rounded-r" style={{ width: `${w}%`, minWidth: 3, background: color }} aria-hidden /> : null}
              <span className="ml-2 text-sm font-semibold tabular-nums">{r.display ?? fmtNumber(r.value)}</span>
            </span>
          </>
        );
        const tip = <TipLine color={color} value={r.display ?? fmtNumber(r.value)} label={`${r.label}${unit ? ` · ${unit}` : ""}${r.note ? ` · ${r.note}` : ""}`} />;
        const label = `${r.label}: ${r.display ?? fmtNumber(r.value)}${unit ? ` ${unit}` : ""}`;
        return r.href ? (
          <Link key={r.key} href={r.href} aria-label={label} className="flex items-center gap-3 rounded hover:bg-muted/60" {...bind(tip)}>
            {inner}
          </Link>
        ) : (
          <div key={r.key} tabIndex={0} aria-label={label} className="flex items-center gap-3" {...bind(tip)}>
            {inner}
          </div>
        );
      })}
      {layer}
    </div>
  );
}

// ---- stacked rows (parts of a whole per row) ----------------------------------

export type StackRow = { key: string; label: string; href?: string; values: Record<string, number>; end: string; endLabel?: string };

/** One horizontal stacked bar per row; segments separated by a 2px surface gap; a figure at the end. */
export function StackedRows({ rows, series, labelWidth = "7rem", endTitle }: { rows: StackRow[]; series: Series[]; labelWidth?: string; endTitle?: string }) {
  const max = Math.max(1, ...rows.map((r) => series.reduce((s, x) => s + (r.values[x.key] ?? 0), 0)));
  const { box, bind, layer } = useTip();
  return (
    <div ref={box} className="relative grid gap-2">
      {endTitle ? <p className="text-right text-xs text-muted-foreground">{endTitle}</p> : null}
      {rows.map((r) => {
        const total = series.reduce((s, x) => s + (r.values[x.key] ?? 0), 0);
        const parts = series.filter((x) => (r.values[x.key] ?? 0) > 0);
        const tip = (
          <div className="grid gap-0.5">
            <p className="mb-0.5 font-semibold">{r.label}</p>
            {series.map((x) => (
              <TipLine key={x.key} color={x.color} value={fmtNumber(r.values[x.key] ?? 0)} label={x.label} />
            ))}
            <p className="mt-0.5 text-muted-foreground">
              {fmtNumber(total)} total · {r.end} {r.endLabel ?? ""}
            </p>
          </div>
        );
        const aria = `${r.label}: ${series.map((x) => `${x.label} ${r.values[x.key] ?? 0}`).join(", ")}; ${r.end} ${r.endLabel ?? ""}`;
        const body = (
          <>
            <span className="truncate text-sm" style={{ width: labelWidth }}>
              {r.label}
            </span>
            <span className="relative flex h-6 flex-1 items-center">
              <span className="absolute inset-y-0 left-0 border-l border-[var(--chart-baseline)]" aria-hidden />
              <span className="flex h-3 gap-[2px]" style={{ width: `${(total / max) * 100}%` }} aria-hidden>
                {parts.map((x, i) => (
                  <span
                    key={x.key}
                    className={cn("h-full", i === parts.length - 1 && "rounded-r")}
                    style={{ flexGrow: r.values[x.key], flexBasis: 0, minWidth: 3, background: x.color }}
                  />
                ))}
              </span>
            </span>
            <span className="w-14 text-right text-sm font-semibold tabular-nums">{r.end}</span>
          </>
        );
        return r.href ? (
          <Link key={r.key} href={r.href} aria-label={aria} className="flex items-center gap-3 rounded hover:bg-muted/60" {...bind(tip)}>
            {body}
          </Link>
        ) : (
          <div key={r.key} tabIndex={0} aria-label={aria} className="flex items-center gap-3" {...bind(tip)}>
            {body}
          </div>
        );
      })}
      {layer}
    </div>
  );
}

// ---- figures ------------------------------------------------------------------

/** KPI tile: label, value, optional note; links to the list behind the number. */
export function StatTile({ label, value, note, href, icon, alert }: { label: string; value: string; note?: ReactNode; href?: string; icon?: ReactNode; alert?: boolean }) {
  const body = (
    <>
      <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
        {icon}
        {label}
      </p>
      <p className={cn("text-2xl font-semibold", alert && "text-red-700 dark:text-red-400")}>{value}</p>
      {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
    </>
  );
  const cls = "grid content-start gap-0.5 rounded-lg border border-border bg-card p-4 shadow-sm";
  return href ? (
    <Link href={href} className={cn(cls, "hover:border-[var(--ring)] hover:bg-muted/40")}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}
