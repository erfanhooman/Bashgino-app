/**
 * Card #51 follow-up — outbox flush invalidates the history query.
 *
 * A workout queued offline is a promise; when the bridge drains it, the POST
 * creates a real session server-side. The trainee's open history screen
 * (`useWorkoutSessions`, key `qk.sessions(orgId)`) must refetch immediately
 * instead of serving its pre-flush list for up to the 30s staleTime. The plan
 * invalidation that already existed stays in place.
 */
import { render, waitFor } from "@testing-library/react-native";

import { OfflineSyncBridge } from "@/components/offline/OfflineSyncBridge";
import { flushWorkoutOutbox } from "@/services/offline/outbox";
import { syncOfflinePack } from "@/services/offline/pack";
import { queryClient } from "@/services/query";

const mockShow = jest.fn();

jest.mock("@/hooks/useOnlineStatus", () => ({
  useOnlineStatus: () => true,
}));

jest.mock("@/store/session", () => ({
  useSession: () => "authenticated",
  useOrgId: () => "org-1",
  useRole: () => "CLIENT",
}));

jest.mock("@/components/ui/overlay", () => ({
  useSnackbar: () => ({ show: mockShow }),
}));

jest.mock("@/services/offline/outbox", () => ({
  flushWorkoutOutbox: jest.fn(),
}));

jest.mock("@/services/offline/pack", () => ({
  syncOfflinePack: jest.fn(),
}));

const mockFlush = jest.mocked(flushWorkoutOutbox);
const mockSyncPack = jest.mocked(syncOfflinePack);

describe("OfflineSyncBridge · flush invalidates the session history", () => {
  let invalidateSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    mockSyncPack.mockResolvedValue(undefined as never);
    invalidateSpy = jest
      .spyOn(queryClient, "invalidateQueries")
      .mockResolvedValue(undefined);
  });

  afterEach(() => {
    invalidateSpy.mockRestore();
  });

  it("invalidates qk.sessions after a successful flush, next to the plan keys", async () => {
    mockFlush.mockResolvedValue({ synced: 1, pending: 0, offline: false });

    render(<OfflineSyncBridge />);

    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ["sessions", "org-1"],
        refetchType: "active",
      });
    });

    // Existing behaviour must survive: the plan surfaces still refresh.
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["today"],
      refetchType: "active",
    });
    expect(mockShow).toHaveBeenCalled();
  });

  it("leaves the history cache alone when nothing was flushed", async () => {
    mockFlush.mockResolvedValue({ synced: 0, pending: 0, offline: false });

    render(<OfflineSyncBridge />);

    await waitFor(() => expect(mockSyncPack).toHaveBeenCalled());

    expect(invalidateSpy).not.toHaveBeenCalledWith(
      expect.objectContaining({ queryKey: ["sessions", "org-1"] }),
    );
  });
});
