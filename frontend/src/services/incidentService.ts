import { Incident } from '../types/incident';
import { MOCK_INCIDENTS } from '../mocks/incidents.mock';
import { simulateNetworkDelay, ApiResponse } from './apiClient';

export const incidentService = {
  async getIncidents(): Promise<ApiResponse<Incident[]>> {
    return simulateNetworkDelay([...MOCK_INCIDENTS]);
  },

  async getIncidentById(id: string): Promise<ApiResponse<Incident | null>> {
    const inc = MOCK_INCIDENTS.find((i) => i.id === id) || null;
    return simulateNetworkDelay(inc);
  }
};
