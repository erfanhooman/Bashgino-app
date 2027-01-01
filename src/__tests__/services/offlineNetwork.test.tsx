/**
 * T8 — one network subscription, no retry storm, a badge that tells the truth.
 *
 * NetInfo is mocked because the real module needs a native adapter; the shape
 * fed to the listener is the same `NetInfoState` the device produces. The query
 * test then proves the wiring does what it exists for: while `onlineManager`
 * says offline, TanStack Query does not call the endpoint, and the paused fetch
 * resumes in place when the connection returns.
 */
import NetInfo, { type NetInfoState } from "@react-native-community/netinfo";
import { onlineManager, QueryClient } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react-native";

import { OfflineStatusLine } from "@/components/offline/OfflineStatus";
import { startNetworkMonitor } from "@/services/offline/network";
import type { OfflinePackDocument } from "@/services/offline/pack";
import { ThemeProvider } from "@/theme";

jest.mock("@react-native-community/netinfo", () => {
  const listeners = new Set<any>();
  const fetch = jest.fn(async () => ({ isConnected: true, isInternetReachable: true }));
  return {
    __esModule: true,
    default: {
      addEventListener: jest.fn((listener: any) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      }),
      fetch,
      __emit: (snapshot: any) => {
        for (const listener of listeners) listener(snapshot);
      },
      __listeners: listeners,
    },
  };
});

type MockNetInfo = {
  addEventListener: jest.Mock;
  fetch: jest.Mock;
  __emit: (state: Partial<NetInfoState>) => void;
  __listeners: Set<(state: unknown) => void>;
};

const mockNetInfo = NetInfo as unknown as MockNetInfo;

const offlineState = {
  type: "none",
  isConnected: false,
  isInternetReachable: false,
} as NetInfoState;

const onlineState = {
  type: "wifi",
  isConnected: true,
  isInternetReachable: true,
} as NetInfoState;

let stopMonitor: (() => void) | null = null;

beforeEach(() => {
  jest.clearAllMocks();
  mockNetInfo.__listeners.clear();
  onlineManager.setOnline(true);
});

afterEach(() => {
  stopMonitor?.();
  stopMonitor = null;
  onlineManager.setOnline(true);
});

describe("T8 · NetInfo → onlineManager", () => {
  it("subscribes once and flips the app-wide online state", async () => {
    stopMonitor = startNetworkMonitor();
    startNetworkMonitor();

    expect(mockNetInfo.addEventListener).toHaveBeenCalledTimes(1);
    expect(mockNetInfo.fetch).toHaveBeenCalledTimes(1);
    await Promise.resolve();

    mockNetInfo.__emit(offlineState);
    expect(onlineManager.isOnline()).toBe(false);

    // A LAN/emulator API can be reachable while public internet probes fail.
    // Connected-adapter is the signal; a dead API is handled by the outbox.
    mockNetInfo.__emit({
      type: "wifi",
      isConnected: true,
      isInternetReachable: false,
    } as NetInfoState);
    expect(onlineManager.isOnline()).toBe(true);

    mockNetInfo.__emit(onlineState);
    expect(onlineManager.isOnline()).toBe(true);
  });

  it("pauses a fetch offline and resumes the same fetch on reconnect", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: 0 } },
    });
    client.mount();
    const queryFn = jest.fn(async () => "synced");

    onlineManager.setOnline(false);
    const pending = client.fetchQuery({ queryKey: ["paused-fetch"], queryFn });

    // Give the retryer a chance to run; it must be parked on the online gate.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(queryFn).not.toHaveBeenCalled();

    onlineManager.setOnline(true);
    await expect(pending).resolves.toBe("synced");
    expect(queryFn).toHaveBeenCalledTimes(1);

    client.clear();
    client.unmount();
  });

  it("flips the visible badge between online and offline", async () => {
    const pack = {
      v: 1,
      orgId: "org-1",
      clientProfileId: "cp-1",
      planId: "plan-1",
      revision: 1,
      fetchedAt: new Date().toISOString(),
      windowDays: 21,
      today: {},
      schedule: {},
      days: {},
      catalogue: { names: {}, images: {} },
    } as unknown as OfflinePackDocument;

    await render(
      <ThemeProvider>
        <OfflineStatusLine pack={pack} />
      </ThemeProvider>,
    );

    expect(await screen.findByText("آنلاین")).toBeTruthy();

    await act(async () => {
      onlineManager.setOnline(false);
    });
    expect(await screen.findByText("آفلاین")).toBeTruthy();
  });
});
