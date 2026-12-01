export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

type Relation<Row, Insert, Update = Partial<Insert>> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: [];
};

export type Database = {
  public: {
    Tables: {
      distributors: Relation<
        { id: string; name: string; slug: string; created_at: string; updated_at: string },
        { id?: string; name: string; slug: string; created_at?: string; updated_at?: string }
      >;
      profiles: Relation<
        { id: string; email: string; display_name: string | null; created_at: string; updated_at: string },
        { id: string; email: string; display_name?: string | null; created_at?: string; updated_at?: string },
        { display_name?: string | null; updated_at?: string }
      >;
      memberships: Relation<
        { id: string; user_id: string; distributor_id: string; role: 'distributor' | 'salesman' | 'retailer' | 'delivery'; retailer_id: string | null; created_at: string },
        { id?: string; user_id: string; distributor_id: string; role: 'distributor' | 'salesman' | 'retailer' | 'delivery'; retailer_id?: string | null; created_at?: string }
      >;
      retailers: Relation<
        { id: string; distributor_id: string; name: string; area: string; city: string; contact: string | null; salesman_user_id: string | null; created_at: string; updated_at: string },
        { id?: string; distributor_id: string; name: string; area: string; city: string; contact?: string | null; salesman_user_id?: string | null; created_at?: string; updated_at?: string }
      >;
      products: Relation<
        { id: string; distributor_id: string; sku: string; name: string; unit: string; category: string; price_per_unit: number; created_at: string; updated_at: string },
        { id?: string; distributor_id: string; sku: string; name: string; unit: string; category: string; price_per_unit: number; created_at?: string; updated_at?: string }
      >;
      inventory: Relation<
        { id: string; distributor_id: string; product_id: string; on_hand: number; reserved: number; reorder_level: number; updated_at: string },
        { id?: string; distributor_id: string; product_id: string; on_hand?: number; reserved?: number; reorder_level?: number; updated_at?: string }
      >;
      stock_movements: Relation<
        { id: string; distributor_id: string; product_id: string; order_id: string | null; movement_type: 'adjustment' | 'reservation' | 'release' | 'dispatch' | 'return'; on_hand_delta: number; reserved_delta: number; note: string | null; created_by: string | null; created_at: string },
        { id?: string; distributor_id: string; product_id: string; order_id?: string | null; movement_type: 'adjustment' | 'reservation' | 'release' | 'dispatch' | 'return'; on_hand_delta?: number; reserved_delta?: number; note?: string | null; created_by?: string | null; created_at?: string }
      >;
      orders: Relation<
        { id: string; distributor_id: string; retailer_id: string; order_number: number; status: 'confirmed' | 'packing' | 'ready' | 'out_for_delivery' | 'delivered' | 'cancelled'; channel: 'distributor' | 'salesman' | 'retailer'; created_by: string; assigned_delivery_user_id: string | null; subtotal: number; idempotency_key: string | null; request_fingerprint: Json | null; created_at: string; updated_at: string; confirmed_at: string; dispatched_at: string | null; cancelled_at: string | null },
        { id?: string; distributor_id: string; retailer_id: string; order_number?: number; status?: 'confirmed' | 'packing' | 'ready' | 'out_for_delivery' | 'delivered' | 'cancelled'; channel: 'distributor' | 'salesman' | 'retailer'; created_by: string; assigned_delivery_user_id?: string | null; subtotal?: number; idempotency_key?: string | null; request_fingerprint?: Json | null; created_at?: string; updated_at?: string; confirmed_at?: string; dispatched_at?: string | null; cancelled_at?: string | null }
      >;
      order_items: Relation<
        { id: string; distributor_id: string; order_id: string; product_id: string; quantity: number; free_quantity: number; unit_price: number; line_total: number; created_at: string },
        { id?: string; distributor_id: string; order_id: string; product_id: string; quantity: number; free_quantity?: number; unit_price: number; line_total: number; created_at?: string }
      >;
    };
    Views: Record<string, never>;
    Functions: {
      confirm_order: { Args: { p_distributor_id: string; p_retailer_id: string; p_request_id: string; p_lines: Json }; Returns: string };
      advance_order_stage: { Args: { p_order_id: string; p_stage: 'packing' | 'ready' }; Returns: undefined };
      assign_order_delivery: { Args: { p_order_id: string; p_delivery_user_id: string }; Returns: undefined };
      dispatch_order: { Args: { p_order_id: string }; Returns: undefined };
      cancel_order: { Args: { p_order_id: string }; Returns: undefined };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
