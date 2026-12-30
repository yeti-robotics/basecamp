'use client';

import type { ManufacturingDetail, ManufacturingList } from '@repo/contracts/procurement';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useServerMutation } from '@/lib/use-server-mutation';

async function write(path: string, method: 'POST' | 'PATCH', data: object) {
  const response = await fetch(`/api/procurement/parts${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(
      typeof error?.message === 'string' ? error.message : 'Could not save the part. Try again.',
    );
  }
  return response.json();
}

export function Parts({ view }: { view: ManufacturingList }) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [partNumber, setPartNumber] = useState('');
  const router = useRouter();
  const mutation = useServerMutation({
    mutationFn: () => write('', 'POST', { name, partNumber, source: 'manufactured' }),
    onSuccess: () => {
      setAdding(false);
      setName('');
      setPartNumber('');
      router.refresh();
    },
  });
  return (
    <section className="mt-8 space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-semibold">Parts</h2>
        {view.canManage && (
          <button type="button" onClick={() => setAdding(true)}>
            Add part
          </button>
        )}
      </div>
      {adding && (
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!mutation.isPending) mutation.mutate();
          }}
        >
          <label className="block">
            Part name
            <input
              className="block border p-2"
              required
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label className="block">
            Part number
            <input
              className="block border p-2"
              required
              value={partNumber}
              onChange={(event) => setPartNumber(event.target.value)}
            />
          </label>
          <label className="block">
            Source
            <select className="block border p-2" defaultValue="manufactured">
              <option value="manufactured">Manufactured</option>
            </select>
          </label>
          {mutation.error && <p role="alert">{mutation.error.message}</p>}
          <button type="submit" disabled={mutation.isPending}>
            Create part
          </button>
        </form>
      )}
      {view.items.length === 0 ? (
        <p>No parts yet.</p>
      ) : (
        <ul>
          {view.items.map((part) => (
            <li key={part.id}>
              <Link className="underline" href={`/procurement/parts/${part.id}`}>
                {part.name}
              </Link>{' '}
              — {part.quantityOnHand} on hand
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function PartStatus({ detail }: { detail: ManufacturingDetail }) {
  const router = useRouter();
  const [status, setStatus] = useState(detail.part.status ?? 'designing');
  const [quantity, setQuantity] = useState('');
  const mutation = useServerMutation({
    mutationFn: () =>
      write(`/${detail.part.id}/status`, 'PATCH', {
        status,
        ...(status === 'complete' ? { completedQuantity: Number(quantity) } : {}),
      }),
    onSuccess: () => {
      setQuantity('');
      router.refresh();
    },
  });
  return (
    <>
      <p>{detail.part.quantityOnHand} on hand</p>
      <p>Current status: {detail.part.status}</p>
      {detail.canManage &&
        detail.part.source === 'manufactured' &&
        detail.part.status !== 'complete' && (
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (!mutation.isPending) mutation.mutate();
            }}
          >
            <label className="block">
              Manufacturing status
              <select
                className="block border p-2"
                value={status}
                onChange={(event) => setStatus(event.target.value)}
              >
                <option value="designing">Designing</option>
                <option value="ready">Ready</option>
                <option value="in_progress">In progress</option>
                <option value="complete">Complete</option>
              </select>
            </label>
            {status === 'complete' && (
              <label className="block">
                Completed quantity
                <input
                  className="block border p-2"
                  type="number"
                  min="1"
                  max="2147483647"
                  required
                  value={quantity}
                  onChange={(event) => setQuantity(event.target.value)}
                />
              </label>
            )}
            {mutation.error && <p role="alert">{mutation.error.message}</p>}
            <button type="submit" disabled={mutation.isPending}>
              Save status
            </button>
          </form>
        )}
      <h2 className="mt-6 text-xl font-semibold">Inventory movements</h2>
      {detail.movements.length ? (
        <ul>
          {detail.movements.map((movement) => (
            <li key={movement.id}>
              {movement.reason}: {movement.quantity}
            </li>
          ))}
        </ul>
      ) : (
        <p>No movements yet.</p>
      )}
    </>
  );
}
