import { SourceRegistryItem } from '../types/source';
import { MOCK_SOURCES } from '../mocks/sources.mock';
import { simulateNetworkDelay, ApiResponse } from './apiClient';

export const sourceService = {
  async getSources(): Promise<ApiResponse<SourceRegistryItem[]>> {
    return simulateNetworkDelay([...MOCK_SOURCES]);
  }
};
