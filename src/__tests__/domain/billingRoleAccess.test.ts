import type { MembershipRole, OrganizationType } from "@bashgino/types";

function canManageBilling(role?: MembershipRole, orgType?: OrganizationType): boolean {
  return role === "ORG_ADMIN" || (role === "COACH" && orgType === "SOLO_STUDIO");
}

describe("Billing Role Access & Isolation", () => {
  it("allows gym owner (ORG_ADMIN) to manage billing in GYM", () => {
    expect(canManageBilling("ORG_ADMIN", "GYM")).toBe(true);
  });

  it("denies subordinate staff coach (COACH) from managing billing in GYM", () => {
    expect(canManageBilling("COACH", "GYM")).toBe(false);
  });

  it("denies trainee (CLIENT) from managing billing in GYM", () => {
    expect(canManageBilling("CLIENT", "GYM")).toBe(false);
  });

  it("allows solo coach (COACH) to manage billing in SOLO_STUDIO", () => {
    expect(canManageBilling("COACH", "SOLO_STUDIO")).toBe(true);
  });

  it("allows admin in SOLO_STUDIO to manage billing", () => {
    expect(canManageBilling("ORG_ADMIN", "SOLO_STUDIO")).toBe(true);
  });

  it("denies trainee in SOLO_STUDIO from managing billing", () => {
    expect(canManageBilling("CLIENT", "SOLO_STUDIO")).toBe(false);
  });
});
