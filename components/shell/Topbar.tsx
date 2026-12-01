'use client';

import { Bell, Check, ChevronDown, Menu } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';
import { notificationsFor } from '../../lib/domain/selectors';
import type { Role } from '../../lib/domain/types';
import { PAGE_LABEL, roleHasPage, type PageKey } from '../../lib/nav';
import { PERSONAS, ROLES, ROLE_LABEL } from '../../lib/personas';
import { useDemo } from '../../lib/store/DemoProvider';
import { EmptyNotices } from './EmptyNotices';
import { Popover } from '../ui/Popover';
import { useRole } from './RoleContext';
import { useActivePage } from './Sidebar';
import { getDataMode } from '../../lib/data/mode';

export function Topbar({ onMenu }: { onMenu: () => void }) {
  const role = useRole();
  const router = useRouter();
  const path = usePathname();
  const active = useActivePage();
  const postgres = getDataMode() === 'postgres';
  const { state } = useDemo();
  const [roleOpen, setRoleOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const notices = notificationsFor(state, role);

  const switchRole = (next: Role) => {
    setRoleOpen(false);
    if (next === role) return;
    const seg = path.split('/')[2] ?? 'overview';
    router.push(`/${next}/${roleHasPage(next, seg) ? seg : 'overview'}`);
  };

  const sub = path.split('/')[3];
  return (
    <header className="topbar">
      <div className="topbar-left">
        <button className="icon-btn menu-btn" aria-label="Open menu" onClick={onMenu}>
          <Menu size={20} />
        </button>
        <nav className="crumbs" aria-label="Breadcrumb">
          <span>{ROLE_LABEL[role]}</span>
          <span aria-hidden>/</span>
          {sub ? (
            <>
              <Link href={`/${role}/${active}`}>{active ? PAGE_LABEL[active as PageKey] : ''}</Link>
              <span aria-hidden>/</span>
              <b>{sub}</b>
            </>
          ) : (
            <b>{active ? PAGE_LABEL[active as PageKey] : ''}</b>
          )}
        </nav>
      </div>

      <div className="topbar-right">
        <span className="demo-pill" title={postgres ? 'Persistent records in local PostgreSQL' : 'All records are fictional and reset when you close the tab'}>
          <span aria-hidden />
          {postgres ? 'Local PostgreSQL' : 'Demo session'}
        </span>

        {!postgres && <Popover
          open={roleOpen}
          onClose={() => setRoleOpen(false)}
          label="Switch demo role"
          trigger={
            <button className="role-btn" data-popover-trigger aria-haspopup="dialog" aria-expanded={roleOpen} onClick={() => setRoleOpen((o) => !o)}>
              <span className="avatar sm">{PERSONAS[role].initials}</span>
              <span className="role-btn-text">{ROLE_LABEL[role]}</span>
              <ChevronDown size={14} aria-hidden className={roleOpen ? 'flip' : ''} />
            </button>
          }
        >
          <div className="menu">
            <div className="menu-caption">View Sutr as</div>
            {ROLES.map((r) => (
              <button key={r} className={`menu-item ${r === role ? 'is-active' : ''}`} onClick={() => switchRole(r)}>
                <span className="avatar sm">{PERSONAS[r].initials}</span>
                <span>
                  <b>{ROLE_LABEL[r]}</b>
                  <small>{PERSONAS[r].name}</small>
                </span>
                {r === role && <Check size={15} aria-hidden />}
              </button>
            ))}
            <p className="menu-foot">Demo roles only — this is not sign-in or access control.</p>
          </div>
        </Popover>}

        {!postgres && <Popover
          open={bellOpen}
          onClose={() => setBellOpen(false)}
          label="Notifications"
          trigger={
            <button className="icon-btn bell-btn" data-popover-trigger aria-label={`Notifications${notices.length ? `, ${notices.length} items` : ''}`} aria-haspopup="dialog" aria-expanded={bellOpen} onClick={() => setBellOpen((o) => !o)}>
              <Bell size={19} />
              {notices.length > 0 && <i className="bell-dot" aria-hidden />}
            </button>
          }
        >
          <div className="notices">
            <div className="menu-caption">Needs your attention</div>
            {notices.length === 0 ? (
              <EmptyNotices />
            ) : (
              <ul>
                {notices.slice(0, 7).map((n) => (
                  <li key={n.id}>
                    <Link href={n.href} className="notice" onClick={() => setBellOpen(false)}>
                      <i className={`notice-dot tone-${n.tone}`} aria-hidden />
                      <span>
                        <b>{n.title}</b>
                        <small>{n.detail}</small>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Popover>}
      </div>
    </header>
  );
}
