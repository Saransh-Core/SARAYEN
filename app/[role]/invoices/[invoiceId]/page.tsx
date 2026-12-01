import { notFound } from 'next/navigation';
import { InvoiceDetail } from '../../../../components/pages/BillingPages';
import { isRole } from '../../../../lib/personas';

export default async function Page({ params }: { params: Promise<{ role: string; invoiceId: string }> }) {
  const { role, invoiceId } = await params;
  if (!isRole(role)) notFound();
  return <InvoiceDetail invoiceId={decodeURIComponent(invoiceId)} />;
}
