import Link from 'next/link';

export function Brand() {
  return (
    <Link
      href="/"
      aria-label="Basecamp home"
      className="inline-flex items-center gap-2.5 font-semibold tracking-tight"
    >
      <span>
        Basecamp
        <span className="ml-2 rounded border px-1.5 py-0.5 font-mono text-[10px] font-normal tracking-normal text-muted-foreground">
          3506
        </span>
      </span>
    </Link>
  );
}
