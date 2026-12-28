import { useSyncExternalStore } from "react";
import { read, write } from "./storage";

/** A value kept in localStorage and shared by every component and open tab. */
export function createStore<T>(key: string, initial: T, load: () => T = () => read(key, initial)) {
  let value: T = initial;
  let loaded = false;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());
  const get = () => {
    if (!loaded && typeof window !== "undefined") {
      loaded = true;
      value = load();
    }
    return value;
  };
  const set = (next: T | ((v: T) => T)) => {
    value = typeof next === "function" ? (next as (v: T) => T)(get()) : next;
    loaded = true;
    write(key, value);
    emit();
  };
  if (typeof window !== "undefined")
    window.addEventListener("storage", (e) => {
      if (e.key === key || e.key === null) {
        value = read(key, initial);
        emit();
      }
    });
  const subscribe = (l: () => void) => {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  };
  // Pages built ahead of time know nothing about this visitor, so they start from the initial value.
  const use = () => useSyncExternalStore(subscribe, get, () => initial);
  return { get, set, use };
}
