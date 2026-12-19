export async function saveRosterChange(
  path: string,
  method: 'PATCH' | 'POST' | 'PUT',
  body?: unknown,
) {
  const response = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => {
    throw new Error('The change could not be saved. Check your connection and try again.');
  });
  if (response.ok) return;
  const result = await response.json().catch(() => null);
  throw new Error(
    typeof result?.message === 'string' && result.message
      ? result.message
      : 'The change could not be saved.',
  );
}
