import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, type RenderResult } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';

/** Isolated QueryClient for tests: no retries, no garbage-collection delays. */
export function createTestQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0, staleTime: 0, refetchOnWindowFocus: false },
      mutations: { retry: false },
    },
  });
}

export interface ProviderRenderOptions {
  client?: QueryClient;
  route?: string;
}

export type ProviderRenderResult = RenderResult & { client: QueryClient };

export function renderWithProviders(ui: ReactElement, options: ProviderRenderOptions = {}): ProviderRenderResult {
  const client = options.client ?? createTestQueryClient();
  const result = render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
  return { ...result, client };
}

export function renderWithRouter(ui: ReactElement, options: ProviderRenderOptions = {}): ProviderRenderResult {
  const client = options.client ?? createTestQueryClient();
  const route = options.route ?? '/';
  const result = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...result, client };
}
