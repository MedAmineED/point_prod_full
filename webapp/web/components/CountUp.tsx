'use client';

import { useEffect, useRef, useState } from 'react';

// The scoreboard's single entrance: numbers roll up to their value when they first appear or change.
export function CountUp({ value, format }: { value: number | null; format: (n: number | null) => string }) {
  const [shown, setShown] = useState<number | null>(value);
  const from = useRef(0);

  useEffect(() => {
    if (value === null || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setShown(value);
      return;
    }
    const start = performance.now();
    const origin = from.current;
    const duration = 700;
    let frame = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setShown(origin + (value - origin) * eased);
      if (t < 1) frame = requestAnimationFrame(tick);
      else from.current = value;
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);

  return <>{format(shown)}</>;
}
