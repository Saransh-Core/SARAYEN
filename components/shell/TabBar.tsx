'use client';

import Link from 'next/link';
import { PAGE_LABEL, href } from '../../lib/nav';
import { PAGE_ICON, useActivePage } from './Sidebar';
import { useRole } from './RoleContext';
import { tabsForMode } from '../../lib/data/mode';

/** Mobile bottom navigation: the five things people do most, thumb-reachable. */
export function TabBar() {
  const role = useRole();
  const active = useActivePage();
  const items = tabsForMode(role);
  return (
    <nav className="tabbar" aria-label="Quick navigation">
      {items.map((key) => {
        const Icon = PAGE_ICON[key];
        const isActive = active === key;
        return (
          <Link key={key} href={href(role, key)} className={`tabbar-item ${key === 'voice' ? 'is-voice' : ''} ${isActive ? 'is-active' : ''}`} aria-current={isActive ? 'page' : undefined}>
            <span className="tabbar-icon">
              <Icon size={key === 'voice' ? 22 : 20} strokeWidth={1.7} aria-hidden />
            </span>
            <span>{key === 'order-entry' ? 'Order' : key === 'catalog' ? 'Shop' : PAGE_LABEL[key].replace(' assistant', '')}</span>
          </Link>
        );
      })}
    </nav>
  );
}
