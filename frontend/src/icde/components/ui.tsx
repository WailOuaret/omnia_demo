import type { ReactNode } from "react";

export function Card({ title, actions, children, className = "", testId }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; testId?: string }) {
  return (
    <section className={`rounded-xl border border-slate-200 bg-white ${className}`} data-testid={testId}>
      {title ? (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-2">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-600">{title}</h2>
          {actions}
        </header>
      ) : null}
      <div className="p-4">{children}</div>
    </section>
  );
}

const TONE: Record<string, string> = {
  slate: "border-slate-300 bg-slate-100 text-slate-700",
  blue: "border-blue-300 bg-blue-50 text-blue-800",
  emerald: "border-emerald-300 bg-emerald-50 text-emerald-800",
  rose: "border-rose-300 bg-rose-50 text-rose-800",
  orange: "border-orange-300 bg-orange-50 text-orange-800",
  purple: "border-purple-300 bg-purple-50 text-purple-800",
  sky: "border-sky-300 bg-sky-50 text-sky-800",
  yellow: "border-yellow-300 bg-yellow-50 text-yellow-900",
};

export function Badge({ tone = "slate", children, title }: { tone?: keyof typeof TONE | string; children: ReactNode; title?: string }) {
  return (
    <span title={title} className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${TONE[tone] ?? TONE.slate}`}>
      {children}
    </span>
  );
}

/** Provenance status labels, always spelled out (never colour alone). */
export const STATUS_TONE: Record<string, string> = {
  RECORDED: "sky",
  PREPARED_REPLAY: "sky",
  LIVE: "emerald",
  LIVE_LOCAL_RUN: "emerald",
  LIVE_LOCAL_UPDATE: "emerald",
  LOCAL_REPRODUCTION: "yellow",
  NOT_RECORDED: "slate",
  NOT_RUN: "slate",
  UNAVAILABLE: "rose",
  MISSING: "rose",
  INTEGRITY_FAILED: "rose",
  NOT_IMPORTED: "rose",
  running: "blue",
  queued: "blue",
  succeeded: "emerald",
  failed: "rose",
  canceled: "slate",
  unavailable: "rose",
};

export function Status({ s, title }: { s: string; title?: string }) {
  return (
    <Badge tone={STATUS_TONE[s] ?? "slate"} title={title}>
      {s.replace(/_/g, " ")}
    </Badge>
  );
}

export function Btn({
  children,
  onClick,
  variant = "secondary",
  disabled,
  title,
  testId,
  small,
  type = "button",
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: "primary" | "secondary" | "ghost" | "danger" | "success";
  disabled?: boolean;
  title?: string;
  testId?: string;
  small?: boolean;
  type?: "button" | "submit";
}) {
  const v = {
    primary: "border-slate-900 bg-slate-900 text-white hover:bg-slate-800",
    secondary: "border-slate-300 bg-white text-slate-700 hover:bg-slate-50",
    ghost: "border-transparent bg-transparent text-slate-600 hover:bg-slate-100",
    danger: "border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100",
    success: "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100",
  }[variant];
  return (
    <button
      type={type}
      title={title}
      aria-label={typeof children === "string" ? undefined : title}
      data-testid={testId}
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg border font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${small ? "px-2 py-1 text-xs" : "px-3 py-1.5 text-sm"} ${v}`}
    >
      {children}
    </button>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  testId,
}: {
  value: T;
  options: { value: T; label: string; title?: string }[];
  onChange: (v: T) => void;
  label: string;
  testId?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5" data-testid={testId}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          title={o.title}
          onClick={() => onChange(o.value)}
          className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${value === o.value ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Kv({ k, v, mono }: { k: ReactNode; v: ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-slate-100 py-1 text-xs last:border-0">
      <span className="text-slate-500">{k}</span>
      <span className={`text-right text-slate-800 ${mono ? "font-mono text-[11px]" : "font-medium"}`}>{v}</span>
    </div>
  );
}

export function fmt(n: number | null | undefined, digits = 3): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "—";
  if (Number.isInteger(n)) return n.toLocaleString();
  return n.toFixed(digits);
}

export function Notice({ tone = "slate", children, testId }: { tone?: "slate" | "rose" | "yellow" | "sky" | "emerald"; children: ReactNode; testId?: string }) {
  const c = {
    slate: "border-slate-200 bg-slate-50 text-slate-700",
    rose: "border-rose-200 bg-rose-50 text-rose-800",
    yellow: "border-yellow-200 bg-yellow-50 text-yellow-900",
    sky: "border-sky-200 bg-sky-50 text-sky-900",
    emerald: "border-emerald-200 bg-emerald-50 text-emerald-900",
  }[tone];
  return (
    <div className={`rounded-lg border px-3 py-2 text-xs leading-relaxed ${c}`} data-testid={testId}>
      {children}
    </div>
  );
}

export function TripleText({ h, r, t, labels }: { h: string; r: string; t: string; labels?: { head: string | null; relation: string | null; tail: string | null } }) {
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-1 text-sm">
      <strong className="font-semibold text-slate-900">{labels?.head || h}</strong>
      <span className="text-slate-500">—</span>
      <span className="font-medium text-blue-800">{labels?.relation || r}</span>
      <span className="text-slate-500">→</span>
      <strong className="font-semibold text-slate-900">{labels?.tail || t}</strong>
    </span>
  );
}
