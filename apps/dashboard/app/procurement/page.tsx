import { getProcurementParts } from '@/lib/procurement-server';
import { requireMember } from '@/lib/require-member';
import { Parts } from './Parts';

export default async function ProcurementPage() {
  await requireMember();
  const view = await getProcurementParts();
  return (
    <main id="main-content" tabIndex={-1} className="dashboard-page min-h-svh">
      <h1 className="text-3xl font-semibold tracking-tight">Procurement</h1>
      {view ? (
        <Parts view={view} />
      ) : (
        <p role="alert">Parts could not be loaded. Reload to try again.</p>
      )}
      <section className="mt-8">
        <h2 className="text-xl font-semibold">Orders</h2>
        <p>Open a purchased part to request and track an order.</p>
      </section>
      <section className="mt-8">
        <h2 className="text-xl font-semibold">Inventory movements</h2>
        <p>Open a part to see its movements.</p>
      </section>
    </main>
  );
}
