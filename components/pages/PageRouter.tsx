'use client';

import type { PageKey } from '../../lib/nav';
import { VoiceDesk } from '../voice/VoiceDesk';
import { InvoicesPage, PaymentsPage } from './BillingPages';
import { DeliveriesPage } from './DeliveriesPage';
import { InventoryPage } from './InventoryPage';
import { OrderBuilder } from './OrderBuilder';
import { OrdersPage } from './OrdersPage';
import { Overview } from './Overview';
import { RetailersPage } from './RetailersPage';
import { OffersPage, SchemesPage } from './SchemesPages';
import { SettingsPage } from './SettingsPage';
import { getDataMode } from '../../lib/data/mode';
import { PostgresInventoryPage, PostgresNotConnected, PostgresOrderBuilder, PostgresOrdersPage, PostgresOverview, PostgresRetailersPage } from './PostgresWorkflow';
import { PostgresVoiceDesk } from './PostgresVoiceDesk';

/** Maps a route segment to its screen. */
export function PageRouter({ page }: { page: PageKey }) {
  if (getDataMode() === 'postgres') {
    switch (page) {
      case 'overview': return <PostgresOverview />;
      case 'orders': return <PostgresOrdersPage />;
      case 'inventory': return <PostgresInventoryPage />;
      case 'retailers': return <PostgresRetailersPage />;
      case 'voice': return <PostgresVoiceDesk />;
      case 'offers': return <OffersPage postgres />;
      case 'catalog':
      case 'order-entry': return <PostgresOrderBuilder />;
      default: return <PostgresNotConnected page={page} />;
    }
  }
  switch (page) {
    case 'overview':
      return <Overview />;
    case 'voice':
      return <VoiceDesk />;
    case 'inventory':
      return <InventoryPage />;
    case 'catalog':
    case 'order-entry':
      return <OrderBuilder />;
    case 'orders':
      return <OrdersPage />;
    case 'retailers':
      return <RetailersPage />;
    case 'deliveries':
      return <DeliveriesPage />;
    case 'invoices':
      return <InvoicesPage />;
    case 'payments':
      return <PaymentsPage />;
    case 'schemes':
      return <SchemesPage />;
    case 'offers':
      return <OffersPage />;
    case 'settings':
      return <SettingsPage />;
  }
}
