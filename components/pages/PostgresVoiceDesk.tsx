'use client';

import { useCallback, useEffect, useState } from 'react';
import type { DemoState, Role } from '../../lib/domain/types';
import { postgresVoiceState, type PostgresVoiceOrder, type PostgresVoiceProduct, type PostgresVoiceRetailer } from '../../lib/agent/postgresState';
import {
  POSTGRES_DELIVERY_VOICE_TOOLS,
  POSTGRES_DISTRIBUTOR_VOICE_TOOLS,
  POSTGRES_RETAILER_VOICE_TOOLS,
  POSTGRES_SALESMAN_VOICE_TOOLS,
} from '../../lib/agent/postgresTools';
import { VoiceDesk } from '../voice/VoiceDesk';
import { Page, PageHeader, Panel } from '../ui/Layout';
import { useRole } from '../shell/RoleContext';
import { useAgentStore } from '../../lib/agent/AgentProvider';

type Workspace = { state: DemoState; userId: string; distributorId: string; scopeId?: string };
type ProductRow = PostgresVoiceProduct;
type RetailerRow = PostgresVoiceRetailer;
type OrderRow = PostgresVoiceOrder;

export function PostgresVoiceDesk() {
  const role = useRole();
  const { clear: clearAgent } = useAgentStore();
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError('');
      try {
        const sessionResponse = await fetch('/api/local/session', { signal: controller.signal });
        if (!sessionResponse.ok) throw new Error('Sign in again to load your PostgreSQL voice workspace.');
        const session = await sessionResponse.json() as { user: { id: string }; memberships: Array<{ role: Role; distributor_id: string; retailer_id: string | null }> };
        if (!['salesman', 'distributor', 'retailer', 'delivery'].includes(role)) throw new Error('This role is not available in PostgreSQL voice mode.');
        const membership = session.memberships.find((item) => item.role === role);
        if (!membership) throw new Error(`This account has no ${role} membership.`);
        const params = new URLSearchParams({ distributor_id: membership.distributor_id });
        const inventoryPromise = role === 'delivery'
          ? Promise.resolve(null)
          : fetch(`/api/local/distribution?resource=inventory&${params}`, { signal: controller.signal });
        const [inventoryResponse, retailersResponse, ordersResponse] = await Promise.all([
          inventoryPromise,
          fetch(`/api/local/distribution?resource=retailers&${params}`, { signal: controller.signal }),
          fetch(`/api/local/distribution?resource=orders&${params}`, { signal: controller.signal }),
        ]);
        const schemesResponse = role === 'retailer' ? await fetch(`/api/local/distribution?resource=schemes&${params}`, { signal: controller.signal }) : null;
        const inventory = inventoryResponse ? await inventoryResponse.json() as { rows?: ProductRow[]; error?: string } : { rows: [] as ProductRow[] };
        const retailerData = await retailersResponse.json() as { rows?: RetailerRow[]; error?: string };
        const orderData = await ordersResponse.json() as { rows?: OrderRow[]; error?: string };
        const schemeData = schemesResponse ? await schemesResponse.json() as { rows?: Array<{id:string;product_id:string;buy_quantity:number;free_quantity:number;starts_at:string;ends_at:string}>;error?:string } : { rows: [] };
        if (inventoryResponse && !inventoryResponse.ok) throw new Error(inventory.error ?? 'Could not load the PostgreSQL inventory.');
        if (!retailersResponse.ok) throw new Error(retailerData.error ?? 'Could not load PostgreSQL retailers.');
        if (!ordersResponse.ok) throw new Error(orderData.error ?? 'Could not load PostgreSQL orders.');
        if (schemesResponse && !schemesResponse.ok) throw new Error(schemeData.error ?? 'Could not load PostgreSQL offers.');
        // Clear any DemoProvider conversation before using persistent data; never merge data sources.
        clearAgent(role);
        const products = inventory.rows ?? [];
        const retailers = retailerData.rows ?? [];
        const orders = orderData.rows ?? [];
        const scopeId = role === 'retailer' ? membership.retailer_id ?? undefined : role === 'delivery' ? session.user.id : undefined;
        if (role === 'retailer' && !scopeId) throw new Error('This account has no assigned retailer profile.');
        const state = postgresVoiceState(products, retailers, orders, role);
        state.schemes = (schemeData.rows ?? []).map((s) => ({ id:s.id,productId:s.product_id,buyQty:Number(s.buy_quantity),freeQty:Number(s.free_quantity),repeating:false,startsOn:String(s.starts_at).slice(0,10),endsOn:String(s.ends_at).slice(0,10),status:'active' as const }));
        setWorkspace({ userId: session.user.id, distributorId: membership.distributor_id, scopeId, state });
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not load the PostgreSQL voice workspace.');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [role, clearAgent]);

  const onStockAdjusted = useCallback((productId: string, onHand: number, reserved: number) => {
    setWorkspace((current) => current ? {
      ...current,
      state: { ...current.state, products: current.state.products.map((p) => p.id === productId ? { ...p, onHand, reserved, stock: onHand - reserved } : p) },
    } : current);
  }, []);

  if (loading) return <Page><PageHeader eyebrow="LOCAL POSTGRESQL · VOICE" title="Preparing your voice workspace" detail="Loading your authenticated inventory, retailers and orders…" /></Page>;
  if (error || !workspace) return <Page><PageHeader eyebrow="LOCAL POSTGRESQL · VOICE" title="Voice workspace unavailable" detail={error || 'No authenticated PostgreSQL workspace is available.'} /><Panel><p className="muted">No demo records are loaded here. Check your local account membership and database setup, then try again.</p></Panel></Page>;
  const allowedTools = role === 'distributor' ? POSTGRES_DISTRIBUTOR_VOICE_TOOLS
    : role === 'salesman' ? POSTGRES_SALESMAN_VOICE_TOOLS
      : role === 'retailer' ? POSTGRES_RETAILER_VOICE_TOOLS : POSTGRES_DELIVERY_VOICE_TOOLS;
  return <VoiceDesk persistence={{ ...workspace, role, allowedTools, onStockAdjusted }} />;
}
