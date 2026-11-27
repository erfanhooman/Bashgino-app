import { onlineManager } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";

/**
 * Re-render on connectivity changes.
 *
 * `onlineManager` is the single source of truth (NetInfo writes it at
 * bootstrap), so components do not need a second provider or their own NetInfo
 * listener. The server snapshot keeps the web render deterministic.
 */
export function useOnlineStatus(): boolean {
  return useSyncExternalStore(
    (onChange) => onlineManager.subscribe(() => onChange()),
    () => onlineManager.isOnline(),
    () => true,
  );
}
