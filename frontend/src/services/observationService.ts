import { ObservationSubmission } from '../types/observation';
import { INITIAL_MOCK_SUBMISSIONS } from '../mocks/observations.mock';
import { simulateNetworkDelay, ApiResponse } from './apiClient';

let submissionsDatabase = [...INITIAL_MOCK_SUBMISSIONS];

export const observationService = {
  async getSubmissions(incidentId?: string): Promise<ApiResponse<ObservationSubmission[]>> {
    let list = submissionsDatabase;
    if (incidentId) {
      list = list.filter((s) => s.incidentId === incidentId);
    }
    return simulateNetworkDelay([...list]);
  },

  async submitObservation(
    newObservation: Omit<ObservationSubmission, 'id' | 'submittedAt' | 'reviewStatus'>
  ): Promise<ApiResponse<ObservationSubmission>> {
    const created: ObservationSubmission = {
      ...newObservation,
      id: `sub-obs-${Date.now()}`,
      submittedAt: new Date().toISOString(),
      // Submissions are strictly pending review and never auto-accepted
      reviewStatus: 'pending_review',
      reviewerNotes: 'Queued for operational supervisor review (local session demo).'
    };
    submissionsDatabase = [created, ...submissionsDatabase];
    return simulateNetworkDelay(created);
  }
};
