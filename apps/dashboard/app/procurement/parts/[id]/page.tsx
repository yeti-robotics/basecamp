import Link from 'next/link';
import { getProcurementPart } from '@/lib/procurement-server';
import { requireMember } from '@/lib/require-member';
import { PartStatus } from '../../Parts';

export default async function PartPage({ params }: { params: Promise<{ id: string }> }) {
  await requireMember();
  const { id } = await params;
  const numericId = /^[1-9]\d*$/.test(id) ? Number(id) : NaN;
  const detail = Number.isSafeInteger(numericId) ? await getProcurementPart(numericId) : null;
  return (
    <main id="main-content" tabIndex={-1} className="dashboard-page min-h-svh">
      <Link href="/procurement">Back to procurement</Link>
      {detail ? (
        <>
          <h1 className="text-3xl font-semibold tracking-tight">{detail.part.name}</h1>
          <p>{detail.part.partNumber}</p>
          <PartStatus detail={detail} />
        </>
      ) : (
        <p role="alert">Part could not be loaded.</p>
      )}
    </main>
  );
}
