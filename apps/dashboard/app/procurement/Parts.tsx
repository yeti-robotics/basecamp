'use client';

import type { ManufacturingDetail, ManufacturingList } from '@repo/contracts/procurement';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { dateFormatterByZone } from '@/lib/team-time-zone';
import { useServerMutation } from '@/lib/use-server-mutation';
import { useTeamTimeZone } from '@/lib/use-team-time-zone';

const historyDate = dateFormatterByZone('en-US', { dateStyle: 'medium', timeStyle: 'short' });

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
  const [source, setSource] = useState('manufactured');
  const [upc, setUpc] = useState('');
  const router = useRouter();
  const mutation = useServerMutation({
    mutationFn: () =>
      write('', 'POST', { name, partNumber, source, ...(source === 'purchased' ? { upc } : {}) }),
    onSuccess: () => {
      setAdding(false);
      setName('');
      setPartNumber('');
      setUpc('');
      setSource('manufactured');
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
            <select
              className="block border p-2"
              value={source}
              onChange={(event) => setSource(event.target.value)}
            >
              <option value="manufactured">Manufactured</option>
              <option value="purchased">Purchased</option>
            </select>
          </label>
          {source === 'purchased' && (
            <label className="block">
              UPC
              <input
                className="block border p-2"
                required
                value={upc}
                onChange={(event) => setUpc(event.target.value)}
              />
            </label>
          )}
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
  const { teamZone, zoneLabel } = useTeamTimeZone();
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
      <p>Revision: {detail.part.revision ?? 'Not set'}</p>
      {detail.part.category && <p>Category: {detail.part.category}</p>}
      {detail.part.description && <p>{detail.part.description}</p>}
      {detail.canManage && <EditDetails part={detail.part} />}
      <section className="mt-6">
        <h2 className="text-xl font-semibold">Revision history</h2>
        {detail.revisions.length ? (
          <ul>
            {detail.revisions.map((entry) => (
              <li key={entry.id}>
                {entry.name} — Revision {entry.revision ?? 'not set'}
                {entry.category && <> — {entry.category}</>}
                {entry.description && <> — {entry.description}</>}
                {entry.upc && <> — UPC {entry.upc}</>} — {entry.actor ?? 'Existing record'} —{' '}
                <time dateTime={entry.changedAt}>
                  {historyDate(teamZone).format(new Date(entry.changedAt))} {zoneLabel}
                </time>
              </li>
            ))}
          </ul>
        ) : (
          <p>No revision history yet.</p>
        )}
      </section>
      {detail.part.status && <p>Current status: {detail.part.status}</p>}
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
      {detail.part.source === 'purchased' && <PartOrders detail={detail} />}
      <h2 className="mt-6 text-xl font-semibold">Inventory movements</h2>
      {detail.canManage && <Adjustment partId={detail.part.id} />}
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

async function writeOrder(path: string, method: 'POST' | 'PATCH', data: object) {
  const response = await fetch(`/api/procurement/orders${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(
      typeof error?.message === 'string' ? error.message : 'Could not save the order. Try again.',
    );
  }
  return response.json();
}

function PartOrders({ detail }: { detail: ManufacturingDetail }) {
  const [seller, setSeller] = useState('');
  const [quantity, setQuantity] = useState('');
  const router = useRouter();
  const create = useServerMutation({
    mutationFn: () =>
      writeOrder('', 'POST', { partId: detail.part.id, seller, quantity: Number(quantity) }),
    onSuccess: () => {
      setSeller('');
      setQuantity('');
      router.refresh();
    },
  });
  const transition = useServerMutation({
    mutationFn: (input: { id: number; status: string }) =>
      writeOrder(`/${input.id}/status`, 'PATCH', { status: input.status }),
    onSuccess: () => router.refresh(),
  });
  const actions: Record<string, { label: string; status: string }> = {
    requested: { label: 'Approve order', status: 'approved' },
    approved: { label: 'Mark ordered', status: 'ordered' },
    ordered: { label: 'Receive order', status: 'received' },
  };
  return (
    <section className="mt-6 space-y-3">
      <h2 className="text-xl font-semibold">Orders</h2>
      {detail.canRequest && (
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!create.isPending) create.mutate();
          }}
        >
          <label className="block">
            Seller
            <input
              className="block border p-2"
              required
              value={seller}
              onChange={(event) => setSeller(event.target.value)}
            />
          </label>
          <label className="block">
            Order quantity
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
          {create.error && <p role="alert">{create.error.message}</p>}
          <button type="submit" disabled={create.isPending}>
            Request order
          </button>
        </form>
      )}
      {transition.error && <p role="alert">{transition.error.message}</p>}
      {detail.orders.length ? (
        <ul>
          {detail.orders.map((order) => {
            const action = actions[order.state];
            return (
              <li key={order.id}>
                {order.seller} — {order.quantity} — <span>{order.state}</span>
                {detail.canManage && action && (
                  <button
                    type="button"
                    disabled={transition.isPending}
                    onClick={() => transition.mutate({ id: order.id, status: action.status })}
                  >
                    {action.label}
                  </button>
                )}
                {detail.canManage && action && (
                  <button
                    type="button"
                    disabled={transition.isPending}
                    onClick={() => transition.mutate({ id: order.id, status: 'cancelled' })}
                  >
                    Cancel order
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p>No orders yet.</p>
      )}
    </section>
  );
}

function Adjustment({ partId }: { partId: number }) {
  const [delta, setDelta] = useState('');
  const [reason, setReason] = useState('');
  const router = useRouter();
  const mutation = useServerMutation({
    mutationFn: () => write(`/${partId}/movements`, 'POST', { delta: Number(delta), reason }),
    onSuccess: () => {
      setDelta('');
      setReason('');
      router.refresh();
    },
  });
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (!mutation.isPending) mutation.mutate();
      }}
    >
      <label className="block">
        Quantity change
        <input
          className="block border p-2"
          type="number"
          min="-2147483647"
          max="2147483647"
          required
          value={delta}
          onChange={(event) => setDelta(event.target.value)}
        />
      </label>
      <label className="block">
        Reason
        <input
          className="block border p-2"
          required
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
      </label>
      {mutation.error && <p role="alert">{mutation.error.message}</p>}
      <button type="submit" disabled={mutation.isPending}>
        Record adjustment
      </button>
    </form>
  );
}

function EditDetails({ part }: { part: ManufacturingDetail['part'] }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(part.name);
  const [description, setDescription] = useState(part.description ?? '');
  const [revision, setRevision] = useState(part.revision ?? '');
  const [category, setCategory] = useState(part.category ?? '');
  const [upc, setUpc] = useState(part.upc ?? '');
  const [version, setVersion] = useState(part.version);
  const router = useRouter();
  const mutation = useServerMutation({
    mutationFn: () =>
      write(`/${part.id}`, 'PATCH', { name, description, revision, category, upc, version }),
    onSuccess: () => {
      setEditing(false);
      router.refresh();
    },
  });
  if (!editing)
    return (
      <button
        type="button"
        onClick={() => {
          setName(part.name);
          setDescription(part.description ?? '');
          setRevision(part.revision ?? '');
          setCategory(part.category ?? '');
          setUpc(part.upc ?? '');
          setVersion(part.version);
          setEditing(true);
        }}
      >
        Edit details
      </button>
    );
  return (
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
        Description
        <textarea
          className="block border p-2"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
      </label>
      <label className="block">
        Revision
        <input
          className="block border p-2"
          value={revision}
          onChange={(event) => setRevision(event.target.value)}
        />
      </label>
      <label className="block">
        Category
        <input
          className="block border p-2"
          value={category}
          onChange={(event) => setCategory(event.target.value)}
        />
      </label>
      {part.source === 'purchased' && (
        <label className="block">
          UPC
          <input
            className="block border p-2"
            required
            value={upc}
            onChange={(event) => setUpc(event.target.value)}
          />
        </label>
      )}
      {mutation.error && <p role="alert">{mutation.error.message}</p>}
      <button type="submit" disabled={mutation.isPending}>
        Save details
      </button>
    </form>
  );
}
