import { useRef, type KeyboardEvent, type ReactNode } from "react";
import { display } from "../selectors";
import type { Labels3 } from "../archiveTypes";

export function Card({ title, actions, children, className = "", testId, bodyClass = "p-3" }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; testId?: string; bodyClass?: string }) {
  return (
    <section className={`min-w-0 rounded-xl border border-slate-200 bg-white ${className}`} data-testid={testId}>
      {title ? (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-3 py-2">
          <h2 className="text-[13px] font-semibold text-slate-800">{title}</h2>
          {actions}
        </header>
      ) : null}
      <div className={bodyClass}>{children}</div>
    </section>
  );
}

const TONE: Record<string, string> = {
  slate: "border-slate-200 bg-slate-50 text-slate-700",
  blue: "border-blue-200 bg-blue-50 text-blue-800",
  emerald: "border-emerald-200 bg-emerald-50 text-emerald-800",
  rose: "border-rose-200 bg-rose-50 text-rose-800",
  yellow: "border-yellow-300 bg-yellow-50 text-yellow-900",
  orange: "border-orange-200 bg-orange-50 text-orange-800",
  purple: "border-purple-200 bg-purple-50 text-purple-800",
  sky: "border-sky-200 bg-sky-50 text-sky-800",
};

export function Badge({ tone = "slate", children, title, testId }: { tone?: string; children: ReactNode; title?: string; testId?: string }) {
  return (
    <span title={title} data-testid={testId} className={`inline-flex max-w-full items-center gap-1 truncate rounded-md border px-1.5 py-0.5 text-[11px] font-medium ${TONE[tone] ?? TONE.slate}`}>
      {children}
    </span>
  );
}

/** Archive status words: what is recorded, not what ran. */
export const STATUS: Record<string, { tone: string; text: string }> = {
  RECORDED: { tone: "emerald", text: "Recorded" },
  PARTIAL: { tone: "yellow", text: "Partially recorded" },
  NOT_RECORDED: { tone: "slate", text: "Not recorded" },
  MISSING: { tone: "rose", text: "Missing in archive" },
  INCOMPATIBLE: { tone: "orange", text: "Incompatible run" },
  INTEGRITY_FAILED: { tone: "rose", text: "Integrity failed" },
  SESSION_ONLY: { tone: "purple", text: "Session only" },
  LOADING: { tone: "sky", text: "Loading" },
  ERROR: { tone: "rose", text: "Error" },
  NOT_SELECTED: { tone: "slate", text: "Nothing selected" },
  RECONSTRUCTED: { tone: "sky", text: "Reconstructed from training graph" },
  FAILED: { tone: "rose", text: "Recorded call failed" },
};
export function Status({ s, title, testId }: { s: keyof typeof STATUS | string; title?: string; testId?: string }) {
  const v = STATUS[s] ?? { tone: "slate", text: s };
  return (
    <Badge tone={v.tone} title={title} testId={testId}>
      {v.text}
    </Badge>
  );
}

export function Btn({
  children, onClick, variant = "secondary", disabled, title, testId, small, ariaLabel, pressed, type = "button",
}: {
  children: ReactNode; onClick?: () => void; variant?: "primary" | "secondary" | "ghost" | "danger"; disabled?: boolean; title?: string; testId?: string; small?: boolean; ariaLabel?: string; pressed?: boolean; type?: "button" | "submit";
}) {
  const v = {
    primary: "border-slate-900 bg-slate-900 text-white hover:bg-slate-800",
    secondary: "border-slate-300 bg-white text-slate-800 hover:bg-slate-50",
    ghost: "border-transparent bg-transparent text-slate-700 hover:bg-slate-100",
    danger: "border-rose-300 bg-white text-rose-700 hover:bg-rose-50",
  }[variant];
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={ariaLabel}
      aria-pressed={pressed}
      data-testid={testId}
      data-variant={variant}
      className={`inline-flex items-center justify-center gap-1 rounded-lg border font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${small ? "min-h-[30px] px-2 text-xs" : "min-h-[36px] px-3 text-sm"} ${v} ${pressed ? "ring-2 ring-blue-500" : ""}`}
    >
      {children}
    </button>
  );
}

