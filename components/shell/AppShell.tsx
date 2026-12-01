'use client';

import { useState, type ReactNode } from 'react';
import { Dialog } from '../ui/Dialog';
import { PageSkeleton } from '../ui/Skeleton';
import { useDemo } from '../../lib/store/DemoProvider';
import { Sidebar, SidebarContent } from './Sidebar';
import { TabBar } from './TabBar';
import { Topbar } from './Topbar';

export function AppShell({ children }: { children: ReactNode }) {
  const [menu, setMenu] = useState(false);
  const { ready } = useDemo();
  return (
    <div className="shell">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <Sidebar />
      <div className="shell-main">
        <Topbar onMenu={() => setMenu(true)} />
        <main id="main" tabIndex={-1}>
          {ready ? children : <PageSkeleton />}
        </main>
      </div>
      <TabBar />
      <Dialog open={menu} onClose={() => setMenu(false)} title="Menu" variant="drawer-left" hideTitle>
        <div className="drawer-nav">
          <SidebarContent onNavigate={() => setMenu(false)} />
        </div>
      </Dialog>
    </div>
  );
}
