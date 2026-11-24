import { useSession } from "@/store/session";
import * as api from "@/services/api/endpoints";
import type { User } from "@bashgino/types";

jest.mock("@/services/api/endpoints", () => ({
  updateMe: jest.fn(),
  getMe: jest.fn(),
  getMyOrganizations: jest.fn(),
  logout: jest.fn(),
}));

jest.mock("@/services/api/client", () => ({
  loadTokens: jest.fn().mockResolvedValue({ access: "test-token", refresh: "test-refresh" }),
  clearTokens: jest.fn().mockResolvedValue(undefined),
  setSessionExpiredHandler: jest.fn(),
  ApiError: class ApiError extends Error {
    status: number;
    constructor(message: string, status: number = 400) {
      super(message);
      this.status = status;
    }
  },
}));

jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem: jest.fn().mockResolvedValue(null),
  setItem: jest.fn().mockResolvedValue(undefined),
  removeItem: jest.fn().mockResolvedValue(undefined),
}));

const initialMockUser: User = {
  id: "usr_123",
  full_name: "رضا محمدی",
  email: "reza@example.com",
  phone_number: "09121112233",
  is_active: true,
  is_platform_admin: false,
  onboarding_status: "ACTIVE",
  onboarding_step: 4,
  phone_verified: true,
  role: "COACH",
  account_type: "COACH",
  last_login_at: null,
  created_at: "2026-01-01T00:00:00Z",
  profile: {
    id: "prof_123",
    bio: "مربی بدنسازی",
    avatar_url: null,
  },
  bio: "مربی بدنسازی",
  avatar_url: null,
};

describe("useSession profile updates and sync", () => {
  beforeEach(() => {
    useSession.setState({
      status: "authenticated",
      user: { ...initialMockUser },
      workspaces: [],
      activeOrg: null,
      bootstrapError: null,
    });
    jest.clearAllMocks();
  });

  it("updateUser updates the local session state synchronously", () => {
    const { updateUser } = useSession.getState();
    updateUser({
      full_name: "رضا محمدی جدید",
      email: "reza.new@example.com",
      bio: "بیوگرافی تازه",
      avatar_url: "https://minio.example.com/avatar.jpg",
    });

    const state = useSession.getState();
    expect(state.user?.full_name).toBe("رضا محمدی جدید");
    expect(state.user?.email).toBe("reza.new@example.com");
    expect(state.user?.bio).toBe("بیوگرافی تازه");
    expect(state.user?.avatar_url).toBe("https://minio.example.com/avatar.jpg");
    expect(state.user?.profile?.bio).toBe("بیوگرافی تازه");
    expect(state.user?.profile?.avatar_url).toBe("https://minio.example.com/avatar.jpg");
  });

  it("updateMe calls api.updateMe and updates session state immediately", async () => {
    const updatedUserResponse: User = {
      ...initialMockUser,
      full_name: "رضا محمدی به‌روزشده",
      email: "reza.updated@example.com",
      bio: "بیوگرافی مربی ارشد",
      profile: {
        id: "prof_123",
        bio: "بیوگرافی مربی ارشد",
        avatar_url: null,
      },
    };

    (api.updateMe as jest.Mock).mockResolvedValueOnce(updatedUserResponse);

    const { updateMe } = useSession.getState();
    const result = await updateMe({
      full_name: "رضا محمدی به‌روزشده",
      email: "reza.updated@example.com",
      bio: "بیوگرافی مربی ارشد",
    });

    expect(api.updateMe).toHaveBeenCalledWith({
      full_name: "رضا محمدی به‌روزشده",
      email: "reza.updated@example.com",
      bio: "بیوگرافی مربی ارشد",
    });

    expect(result.full_name).toBe("رضا محمدی به‌روزشده");

    const state = useSession.getState();
    expect(state.user?.full_name).toBe("رضا محمدی به‌روزشده");
    expect(state.user?.email).toBe("reza.updated@example.com");
    expect(state.user?.bio).toBe("بیوگرافی مربی ارشد");
    expect(state.user?.profile?.bio).toBe("بیوگرافی مربی ارشد");
  });
});
