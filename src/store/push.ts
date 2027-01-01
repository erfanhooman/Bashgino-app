/**
 * Push registration state, shared by the root bridge and the inbox banner.
 *
 * Kept apart from the session store: a denied OS permission is a device fact,
 * not a person fact, and it must survive a workspace switch.
 */
import { create } from "zustand";

import type { PushRegistrationStatus } from "@/services/notifications/push";

export type PushStatus = "idle" | PushRegistrationStatus;

interface PushState {
  status: PushStatus;
  token: string | null;
  setRegistration: (status: PushStatus, token?: string | null) => void;
  reset: () => void;
}

export const usePushStore = create<PushState>((set) => ({
  status: "idle",
  token: null,
  setRegistration: (status, token = null) => set({ status, token }),
  reset: () => set({ status: "idle", token: null }),
}));
