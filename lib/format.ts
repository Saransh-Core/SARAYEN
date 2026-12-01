const inr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

/** ₹12,480 — Indian digit grouping. */
export function formatINR(amount: number): string {
  const sign = amount < 0 ? '−' : '';
  return `${sign}₹${inr.format(Math.abs(Math.round(amount)))}`;
}

/** Compact lakh/crore style for large dashboard figures: ₹4.82L. */
export function formatINRCompact(amount: number): string {
  const a = Math.abs(amount);
  const sign = amount < 0 ? '−' : '';
  if (a >= 10_000_000) return `${sign}₹${trim(a / 10_000_000)}Cr`;
  if (a >= 100_000) return `${sign}₹${trim(a / 100_000)}L`;
  return formatINR(amount);
}

function trim(n: number): string {
  return n.toFixed(2).replace(/\.?0+$/, '');
}

export function formatQty(n: number): string {
  return inr.format(n);
}

export function pluralUnit(unit: string, qty: number): string {
  if (qty === 1) return unit;
  if (unit.endsWith('s')) return unit;
  return `${unit}s`;
}

export function qtyLabel(qty: number, unit: string): string {
  return `${formatQty(qty)} ${pluralUnit(unit, qty)}`;
}

const dayMs = 86_400_000;

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

export function formatTime(iso: string): string {
  return new Date(iso)
    .toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true })
    .replace(' am', ' am')
    .replace(' pm', ' pm');
}

/** "Today, 10:42 am" / "Yesterday" / "27 Nov". */
export function formatWhen(iso: string, now: Date = new Date(), withTime = true): string {
  const d = new Date(iso);
  const diff = Math.round((startOfDay(now) - startOfDay(d)) / dayMs);
  if (diff === 0) return withTime ? `Today, ${formatTime(iso)}` : 'Today';
  if (diff === 1) return 'Yesterday';
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatLongDate(d: Date = new Date()): string {
  return d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

export function toISODate(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export function isSameDay(iso: string, now: Date = new Date()): boolean {
  return startOfDay(new Date(iso)) === startOfDay(now);
}

export function greetingFor(now: Date = new Date()): string {
  const h = now.getHours();
  if (h < 12) return 'morning';
  if (h < 17) return 'afternoon';
  return 'evening';
}
