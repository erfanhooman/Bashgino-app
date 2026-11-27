/**
 * Card #52 — the coach activity queries' cache discipline.
 *
 * The desk and the dossier keep a response for 30 seconds; the optional poll
 * is whatever the visible screen asks for (CoachHome passes 45s while focused,
 * false while blurred). The global default happens to be 30s too, so this
 * test runs against a QueryClient with staleTime 0 to prove the hooks carry
 * the contract themselves.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";

import { useClientDetail, useClients, useDashboardSummary } from "@/hooks/queries";
import * as api from "@/services/api/endpoints";
import { qk } from "@/services/query";
import type { ClientDetail, DashboardSummary } from "@bashgino/types";

jest.mock("@/services/api/endpoints", () => ({
  getClients: jest.fn(),
  getClientDetail: jest.fn(),
  getDashboardSummary: jest.fn(),
}));

function makeClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0, gcTime: 0 } },
  });
}

function wrapperFor(client: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

function summary(): DashboardSummary {
  return {
    week: { from: "2026-11-21", to: "2026-11-27" },
    workouts_logged: 0,
    active_plans: 0,
    active_clients: 0,
    total_clients: 0,
    pending_clients: 0,
    recent_completions: [],
  };
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe("card #52 · coach activity query cache policy", () => {
  it("remembers the roster and the desk for 30s and honours the focused poll", async () => {
    jest.mocked(api.getClients).mockResolvedValue([]);
    jest.mocked(api.getDashboardSummary).mockResolvedValue(summary());
    const queryClient = makeClient();

    const clients = await renderHook(() => useClients("org-1", { refetchInterval: 45_000 }), {
      wrapper: wrapperFor(queryClient),
    });
    const summaryHook = await renderHook(
      () => useDashboardSummary("org-1", { refetchInterval: 45_000 }),
      { wrapper: wrapperFor(queryClient) },
    );

    await waitFor(() => expect(clients.result.current.isSuccess).toBe(true));
    await waitFor(() => expect(summaryHook.result.current.isSuccess).toBe(true));

    const clientsQuery = queryClient.getQueryCache().find({ queryKey: qk.clients("org-1") });
    const summaryQuery = queryClient.getQueryCache().find({ queryKey: qk.dashboard("org-1") });

    // The active observer carries the options the hook passed; the bare
    // `Query.options` in v5 is the fetch-level subset.
    expect(clientsQuery?.observers[0]?.options.staleTime).toBe(30_000);
    expect(summaryQuery?.observers[0]?.options.staleTime).toBe(30_000);
    expect(clientsQuery?.observers[0]?.options.refetchInterval).toBe(45_000);
    expect(summaryQuery?.observers[0]?.options.refetchInterval).toBe(45_000);
  });

  it("remembers an open dossier for 30s without polling it", async () => {
    jest.mocked(api.getClientDetail).mockResolvedValue({ id: "client-1" } as ClientDetail);
    const queryClient = makeClient();

    const { result } = await renderHook(() => useClientDetail("org-1", "client-1"), {
      wrapper: wrapperFor(queryClient),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    const query = queryClient.getQueryCache().find({ queryKey: qk.client("org-1", "client-1") });
    expect(query?.observers[0]?.options.staleTime).toBe(30_000);
    expect(query?.observers[0]?.options.refetchInterval).toBeUndefined();
  });
});
