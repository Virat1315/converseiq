'use client';

/** Shared primitives. One component per job, so every page looks the same. */

export const inputClass =
  'w-full h-9 px-3 bg-canvas border border-line rounded-md text-ink placeholder-muted ' +
  'hover:border-line-strong focus:outline-none focus:border-accent transition-colors text-sm';

export function Card({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <div className={`bg-panel border border-line rounded-lg ${className}`}>{children}</div>;
}

/** Card heading row: a title, and optionally something on the right. */
export function CardHeader({
  title,
  aside,
}: {
  title: string;
  aside?: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3 px-5 h-12 border-b border-line">
      <h2 className="text-sm font-semibold text-ink">{title}</h2>
      {aside}
    </div>
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="block text-xs font-medium text-ink-2 mb-1.5">{label}</span>
      {children}
      {hint && <span className="block text-xs text-muted mt-1">{hint}</span>}
    </label>
  );
}

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary:
    'bg-accent-fill text-white hover:bg-accent-fill-hover disabled:bg-raised disabled:text-muted',
  secondary:
    'bg-raised border border-line-strong text-ink hover:border-muted disabled:text-muted disabled:hover:border-line-strong',
  ghost: 'text-ink-2 hover:text-ink hover:bg-raised disabled:text-muted',
  // Destructive actions are red text with no fill, so they never look primary.
  danger: 'text-bad hover:bg-bad/10 disabled:text-muted',
};

const BUTTON_BASE =
  'h-9 px-3.5 rounded-md text-sm font-medium transition-colors disabled:cursor-not-allowed ' +
  'inline-flex items-center justify-center gap-2 whitespace-nowrap';

export function Button({
  children,
  variant = 'primary',
  className = '',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  return (
    <button {...props} className={`${BUTTON_BASE} ${BUTTON_VARIANTS[variant]} ${className}`}>
      {children}
    </button>
  );
}

/** A link that looks like a button, for navigation between pages. */
export function ButtonLink({
  children,
  variant = 'secondary',
  className = '',
  ...props
}: React.AnchorHTMLAttributes<HTMLAnchorElement> & { variant?: ButtonVariant }) {
  return (
    <a {...props} className={`${BUTTON_BASE} ${BUTTON_VARIANTS[variant]} ${className}`}>
      {children}
    </a>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  ariaLabel,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  /** Names the switch for screen readers when there is no visible label. */
  ariaLabel?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={() => onChange(!checked)}
      className="flex items-center gap-3 text-sm text-ink-2 hover:text-ink transition-colors min-h-9"
    >
      <span
        className={`w-9 h-5 rounded-full p-0.5 transition-colors shrink-0 ${
          checked ? 'bg-accent-fill' : 'bg-line-strong'
        }`}
      >
        <span
          className={`block w-4 h-4 rounded-full bg-white transition-transform ${
            checked ? 'translate-x-4' : ''
          }`}
        />
      </span>
      {label}
    </button>
  );
}

export type Tone = 'neutral' | 'accent' | 'good' | 'watch' | 'bad';

const BADGE_TONES: Record<Tone, string> = {
  neutral: 'bg-raised text-ink-2 border-line-strong',
  accent: 'bg-accent/10 text-accent border-accent/30',
  good: 'bg-good/10 text-good border-good/30',
  watch: 'bg-watch/10 text-watch border-watch/30',
  bad: 'bg-bad/10 text-bad border-bad/30',
};

/** The one status pill. Colour is always paired with a word. */
export function Badge({
  tone = 'neutral',
  pulse = false,
  children,
}: {
  tone?: Tone;
  pulse?: boolean;
  children: React.ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 h-6 px-2 rounded-full border text-xs font-medium whitespace-nowrap ${BADGE_TONES[tone]}`}
    >
      {pulse && <span className="w-1.5 h-1.5 rounded-full bg-current animate-pulse" />}
      {children}
    </span>
  );
}

export function Notice({
  tone,
  children,
}: {
  tone: 'error' | 'warn' | 'ok' | 'info';
  children: React.ReactNode;
}) {
  const tones = {
    error: 'bg-bad/10 border-bad/30 text-bad',
    warn: 'bg-watch/10 border-watch/30 text-watch',
    ok: 'bg-good/10 border-good/30 text-good',
    info: 'bg-raised border-line-strong text-ink-2',
  };
  return (
    <div role={tone === 'error' ? 'alert' : undefined} className={`p-3 rounded-md border text-sm ${tones[tone]}`}>
      {children}
    </div>
  );
}

export function EmptyState({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  /** Actions that get the user out of the empty state. */
  children?: React.ReactNode;
}) {
  return (
    <div className="text-center py-14 px-6 border border-dashed border-line-strong rounded-lg">
      <p className="text-ink text-sm font-medium">{title}</p>
      {hint && <p className="text-muted text-sm mt-1">{hint}</p>}
      {children && <div className="mt-5 flex flex-wrap items-center justify-center gap-2">{children}</div>}
    </div>
  );
}

/** A thin 0..1 meter. Used for score dimensions only. */
export function Meter({ ratio, tone = 'accent' }: { ratio: number; tone?: 'accent' | 'good' | 'watch' | 'bad' }) {
  const fill = { accent: 'bg-accent', good: 'bg-good', watch: 'bg-watch', bad: 'bg-bad' }[tone];
  return (
    <div className="h-1.5 bg-raised rounded-full overflow-hidden">
      <div className={`h-full rounded-full ${fill}`} style={{ width: `${Math.max(0, Math.min(1, ratio)) * 100}%` }} />
    </div>
  );
}
