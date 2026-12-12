function Yeti({ stepping }: { stepping: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="currentColor"
      shapeRendering="crispEdges"
      className="size-10 sm:size-[60px]"
    >
      <path className="text-yeti-blue" d="M3 2h2v2h2v3H3zM15 4h2V2h2v5h-4z" />
      <path d="M8 1h4v1h3v2h2v7h1v2h1v4h-3v-2h-1v3H5v-4H4v3H1v-5h2v-2h2V5h1V3h2z" />
      <path className="text-yeti-blue" d="M9 5h7v1h1v4H8V6h1zM1 15h3v2H1zM16 15h3v2h-3z" />
      <path className="text-background" d="M10 6h1v2h-1zM15 6h1v2h-1zM12 9h2v1h-2z" />
      <path className="text-primary" d="M5 11h11v2H5zM2 12h5v2H2zM0 13h3v2H0z" />
      <path d={stepping ? 'M4 17h5v2H4zM12 17h5v3h-5z' : 'M6 17h5v3H6zM11 17h4v2h-4z'} />
    </svg>
  );
}

export function Countdown({ secondsLeft }: { secondsLeft: number }) {
  const progress = (30 - secondsLeft) / 30;
  // Snap back to the start when the code changes.
  const stepMotion = progress
    ? 'motion-safe:transition-transform motion-safe:duration-300 motion-safe:ease-out'
    : '';

  return (
    <div className="grid gap-3 [@media(max-height:420px)]:gap-1">
      <div aria-hidden="true" className="grid gap-1">
        <div className="overflow-hidden pr-10 motion-reduce:hidden sm:pr-[60px]">
          <div className={stepMotion} style={{ transform: `translateX(${progress * 100}%)` }}>
            <Yeti stepping={secondsLeft % 2 === 1} />
          </div>
        </div>
        <div className="h-1 overflow-hidden rounded-full bg-muted">
          <div
            className={`h-full origin-left rounded-full bg-yeti-blue ${stepMotion}`}
            style={{ transform: `scaleX(${progress})` }}
          />
        </div>
      </div>
      <p role="timer" className="text-muted-foreground sm:text-xl">
        New code in{' '}
        <span className="inline-block min-w-[3ch] text-left font-medium tabular-nums text-foreground">
          {secondsLeft}s
        </span>
      </p>
    </div>
  );
}
