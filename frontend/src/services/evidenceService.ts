import { EvidenceRecord } from '../types/evidence';
import { MOCK_EVIDENCE } from '../mocks/evidence.mock';
import { getFlorenceEvidenceRecords } from '../components/evidence/map/incidentMapData';
import { simulateNetworkDelay, ApiResponse } from './apiClient';

export const evidenceService = {
  async getEvidenceByIncident(
    incidentId: string,
    replayCutoffAvailableAt?: string
  ): Promise<ApiResponse<EvidenceRecord[]>> {
    let list: EvidenceRecord[] = [];

    if (incidentId === 'florence_2018') {
      list = getFlorenceEvidenceRecords();
    } else {
      list = MOCK_EVIDENCE.filter((e) => e.incidentId === incidentId);
    }

    // Strict temporal gating: if a replay cutoff is provided, NEVER show evidence with availableAt > cutoff
    if (replayCutoffAvailableAt) {
      const cutoffTime = new Date(replayCutoffAvailableAt).getTime();
      list = list.filter((e) => new Date(e.availableAt).getTime() <= cutoffTime);
    }

    return simulateNetworkDelay(list);
  },

  async getEvidenceById(id: string): Promise<ApiResponse<EvidenceRecord | null>> {
    let item = MOCK_EVIDENCE.find((e) => e.id === id) || null;
    if (!item) {
      const florenceRecords = getFlorenceEvidenceRecords();
      item = florenceRecords.find((e) => e.id === id) || null;
    }
    return simulateNetworkDelay(item);
  }
};
