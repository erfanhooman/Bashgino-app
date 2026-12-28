/**
 * The gate's two visible states (ADR-020):
 * - blocked → the update screen replaces the navigator (children absent);
 * - available → a banner sits over the app and can be dismissed.
 */
import { fireEvent, render } from "@testing-library/react-native";
import { Text } from "react-native";

import { AppUpdateGate } from "@/components/appUpdate/AppUpdateGate";
import { openUpdateChannel } from "@/services/appUpdate/service";
import { DEFAULT_STORE_LINKS, type AppConfig } from "@/services/appUpdate/policy";
import { ThemeProvider } from "@/theme";

jest.mock("expo-application", () => ({
  nativeApplicationVersion: "1.0.0",
  nativeBuildVersion: "10000",
}));

jest.mock("@/services/appUpdate/service", () => ({
  openUpdateChannel: jest.fn(async () => true),
}));

jest.mock("@/store/appUpdate", () => ({
  useAppUpdate: (selector: (state: typeof mockUpdateState) => unknown) => selector(mockUpdateState),
}));

const mockUpdateState = {
  status: "blocked" as "idle" | "loading" | "ok" | "available" | "blocked",
  config: null as AppConfig | null,
  dismissed: false,
  refresh: jest.fn(async () => undefined),
  dismiss: jest.fn(async () => undefined),
};

const BLOCKED_CONFIG: AppConfig = {
  policy: {
    platform: "android",
    minSupportedVersion: "1.2.0",
    minSupportedVersionCode: 10200,
    latestVersion: "1.2.0",
    latestVersionCode: 10200,
    messageFa: "برای ادامه باید برنامه را به‌روزرسانی کنید.",
    messageEn: "Update required to continue.",
  },
  storeLinks: DEFAULT_STORE_LINKS,
};

const AVAILABLE_CONFIG: AppConfig = {
  policy: { ...BLOCKED_CONFIG.policy!, minSupportedVersion: "1.0.0", minSupportedVersionCode: 10000, latestVersion: "1.4.0", latestVersionCode: 10400 },
  storeLinks: DEFAULT_STORE_LINKS,
};

const renderGate = () =>
  render(
    <ThemeProvider>
      <AppUpdateGate>
        <Text>محتوای برنامه</Text>
      </AppUpdateGate>
    </ThemeProvider>,
  );

const mockOpenChannel = openUpdateChannel as jest.Mock;

describe("AppUpdateGate", () => {
  beforeEach(() => {
    mockOpenChannel.mockClear();
    mockUpdateState.status = "blocked";
    mockUpdateState.config = BLOCKED_CONFIG;
    mockUpdateState.dismissed = false;
    mockUpdateState.dismiss.mockClear();
    mockUpdateState.refresh.mockClear();
  });

  it("replaces the navigator with the blocking screen when the build is below the floor", async () => {
    const view = await renderGate();
    expect(view.getByTestId("update-required-screen")).toBeTruthy();
    expect(view.queryByText("محتوای برنامه")).toBeNull();
    expect(view.getByText("برای ادامه باید برنامه را به‌روزرسانی کنید.")).toBeTruthy();
    expect(mockUpdateState.refresh).toHaveBeenCalled();
  });

  it("offers a direct download and both stores on the blocking screen", async () => {
    const view = await renderGate();

    await fireEvent.press(view.getByRole("button", { name: "دریافت نسخه جدید" }));
    expect(mockOpenChannel).toHaveBeenLastCalledWith("download", DEFAULT_STORE_LINKS);

    await fireEvent.press(view.getByRole("button", { name: "کافه‌بازار" }));
    expect(mockOpenChannel).toHaveBeenLastCalledWith("bazaar", DEFAULT_STORE_LINKS);

    await fireEvent.press(view.getByRole("button", { name: "مایکت" }));
    expect(mockOpenChannel).toHaveBeenLastCalledWith("myket", DEFAULT_STORE_LINKS);
  });

  it("re-checks on demand from the blocking screen", async () => {
    const view = await renderGate();
    mockUpdateState.refresh.mockClear();
    await fireEvent.press(view.getByRole("button", { name: "بررسی مجدد" }));
    expect(mockUpdateState.refresh).toHaveBeenCalledTimes(1);
  });

  it("renders the app with a dismissible banner when an update is available", async () => {
    mockUpdateState.status = "available";
    mockUpdateState.config = AVAILABLE_CONFIG;

    const view = await renderGate();
    expect(view.getByText("محتوای برنامه")).toBeTruthy();
    expect(view.getByTestId("update-available-banner")).toBeTruthy();
    expect(view.queryByTestId("update-required-screen")).toBeNull();

    await fireEvent.press(view.getByRole("button", { name: "به‌روزرسانی" }));
    expect(mockOpenChannel).toHaveBeenCalledWith("download", DEFAULT_STORE_LINKS);

    await fireEvent.press(view.getByRole("button", { name: "بستن اعلان به‌روزرسانی" }));
    expect(mockUpdateState.dismiss).toHaveBeenCalledTimes(1);
  });

  it("hides the banner once dismissed", async () => {
    mockUpdateState.status = "available";
    mockUpdateState.config = AVAILABLE_CONFIG;
    mockUpdateState.dismissed = true;

    const view = await renderGate();
    expect(view.getByText("محتوای برنامه")).toBeTruthy();
    expect(view.queryByTestId("update-available-banner")).toBeNull();
  });

  it("renders the app normally when the check fails open", async () => {
    mockUpdateState.status = "ok";
    mockUpdateState.config = null;

    const view = await renderGate();
    expect(view.getByText("محتوای برنامه")).toBeTruthy();
    expect(view.queryByTestId("update-required-screen")).toBeNull();
    expect(view.queryByTestId("update-available-banner")).toBeNull();
  });
});
