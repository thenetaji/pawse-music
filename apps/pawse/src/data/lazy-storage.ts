import { AppState } from "react-native";
import {
  createJSONStorage,
  type PersistStorage,
  type StorageValue,
} from "zustand/middleware";

import { kv } from "./storage";

const WRITE_MS = 1500;

/**
 * Persist storage that writes a store a moment after it settles, not on every change. The library
 * is megabytes of JSON; serialising it on each tap, like or song change is what made those lag.
 * Pending writes go out when the app leaves the foreground.
 */
export function lazyJSONStorage<S>(): PersistStorage<S> {
  const base = createJSONStorage<S>(() => kv)!;
  const pending = new Map<string, StorageValue<S>>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    if (timer) clearTimeout(timer);
    timer = undefined;
    for (const [k, v] of pending) void base.setItem(k, v);
    pending.clear();
  };
  AppState.addEventListener("change", (s) => {
    if (s !== "active") flush();
  });
  return {
    getItem: (k) => base.getItem(k),
    setItem: (k, v) => {
      pending.set(k, v);
      timer ??= setTimeout(flush, WRITE_MS);
    },
    removeItem: (k) => {
      pending.delete(k);
      return base.removeItem(k);
    },
  };
}
