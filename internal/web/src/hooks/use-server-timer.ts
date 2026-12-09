import { useEffect, useState } from "react";

import type { TimerKind, TimerState } from "@/quiz-wire.gen";

/** Client-smoothed view of an active server-authoritative countdown timer. */
export interface LiveTimerState {
  active: boolean;
  kind: TimerKind | null;
  progress: number;
  remainingSec: number;
  ceilSec: number;
  expired: boolean;
}

const IDLE_TIMER: LiveTimerState = {
  active: false,
  kind: null,
  progress: 0,
  remainingSec: 0,
  ceilSec: 0,
  expired: false,
};

interface TimerTick {
  seq: number;
  remainingMs: number;
}

/**
 * Smoothly interpolates a server TimerState at 60fps using local monotonic time anchored to
 * remaining_ms so client clock skew never shifts the countdown.
 */
export const useServerTimer = (timer: TimerState | undefined) => {
  const [tick, setTick] = useState<TimerTick>({ seq: -1, remainingMs: 0 });
  const seq = timer?.seq ?? -1;
  const expired = timer?.expired === true;
  const initialRemainingMs = timer?.remaining_ms ?? 0;

  useEffect(() => {
    let frameId = 0;

    if (seq > 0 && !expired && initialRemainingMs > 0) {
      const deadline = performance.now() + initialRemainingMs;

      const step = (now: number) => {
        const nextRemaining = Math.max(0, deadline - now);
        setTick({ seq, remainingMs: nextRemaining });

        if (nextRemaining > 0) {
          frameId = requestAnimationFrame(step);
        }
      };

      frameId = requestAnimationFrame(step);
    }

    return () => {
      cancelAnimationFrame(frameId);
    };
  }, [seq, expired, initialRemainingMs]);

  if (!timer) {
    return IDLE_TIMER;
  }

  const rawRemainingMs =
    tick.seq === timer.seq ? tick.remainingMs : timer.remaining_ms;

  const remainingMs = expired ? 0 : Math.max(0, rawRemainingMs);
  const durationMs = Math.max(1, timer.duration_ms);

  const progress = expired
    ? 1
    : Math.max(0, Math.min(1, 1 - remainingMs / durationMs));

  const remainingSec = remainingMs / 1000;

  return {
    active: true,
    kind: timer.kind,
    progress,
    remainingSec,
    ceilSec: Math.max(0, Math.ceil(remainingSec)),
    expired,
  };
};
