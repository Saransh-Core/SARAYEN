-- Retailers can see only their distributor's available quantities to support ordering.
-- They do not receive physical on-hand/reserved figures through the voice API.
drop policy inventory_select_staff on public.inventory;
create policy inventory_select_staff_or_retailer on public.inventory for select to authenticated
using (private.has_distributor_role(distributor_id, array['distributor', 'salesman', 'retailer']));
