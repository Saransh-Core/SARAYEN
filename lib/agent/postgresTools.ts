import type { ToolName } from './types';

/** The PostgreSQL workspaces expose only operations backed by persistent storage. */
export const POSTGRES_DISTRIBUTOR_VOICE_TOOLS: readonly ToolName[] = [
  'search_products', 'get_stock', 'list_low_stock', 'list_orders', 'get_order', 'search_retailers',
  'adjust_stock', 'confirm', 'cancel', 'help', 'none',
];
export const POSTGRES_SALESMAN_VOICE_TOOLS: readonly ToolName[] = [
  'draft_add', 'draft_remove', 'draft_set_quantity', 'draft_set_retailer', 'draft_repeat_last', 'draft_show', 'draft_clear',
  'search_products', 'get_stock', 'list_orders', 'get_order', 'search_retailers', 'submit_order', 'confirm', 'cancel', 'help', 'none',
];
export const POSTGRES_RETAILER_VOICE_TOOLS: readonly ToolName[] = [
  'search_products', 'get_stock', 'list_orders', 'get_order', 'list_schemes',
  'draft_add', 'draft_remove', 'draft_set_quantity', 'draft_repeat_last', 'draft_show', 'draft_clear',
  'submit_order', 'confirm', 'cancel', 'help', 'none',
];
export const POSTGRES_DELIVERY_VOICE_TOOLS: readonly ToolName[] = [
  'list_deliveries', 'get_delivery', 'help', 'none',
];
