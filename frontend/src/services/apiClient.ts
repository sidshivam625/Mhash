/**
 * Base API Client & Mock Adapter
 * In development/demo mode, this adapter resolves typed mock fixtures with realistic latency.
 * When real backend endpoints arrive, this is the single integration boundary to swap.
 */

export interface ApiResponse<T> {
  data: T;
  meta: {
    isMock: boolean;
    timestamp: string;
    version: string;
  };
}

export interface ApiError {
  code: string;
  message: string;
  fieldErrors?: Record<string, string>;
}

export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api/v1';

export async function simulateNetworkDelay<T>(data: T, delayMs = 120): Promise<ApiResponse<T>> {
  await new Promise((resolve) => setTimeout(resolve, delayMs));
  return {
    data,
    meta: {
      isMock: true,
      timestamp: new Date().toISOString(),
      version: 'mvp-demo-0.1'
    }
  };
}
