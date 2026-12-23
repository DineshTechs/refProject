"use client";

import { useCallback, useState, useSyncExternalStore } from "react";

const values = new Map<string, unknown>();
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

/**
 * useState that survives moving to another admin page and back (not a reload).
 * Work started on a page goes on after leaving it; with this its result is there
 * on return instead of being set on a page that no longer exists.
 */
export function useKeptState<T>(key: string, initial: T): [T, (value: T) => void] {
  const [first] = useState(initial);
  const value = useSyncExternalStore(
    subscribe,
    () => (values.has(key) ? (values.get(key) as T) : first),
    () => first,
  );
  const set = useCallback(
    (next: T) => {
      values.set(key, next);
      listeners.forEach((fn) => fn());
    },
    [key],
  );
  return [value, set];
}
