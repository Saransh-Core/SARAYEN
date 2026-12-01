import type { Pool } from 'pg';
import { withLocalUser } from '../local-auth/sessions';
import { getLocalPool } from '../localdb/pool';

export type DeliveryAction = 'start'|'delivered'|'missing'|'damaged'|'note'|'complete';
export type DeliverySummary = { id:string; order_id:string; distributor_id:string; status:'assigned'|'in_progress'|'completed'; assigned_user_id:string; started_at:string|null; completed_at:string|null; items:Array<{order_item_id:string;product_id:string;name:string;unit:string;assigned_quantity:number;delivered_quantity:number;missing_quantity:number;damaged_quantity:number}>; notes:Array<{body:string;created_at:string}> };
function fail(e:unknown){return {ok:false as const,error:e instanceof Error?e.message:'Delivery operation failed.'};}

/** userId must come from the server-validated HttpOnly session, never a request body. */
export function createPostgresDeliveryRepository(userId:string,pool?:Pool){
 const db=pool??getLocalPool();
 const asUser=<T>(fn:Parameters<typeof withLocalUser<T>>[1])=>withLocalUser(userId,fn,db);
 return {
  async list(){try{return await asUser(async c=>{const r=await c.query(`select id,order_id,distributor_id,status,assigned_user_id,started_at,completed_at from public.deliveries where assigned_user_id=auth.uid() order by created_at desc`);return {ok:true as const,rows:r.rows};});}catch(e){return fail(e);}},
  async get(id:string){try{return await asUser(async c=>{const r=await c.query<DeliverySummary>(`select d.id,d.order_id,d.distributor_id,d.status,d.assigned_user_id,d.started_at,d.completed_at,
   coalesce((select jsonb_agg(jsonb_build_object('order_item_id',di.order_item_id,'product_id',oi.product_id,'name',p.name,'unit',p.unit,'assigned_quantity',di.assigned_quantity,'delivered_quantity',di.delivered_quantity,'missing_quantity',di.missing_quantity,'damaged_quantity',di.damaged_quantity) order by p.name) from public.delivery_items di join public.order_items oi on oi.id=di.order_item_id join public.products p on p.id=oi.product_id where di.delivery_id=d.id),'[]') items,
   coalesce((select jsonb_agg(jsonb_build_object('body',n.body,'created_at',n.created_at) order by n.created_at) from public.delivery_notes n where n.delivery_id=d.id),'[]') notes
   from public.deliveries d where d.id=$1 and d.assigned_user_id=auth.uid()`,[id]);return r.rows[0]?{ok:true as const,delivery:r.rows[0]}:{ok:false as const,error:'Assigned delivery not found.'};});}catch(e){return fail(e);}},
  async initialize(orderId:string,requestId:string){try{const r=await asUser(c=>c.query<{id:string}>('select public.initialize_delivery($1,$2) id',[orderId,requestId]));return {ok:true as const,id:r.rows[0].id};}catch(e){return fail(e);}},
  async mutate(input:{deliveryId:string;requestId:string;action:DeliveryAction;orderItemId?:string;quantity?:number;note?:string}){try{const r=await asUser(c=>c.query<{id:string}>('select public.mutate_delivery($1,$2,$3,$4,$5,$6) id',[input.deliveryId,input.requestId,input.action,input.orderItemId??null,input.quantity??null,input.note??null]));return {ok:true as const,eventId:r.rows[0].id};}catch(e){return fail(e);}},
 };
}
