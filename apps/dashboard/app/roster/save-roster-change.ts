export async function saveRosterChange(
  path: string,
  method: 'PATCH' | 'POST' | 'PUT',
  body?: unknown,
): Promise<string | null> {
  try {
    const response = await fetch(path, {
      method,
      ...(body === undefined
        ? {}
        : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
    if (!response.ok) {
      const result = await response.json().catch(() => null);
      return typeof result?.message === 'string' && result.message
        ? result.message
        : 'The change could not be saved.';
    }
    return null;
  } catch {
    return 'The change could not be saved. Check your connection and try again.';
  }
}
