import { notFound } from 'next/navigation';
import { OrderDetail } from '../../../../components/pages/OrderDetail';
import { isRole } from '../../../../lib/personas';

export default async function Page({ params }: { params: Promise<{ role: string; orderId: string }> }) {
  const { role, orderId } = await params;
  if (!isRole(role)) notFound();
  return <OrderDetail orderId={decodeURIComponent(orderId)} />;
}
