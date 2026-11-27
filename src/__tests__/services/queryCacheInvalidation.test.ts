import { AppState, type AppStateStatus } from "react-native";
import { QueryClient } from "@tanstack/react-query";
import {
  PLAN_QUERY_KEYS,
  invalidateCoachActivity,
  invalidatePlanQueries,
  invalidateSessionHistory,
  setupAppStatePlanRefresh,
} from "@/services/query";

describe("Plan query cache invalidation & AppState listener", () => {
  it("defines expected plan and workout query keys", () => {
    expect(PLAN_QUERY_KEYS).toContain("today");
    expect(PLAN_QUERY_KEYS).toContain("schedule");
    expect(PLAN_QUERY_KEYS).toContain("training-plans");
    expect(PLAN_QUERY_KEYS).toContain("workout-day");
    expect(PLAN_QUERY_KEYS).toContain("plan-templates");
    expect(PLAN_QUERY_KEYS).toContain("plan-template");
    expect(PLAN_QUERY_KEYS).toContain("dashboard");
  });

  it("invalidates all plan query keys with refetchType active", async () => {
    const mockClient = {
      invalidateQueries: jest.fn().mockResolvedValue(undefined),
    } as unknown as QueryClient;

    await invalidatePlanQueries(mockClient);

    expect(mockClient.invalidateQueries).toHaveBeenCalledTimes(PLAN_QUERY_KEYS.length);
    for (const key of PLAN_QUERY_KEYS) {
      expect(mockClient.invalidateQueries).toHaveBeenCalledWith({
        queryKey: [key],
        refetchType: "active",
      });
    }
  });

  it("subscribes to AppState changes and invalidates queries on transition to active", () => {
    let capturedListener: ((status: AppStateStatus) => void) | null = null;
    const mockRemove = jest.fn();

    const addEventListenerSpy = jest
      .spyOn(AppState, "addEventListener")
      .mockImplementation((event: string, listener: any) => {
        if (event === "change") {
          capturedListener = listener;
        }
        return { remove: mockRemove } as any;
      });

    const mockClient = {
      invalidateQueries: jest.fn().mockResolvedValue(undefined),
    } as unknown as QueryClient;

    // Simulate initial background state
    Object.defineProperty(AppState, "currentState", {
      value: "background",
      configurable: true,
      writable: true,
    });

    const subscription = setupAppStatePlanRefresh(mockClient);
    expect(addEventListenerSpy).toHaveBeenCalledWith("change", expect.any(Function));
    expect(capturedListener).toBeDefined();

    // Transition from background to active
    capturedListener!("active");
    expect(mockClient.invalidateQueries).toHaveBeenCalledTimes(PLAN_QUERY_KEYS.length);

    // Transition from active to background should not re-trigger invalidation
    mockClient.invalidateQueries = jest.fn();
    capturedListener!("background");
    expect(mockClient.invalidateQueries).not.toHaveBeenCalled();

    // Transition from background to active again triggers invalidation
    capturedListener!("active");
    expect(mockClient.invalidateQueries).toHaveBeenCalledTimes(PLAN_QUERY_KEYS.length);

    // Cleanup removes subscription
    subscription.remove();
    expect(mockRemove).toHaveBeenCalled();

    addEventListenerSpy.mockRestore();
  });
});

describe("Coach activity cache invalidation (card #52)", () => {
  it("invalidates the desk summary, the roster and every open dossier", async () => {
    const mockClient = {
      invalidateQueries: jest.fn().mockResolvedValue(undefined),
    } as unknown as QueryClient;

    await invalidateCoachActivity(mockClient, "org-1");

    expect(mockClient.invalidateQueries).toHaveBeenCalledTimes(3);
    expect(mockClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: ["dashboard", "org-1"],
    });
    expect(mockClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: ["clients", "org-1"],
    });
    // Prefix key: covers qk.client("org-1", anyClientId).
    expect(mockClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: ["client", "org-1"],
    });
  });

  it("does nothing without an active workspace", async () => {
    const mockClient = {
      invalidateQueries: jest.fn().mockResolvedValue(undefined),
    } as unknown as QueryClient;

    await invalidateCoachActivity(mockClient, null);

    expect(mockClient.invalidateQueries).not.toHaveBeenCalled();
  });
});

describe("Session history cache invalidation (card #51 follow-up)", () => {
  it("invalidates qk.sessions for the active workspace with refetchType active", async () => {
    const mockClient = {
      invalidateQueries: jest.fn().mockResolvedValue(undefined),
    } as unknown as QueryClient;

    await invalidateSessionHistory("org-1", mockClient);

    expect(mockClient.invalidateQueries).toHaveBeenCalledTimes(1);
    expect(mockClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: ["sessions", "org-1"],
      refetchType: "active",
    });
  });

  it("does nothing without an active workspace", async () => {
    const mockClient = {
      invalidateQueries: jest.fn().mockResolvedValue(undefined),
    } as unknown as QueryClient;

    await invalidateSessionHistory(null, mockClient);

    expect(mockClient.invalidateQueries).not.toHaveBeenCalled();
  });
});
