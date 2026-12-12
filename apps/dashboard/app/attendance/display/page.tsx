import { cookies } from 'next/headers';
import { Display } from './Display';

export default async function DisplayPage() {
  const token = (await cookies()).get('attendance_display')?.value;
  if (!token) return <Display authenticated={false} />;

  const api = process.env.API_INTERNAL_URL ?? 'http://localhost:8000';
  try {
    const response = await fetch(`${api}/api/attendance-display/session`, {
      headers: { cookie: `attendance_display=${encodeURIComponent(token)}` },
      cache: 'no-store',
    });
    if (response.status === 401) return <Display authenticated={false} />;
    if (response.ok) return <Display authenticated />;
  } catch {
    // The monitor can still show the unlock form if the API is unavailable.
  }
  return (
    <Display
      authenticated={false}
      initialError="Could not reach Basecamp. Try reloading the page."
    />
  );
}
