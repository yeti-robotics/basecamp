'use client';

import { generateAttendanceCode } from '@repo/attendance-code';
import { CircleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';

import { Countdown } from './Countdown';

type CodeDisplayProps = {
  secret: string;
  expiresAt: number;
  onExpired: () => void;
};

export function CodeDisplay({ secret, expiresAt, onExpired }: CodeDisplayProps) {
  const [code, setCode] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(30);

  useEffect(() => {
    let active = true;
    let lastStep = -1;
    let expired = false;

    const tick = () => {
      const now = Date.now();
      if (now >= expiresAt) {
        if (!expired) {
          expired = true;
          setCode(null);
          onExpired();
        }
        return;
      }

      const step = Math.floor(now / 30_000);
      setSecondsLeft(30 - Math.floor((now % 30_000) / 1_000));
      if (step === lastStep) return;
      lastStep = step;
      setCode(null);
      void generateAttendanceCode(secret, now)
        .then((nextCode) => {
          if (active && !expired && step === Math.floor(Date.now() / 30_000)) {
            setFailed(false);
            setCode(nextCode);
          }
        })
        .catch(() => {
          if (active && !expired && step === lastStep) setFailed(true);
        });
    };

    tick();
    const interval = window.setInterval(tick, 250);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [secret, expiresAt, onExpired]);

  return (
    <div className="grid w-full max-w-[min(56rem,105dvh)] gap-[clamp(1rem,3dvh,2rem)] text-center">
      <h1 className="text-xl font-medium tracking-tight sm:text-3xl [@media(max-height:420px)]:sr-only">
        Facility code
      </h1>
      <div>
        <p aria-live="polite" aria-atomic="true" className="sr-only">
          {code}
        </p>
        <div aria-hidden="true" className="grid grid-cols-4 gap-[clamp(0.5rem,1vw,1.25rem)]">
          {[0, 1, 2, 3].map((slot) => (
            <span
              key={slot}
              className="grid aspect-[4/5] place-items-center rounded-xl bg-card font-mono text-[min(18vw,21dvh,11rem)] leading-none font-semibold ring-1 ring-foreground/10 sm:rounded-2xl"
            >
              {code?.[slot] ?? '·'}
            </span>
          ))}
        </div>
      </div>
      {failed ? (
        <p role="alert" className="flex items-center justify-center gap-2 text-destructive">
          <CircleAlert aria-hidden="true" className="size-5" />
          Could not load the code. Try reloading the page.
        </p>
      ) : (
        <Countdown secondsLeft={secondsLeft} />
      )}
    </div>
  );
}
