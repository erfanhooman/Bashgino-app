/**
 * Network state, wired once.
 *
 * NetInfo is the phone's actual answer; TanStack Query's `onlineManager` is what
 * every query and retry reads. Feeding one into the other at bootstrap means an
 * offline retry is paused instead of hammering a radio that has no signal
 * (T8: no retry storm), and the same boolean gates the UI and the submit guard.
 *
 * `startNetworkMonitor` is idempotent: React StrictMode mounts effects twice in
 * development, and two NetInfo subscriptions would write `setOnline` twice for
 * every transition. The first caller owns the subscription; the returned
 * cleanup is safe to call once.
 */
import NetInfo, { type NetInfoState } from "@react-native-community/netinfo";
import { onlineManager } from "@tanstack/react-query";

let stopListening: (() => void) | null = null;

/**
 * A connected adapter is the signal. `isInternetReachable` is deliberately not
 * required: the API may live on the gym's LAN (or the emulator's 10.0.2.2) with
 * no public DNS, and declaring that phone "offline" would disable a perfectly
 * usable connection. A connected network with a dead API is handled by the
 * request failing and the outbox buffering — not by refusing to try.
 *
 * NetInfo reports `isConnected: null` until its first probe finishes; treating
 * that as offline would pause every query on a cold launch, so only a definite
 * `false` means offline.
 */
export function isNetInfoOnline(state: NetInfoState): boolean {
  return state.isConnected !== false;
}

/** Push one NetInfo snapshot into TanStack Query. Returns the applied boolean. */
export function applyNetworkState(state: NetInfoState): boolean {
  const online = isNetInfoOnline(state);
  onlineManager.setOnline(online);
  return online;
}

/**
 * Subscribe NetInfo once and keep `onlineManager` in sync. Safe to call again;
 * returns the one unsubscribe function.
 */
export function startNetworkMonitor(): () => void {
  if (stopListening) return stopListening;

  const subscription = NetInfo.addEventListener(applyNetworkState);
  // The listener is called soon after subscribing, but `fetch` makes the first
  // value deterministic on platforms with a slow initial callback.
  void NetInfo.fetch()
    .then(applyNetworkState)
    .catch(() => undefined);

  stopListening = () => {
    subscription();
    stopListening = null;
  };
  return stopListening;
}

/** Immediate read for event handlers (the hook is for rendering). */
export function isOnlineNow(): boolean {
  return onlineManager.isOnline();
}
