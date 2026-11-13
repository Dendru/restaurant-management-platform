import { QueryClient } from "@tanstack/react-query";
import { ApiRequestError } from "@/types/api";

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        // Never retry a rate-limited request: retries would consume more of
        // the same bucket and keep the guest blocked for longer.
        retry: (failureCount, error) =>
          !(error instanceof ApiRequestError && error.status === 429) &&
          failureCount < 1,
        refetchOnWindowFocus: false,
      },
    },
  });
}
