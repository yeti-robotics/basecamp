import { Card, CardDescription, CardHeader, CardTitle } from '../../components/ui/card';
import { requireMember } from '../../lib/require-member';

const sections = [
  {
    title: 'Orders',
    description: 'Track purchase requests, quantities, sellers, and order status.',
  },
  { title: 'Parts', description: 'Find parts by name or UPC.' },
  { title: 'Inventory movements', description: 'Review quantity changes and why they happened.' },
];

export default async function ProcurementPage() {
  await requireMember();

  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto min-h-svh max-w-7xl px-5 py-9 sm:px-8 sm:py-12"
    >
      <h1 className="text-3xl font-semibold tracking-tight">Procurement</h1>
      <p className="mt-2 text-muted-foreground">
        Preview of purchase tracking and inventory. Live records will appear in a future update.
      </p>
      <div className="mt-8 grid gap-4 sm:grid-cols-3">
        {sections.map(({ title, description }) => (
          <Card key={title}>
            <CardHeader>
              <CardTitle>
                <h2>{title}</h2>
              </CardTitle>
              <CardDescription>{description}</CardDescription>
            </CardHeader>
          </Card>
        ))}
      </div>
    </main>
  );
}
