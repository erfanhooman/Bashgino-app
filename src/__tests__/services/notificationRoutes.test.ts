import { mapTargetRoute } from "@/services/notifications/routes";

/**
 * Card #49 / M2 — tap routing.
 *
 * The API's `target_route` is a web path. These cases are the exact families the
 * backend emits today (billing, training, nutrition, progress, support), plus
 * the one web-only surface the phone must not try to open.
 */
describe("notification target → expo route", () => {
  it("maps the subscription-status target to the billing screen", () => {
    expect(mapTargetRoute("/billing")).toBe("/billing");
  });

  it("strips the web locale prefix and maps today's workout to the hub", () => {
    expect(mapTargetRoute("/fa/workout/today")).toBe("/workout");
    expect(mapTargetRoute("/fa/nutrition")).toBe("/nutrition");
    expect(mapTargetRoute("/fa/progress")).toBe("/progress");
  });

  it("keeps deep links the native app implements", () => {
    expect(mapTargetRoute("/fa/clients/client-1")).toBe("/clients/client-1");
    expect(mapTargetRoute("/support/ticket-1")).toBe("/support/ticket-1");
    expect(mapTargetRoute("/training/plans/plan-1")).toBe("/training/plans/plan-1");
    expect(mapTargetRoute("/nutrition/plans/plan-1")).toBe("/nutrition/plans/plan-1");
    expect(mapTargetRoute("/workout/history")).toBe("/workout/history");
  });

  it("drops query strings, hashes and trailing slashes", () => {
    expect(mapTargetRoute("/billing/?tab=plans#top")).toBe("/billing");
    expect(mapTargetRoute("  /notifications  ")).toBe("/notifications");
  });

  it("accepts the app scheme but rejects external URLs", () => {
    expect(mapTargetRoute("bashgino://notifications")).toBe("/notifications");
    expect(mapTargetRoute("https://bashgino.ir/fa/workout/today")).toBeNull();
  });

  it("returns null for web-only and unknown targets", () => {
    expect(mapTargetRoute("/superadmin/tickets/ticket-1")).toBeNull();
    expect(mapTargetRoute("/finance/ledger")).toBeNull();
    expect(mapTargetRoute("/")).toBeNull();
    expect(mapTargetRoute(null)).toBeNull();
    expect(mapTargetRoute("")).toBeNull();
  });
});
