import { QueryClient } from "@tanstack/react-query";
import { ApiRequestError } from "@/types/api";

const NON_RETRYABLE_STATUSES = new Set([
  // Session expired or forbidden: retrying cannot succeed and would only
  // delay the redirect to the login page.
  401,
  403,
  // Rate limited: retries would consume more of the same bucket.
  429,
]);

export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (failureCount >= 1) return false;

  if (error instanceof ApiRequestError) {
    return !NON_RETRYABLE_STATUSES.has(error.status);
  }

  return true;
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: shouldRetryQuery,
        refetchOnWindowFocus: false,
      },
    },
  });
}
