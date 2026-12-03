'use client';

import { BadgeIndianRupee, Boxes, ClipboardList, FileText, HelpCircle, Home, Mic, Settings, ShoppingBag, Store, Truck, Wallet, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useLayoutEffect, useRef, useState } from 'react';
import { distributorMetrics, ordersForRole } from '../../lib/domain/selectors';
import { PAGE_LABEL, href, type PageKey } from '../../lib/nav';
import { BUSINESS } from '../../lib/personas';
import { useDemo } from '../../lib/store/DemoProvider';
import { LogoMark, Wordmark } from '../ui/Logo';
import { OPEN_GUIDE_EVENT } from './OnboardingGuide';
import { useRole, usePersona } from './RoleContext';
import { getDataMode, pagesForMode } from '../../lib/data/mode';

export const PAGE_ICON: Record<PageKey, LucideIcon> = {
  overview: Home,
  voice: Mic,
  inventory: Boxes,
  catalog: ShoppingBag,
  'order-entry': ShoppingBag,
  orders: ClipboardList,
  retailers: Store,
  deliveries: Truck,
  invoices: FileText,
  payments: Wallet,
  schemes: BadgeIndianRupee,
  offers: BadgeIndianRupee,
  settings: Settings,
};

export function useActivePage(): PageKey | null {
  const path = usePathname();
  const seg = path.split('/')[2];
  return (seg as PageKey) ?? null;
}

/** Badge counts that are derived from real state. */
function useNavCounts(): Partial<Record<PageKey, number>> {
  const { state } = useDemo();
  const role = useRole();
  if (getDataMode() === 'postgres') return {};
  if (role === 'distributor') {
    const m = distributorMetrics(state);
    return { orders: m.newOrders, deliveries: m.toAssign, payments: m.awaitingVerification, inventory: m.lowStock };
  }
  const open = ordersForRole(state, role).filter((o) => o.status !== 'delivered' && o.status !== 'cancelled').length;
  return { orders: open, deliveries: role === 'delivery' ? open : undefined };
}

export function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const role = useRole();
  const persona = usePersona();
  const active = useActivePage();
  const router = useRouter();
  const counts = useNavCounts();
  const mode = getDataMode();
  const items = pagesForMode(role, mode);
  const listRef = useRef<HTMLUListElement>(null);
  const [ind, setInd] = useState({ y: 0, h: 0, show: false });

  useLayoutEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>('[aria-current="page"]');
    if (el) setInd({ y: el.offsetTop, h: el.offsetHeight, show: true });
    else setInd((s) => ({ ...s, show: false }));
  }, [active, role]);

  const openGuide = () => {
    if (active !== 'overview') {
      router.push(href(role, 'overview'));
      setTimeout(() => window.dispatchEvent(new CustomEvent(OPEN_GUIDE_EVENT)), 120);
    } else {
      window.dispatchEvent(new CustomEvent(OPEN_GUIDE_EVENT));
    }
    onNavigate?.();
  };

  return (
    <div className="sidebar-inner">
      <Link href="/" className="brand" aria-label="Sutr home" onClick={onNavigate}>
        <LogoMark size={38} animate />
        <Wordmark light />
      </Link>

      <div className="business-card">
        <span className="business-badge">{mode === 'postgres' ? 'PG' : BUSINESS.initials}</span>
        <div>
          <b>{mode === 'postgres' ? 'SUTR Workspace' : BUSINESS.name}</b>
          <small>{mode === 'postgres' ? 'Local PostgreSQL' : 'Demo wholesale business'}</small>
        </div>
      </div>

      <div className="side-caption">Menu</div>
      <nav aria-label="Primary">
        <ul ref={listRef} className="nav-list">
          <span className="nav-indicator" style={{ transform: `translateY(${ind.y}px)`, height: ind.h, opacity: ind.show ? 1 : 0 }} aria-hidden />
          {items.map((key) => {
            const Icon = PAGE_ICON[key];
            const count = counts[key];
            const isActive = active === key;
            return (
              <li key={key}>
                <Link href={href(role, key)} className={`nav-item ${isActive ? 'is-active' : ''}`} aria-current={isActive ? 'page' : undefined} onClick={onNavigate}>
                  <Icon size={18} strokeWidth={1.7} aria-hidden />
                  <span>{PAGE_LABEL[key]}</span>
                  {mode === 'demo' && count ? <i className="nav-count" aria-label={`${count} need attention`}>{count}</i> : null}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="side-bottom">
        {mode === 'demo' && (
          <button type="button" className="side-help-btn" onClick={openGuide}>
            <HelpCircle size={15} aria-hidden />
            <span>Quick start guide</span>
          </button>
        )}
        <div className="profile">
          <span className="avatar">{persona.initials}</span>
          <div>
            <b>{mode === 'postgres' ? 'Signed in' : persona.name}</b>
            <small>{mode === 'postgres' ? role : persona.title}</small>
          </div>
        </div>
      </div>
    </div>
  );
}

export function Sidebar() {
  return (
    <aside className="sidebar">
      <SidebarContent />
    </aside>
  );
}
