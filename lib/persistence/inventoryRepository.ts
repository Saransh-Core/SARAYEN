export interface InventoryRepository {
  adjustStock(input: { distributorId: string; productId: string; delta: number; reason: string; requestId: string }): Promise<
    { ok: true; onHand: number; reserved: number } | { ok: false; error: string }
  >;
}