/** Radio group with roving tab index: Tab enters once, arrows/Home/End move and select. */
export function Segmented<T extends string>({ label, value, onChange, options, testId, small }: { label: string; value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; title?: string; disabled?: boolean }[]; testId?: string; small?: boolean }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const enabled = options.map((o, i) => (o.disabled ? -1 : i)).filter((i) => i >= 0);
  const move = (e: KeyboardEvent, i: number) => {
    const pos = enabled.indexOf(i);
    let next = -1;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = enabled[(pos + 1) % enabled.length];
    if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = enabled[(pos - 1 + enabled.length) % enabled.length];
    if (e.key === "Home") next = enabled[0];
    if (e.key === "End") next = enabled[enabled.length - 1];
    if (next >= 0) {
      e.preventDefault();
      onChange(options[next].value);
      refs.current[next]?.focus();
    }
  };
  return (
    <div role="radiogroup" aria-label={label} data-testid={testId} className="inline-flex flex-wrap rounded-lg border border-slate-300 bg-white p-0.5">
      {options.map((o, i) => (
        <button
          key={o.value}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          tabIndex={o.value === value ? 0 : -1}
          disabled={o.disabled}
          title={o.title}
          onClick={() => onChange(o.value)}
          onKeyDown={(e) => move(e, i)}
          className={`rounded-md font-medium transition disabled:opacity-40 ${small ? "min-h-[26px] px-2 text-[11px]" : "min-h-[30px] px-2.5 text-xs"} ${o.value === value ? "bg-slate-900 text-white" : "text-slate-700 hover:bg-slate-100"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Kv({ k, v, mono }: { k: ReactNode; v: ReactNode; mono?: boolean }) {
  return (
    <div className="flex min-w-0 items-baseline justify-between gap-3 py-0.5 text-xs">
      <span className="shrink-0 text-slate-500">{k}</span>
      <span className={`min-w-0 break-words text-right text-slate-900 ${mono ? "font-mono text-[11px]" : ""}`}>{v}</span>
    </div>
  );
}

export function Notice({ tone = "slate", children, testId, live }: { tone?: "slate" | "rose" | "yellow" | "sky" | "emerald" | "purple"; children: ReactNode; testId?: string; live?: "polite" | "assertive" }) {
  const c = {
    slate: "border-slate-200 bg-slate-50 text-slate-700",
    rose: "border-rose-200 bg-rose-50 text-rose-800",
    yellow: "border-yellow-200 bg-yellow-50 text-yellow-900",
    sky: "border-sky-200 bg-sky-50 text-sky-900",
    emerald: "border-emerald-200 bg-emerald-50 text-emerald-900",
    purple: "border-purple-200 bg-purple-50 text-purple-900",
  }[tone];
  return (
    <div role={live ? "status" : undefined} aria-live={live} className={`rounded-lg border px-3 py-2 text-xs leading-relaxed ${c}`} data-testid={testId}>
      {children}
    </div>
  );
}

export function Name({ id, label, strong }: { id: string; label: string | null | undefined; strong?: boolean }) {
  const d = display(id, label);
  return (
    <span title={d !== id ? `${d} — ${id}` : id} className={`break-words ${strong ? "font-semibold text-slate-900" : ""}`}>
      {d}
    </span>
  );
}

export function TripleText({ h, r, t, labels, compact }: { h: string; r: string; t: string; labels?: Labels3 | null; compact?: boolean }) {
  return (
    <span className={`inline break-words ${compact ? "text-xs" : "text-[13px]"} leading-snug`}>
      <Name id={h} label={labels?.head} strong />
      <span className="mx-1 text-slate-600">—</span>
      <span className="text-blue-700">
        <Name id={r} label={labels?.relation} />
      </span>
      <span className="mx-1 text-slate-600">→</span>
      <Name id={t} label={labels?.tail} strong />
    </span>
  );
}

export function IdLine({ h, r, t }: { h: string; r: string; t: string }) {
  return <div className="mt-0.5 break-all font-mono text-[11px] text-slate-500">({h}, {r}, {t})</div>;
}

export function Spinner({ label }: { label: string }) {
  return (
    <span role="status" aria-live="polite" className="inline-flex items-center gap-1.5 text-xs text-slate-600">
      <span aria-hidden className="h-3 w-3 animate-spin rounded-full border-2 border-slate-300 border-t-slate-700" />
      {label}
    </span>
  );
}
