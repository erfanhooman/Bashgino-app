import { getInvitations } from "@/services/api/endpoints";
import * as client from "@/services/api/client";

jest.mock("@/services/api/client", () => ({
  apiRequest: jest.fn(),
  saveTokens: jest.fn(),
}));

describe("getInvitations endpoint", () => {
  const mockApiRequest = jest.mocked(client.apiRequest);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("passes status string query param to /invitations/?status=...", async () => {
    mockApiRequest.mockResolvedValueOnce([]);
    await getInvitations("org-123", "PENDING");
    expect(mockApiRequest).toHaveBeenCalledWith("/api/v1/invitations/?status=PENDING", {
      orgId: "org-123",
    });
  });

  it("passes role and status filter object to /organizations/invitations/?...", async () => {
    mockApiRequest.mockResolvedValueOnce([]);
    await getInvitations("org-123", { role: "COACH", status: "PENDING" });
    expect(mockApiRequest).toHaveBeenCalledWith(
      "/api/v1/organizations/invitations/?status=PENDING&role=COACH",
      { orgId: "org-123" }
    );
  });
});
