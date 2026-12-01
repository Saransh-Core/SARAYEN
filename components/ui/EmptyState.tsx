import { BadgeIndianRupee, Boxes, ClipboardList, FileText, Mic, Search, Store, Truck, Wallet, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

const ICONS: Record<string, LucideIcon> = {
  orders: ClipboardList,
  search: Search,
  inventory: Boxes,
  payments: Wallet,
  delivery: Truck,
  offers: BadgeIndianRupee,
  invoices: FileText,
  retailers: Store,
  voice: Mic,
};

/** Precision industrial empty-state emblem aligned to the SUTR Deep Ocean & Electric Teal system. */
export function EmptyState({ kind, title, detail, action }: { kind: keyof typeof ICONS; title: string; detail: string; action?: ReactNode }) {
  const Icon = ICONS[kind];
  return (
    <div className="empty">
      <div className="empty-art" aria-hidden>
        <svg viewBox="0 0 120 120" width="120" height="120">
          <circle cx="60" cy="60" r="52" fill="none" stroke="var(--border-strong)" strokeDasharray="3 6" strokeLinecap="round" className="empty-ring" />
          <circle cx="60" cy="60" r="39" fill="var(--surface)" stroke="var(--border-subtle)" />
          <path d="M21 60a39 39 0 0 1 39-39" fill="none" stroke="var(--electric-teal)" strokeWidth="2" strokeLinecap="round" />
          <circle cx="96" cy="38" r="2.8" fill="var(--electric-teal)" />
          <circle cx="24" cy="86" r="2.4" fill="var(--terracotta)" />
        </svg>
        <span className="empty-icon">
          <Icon size={26} strokeWidth={1.6} />
        </span>
      </div>
      <h3 className="empty-title">{title}</h3>
      <p>{detail}</p>
      {action}
    </div>
  );
}
