import 'server-only';
import { ServerValidateError } from '@tanstack/react-form-nextjs';
import { refresh } from 'next/cache';
import { apiFetch } from './api-server';

// Restrict the field names before TanStack decodes nested FormData paths.
export function fields(data: FormData, ...names: string[]) {
  const selected = new FormData();
  if (!(data instanceof FormData)) return selected;
  for (const name of names) {
    const entries = data.getAll(name);
    if (entries.length === 1 && typeof entries[0] === 'string') selected.set(name, entries[0]);
  }
  return selected;
}

// Only domain actions supply paths. The API authenticates the request cookie and
// checks write permissions against the current database state on every call.
export async function writeForm(
  path: string,
  method: 'POST' | 'PATCH' | 'PUT',
  body: object | Promise<object>,
  fallback: string,
) {
  try {
    const response = await apiFetch(path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(await body),
      redirect: 'error',
    });
    if (response.ok) {
      refresh();
      return null;
    }
    if (response.status === 503 && path === '/api/seasons' && method === 'POST') {
      return 'Season creation is temporarily unavailable. Wait a minute and try again.';
    }
    if ([400, 403, 404, 409].includes(response.status)) {
      const error = await response.json();
      if (typeof error?.message === 'string' && error.message) return error.message as string;
    }
  } catch (error) {
    if (error instanceof ServerValidateError) {
      const message = error.formState.errors[0];
      if (typeof message === 'string') return message;
    }
  }
  return fallback;
}
