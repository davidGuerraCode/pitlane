import { useSyncExternalStore } from "react";

/**
 * The live preview's position in source seconds, shared with the timelines. A store rather than React state, so
 * 30 updates a second re-render only the timelines that read it, not the whole project page.
 */
let time: number | null = null;
const listeners = new Set<() => void>();
let seeker: ((sec: number) => void) | null = null;

export const playhead = {
  get: () => time,
  set(sec: number | null) {
    time = sec;
    for (const l of listeners) l();
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  /** Move the live preview to a source time (no-op while no player is mounted). */
  seek: (sec: number) => seeker?.(sec),
  /** The mounted player registers how to seek; returns the unregister function. */
  onSeek(f: (sec: number) => void) {
    seeker = f;
    return () => {
      if (seeker === f) seeker = null;
    };
  },
};

export const usePlayhead = () => useSyncExternalStore(playhead.subscribe, playhead.get);
