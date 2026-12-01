import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { getLocalSessionFromRequest } from '../../../../lib/local-auth/http';
import { withLocalUser } from '../../../../lib/local-auth/sessions';
import { getLocalDatabaseEnv } from '../../../../lib/localdb/env';
import { getLocalPool } from '../../../../lib/localdb/pool';

export const dynamic = 'force-dynamic';
const querySchema = z.object({ resource: z.enum(['catalog', 'inventory', 'retailers', 'orders', 'schemes']), distributor_id: z.string().uuid() });

export async function GET(request: NextRequest) {
  if (!getLocalDatabaseEnv()) return NextResponse.json({ error: 'Local database is not configured.' }, { status: 503 });
  const session = await getLocalSessionFromRequest(request);
  if (!session) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  const parsed = querySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!parsed.success) return NextResponse.json({ error: 'Choose a valid distributor and data view.' }, { status: 400 });
  const { resource, distributor_id: distributorId } = parsed.data;
  const membership = session.memberships.find((item) => item.distributor_id === distributorId);
  if (!membership) return NextResponse.json({ error: 'Distributor membership required.' }, { status: 403 });
  if (resource === 'schemes' && membership.role !== 'retailer') return NextResponse.json({ error: 'Retailer membership required.' }, { status: 403 });
  if (resource === 'inventory' && !['distributor', 'salesman', 'retailer'].includes(membership.role)) {
    return NextResponse.json({ error: 'Inventory access is not available for this role.' }, { status: 403 });
  }

  try {
    const pool = getLocalPool();
    if (resource === 'schemes') {
      const { rows } = await withLocalUser(session.user.id, (client) => client.query(
        `select s.id,s.product_id,s.name,s.description,s.offer_type,s.buy_quantity,s.free_quantity,s.discount_percent,s.starts_at,s.ends_at,p.name as product_name,p.unit
         from public.schemes s join public.products p on p.id=s.product_id and p.distributor_id=s.distributor_id
         where s.distributor_id=$1 and s.active and current_date between s.starts_at and s.ends_at
          and (s.retailer_id is null or s.retailer_id=$2) order by s.ends_at,s.name`,
        [distributorId, membership.retailer_id],
      ), pool);
      return NextResponse.json({ rows });
    }
    if (resource === 'catalog' || resource === 'inventory') {
      const { rows } = await withLocalUser(session.user.id, (client) => client.query(
        `select p.id, p.sku, p.name, p.unit, p.category, p.price_per_unit,
                i.on_hand, i.reserved, i.reorder_level
         from public.products p
         left join public.inventory i on i.product_id = p.id and i.distributor_id = p.distributor_id
         where p.distributor_id = $1 order by p.name`, [distributorId],
      ), pool);
      return NextResponse.json({ rows: rows.map((row) => {
        const common = {
          ...row,
          price_per_unit: Number(row.price_per_unit),
          available: row.on_hand === null ? null : Number(row.on_hand) - Number(row.reserved),
        };
        // Retailers need availability to place orders; physical stock and reservations are internal.
        if (membership.role === 'retailer') return { ...common, on_hand: null, reserved: null, reorder_level: null };
        return {
          ...common,
          on_hand: row.on_hand === null ? null : Number(row.on_hand),
          reserved: row.reserved === null ? null : Number(row.reserved),
          reorder_level: row.reorder_level === null ? null : Number(row.reorder_level),
        };
      }) });
    }
    if (resource === 'retailers') {
      const { rows } = await withLocalUser(session.user.id, (client) => client.query(
        `select r.id, r.name, r.area, r.city, r.contact, r.salesman_user_id,
                sp.display_name as salesman_name
         from public.retailers r
         left join public.profiles sp on sp.id = r.salesman_user_id
         where r.distributor_id = $1 order by r.name`, [distributorId],
      ), pool);
      return NextResponse.json({ rows });
    }
    const canSeeOrderPrices = membership.role !== 'delivery';
    const { rows } = await withLocalUser(session.user.id, (client) => client.query(
      `select o.id, o.order_number, o.retailer_id, r.name as retailer_name, r.area as retailer_area,
              o.channel, o.status, ${canSeeOrderPrices ? 'o.subtotal' : 'null::numeric as subtotal'}, o.created_at,
              o.assigned_delivery_user_id,
              coalesce(jsonb_agg(jsonb_build_object(
                'product_id', oi.product_id, 'name', p.name, 'unit', p.unit,
                'quantity', oi.quantity, 'free_quantity', oi.free_quantity,
                'unit_price', ${canSeeOrderPrices ? 'oi.unit_price' : 'null::numeric'},
                'line_total', ${canSeeOrderPrices ? 'oi.line_total' : 'null::numeric'}
              )) filter (where oi.id is not null), '[]'::jsonb) as lines
       from public.orders o
       join public.retailers r on r.id = o.retailer_id and r.distributor_id = o.distributor_id
       left join public.order_items oi on oi.order_id = o.id and oi.distributor_id = o.distributor_id
       left join public.products p on p.id = oi.product_id and p.distributor_id = oi.distributor_id
       where o.distributor_id = $1
       group by o.id, r.name, r.area
       order by o.created_at desc limit 200`, [distributorId],
    ), pool);
    return NextResponse.json({ rows: rows.map((row) => ({ ...row, subtotal: row.subtotal === null ? null : Number(row.subtotal), order_number: Number(row.order_number) })) });
  } catch {
    return NextResponse.json({ error: 'Could not load distributor data.' }, { status: 500 });
  }
}

