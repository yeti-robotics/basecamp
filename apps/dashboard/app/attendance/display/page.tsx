import { getDisplaySession } from '@/lib/display-auth';
import { Display } from './Display';

export default async function DisplayPage() {
  const session = await getDisplaySession();
  return (
    <Display
      authenticated={session === 'authenticated'}
      initialError={
        session === 'unavailable' ? 'Could not reach Basecamp. Try reloading the page.' : ''
      }
    />
  );
}
