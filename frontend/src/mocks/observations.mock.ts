import { ObservationSubmission } from '../types/observation';

export const INITIAL_MOCK_SUBMISSIONS: ObservationSubmission[] = [
  {
    id: 'sub-obs-101',
    incidentId: 'inc-tohk-01',
    taskId: 'task-bridge-b04',
    asset: 'Causeway Bridge B-04',
    property: 'Physical closure barrier',
    value: 'Physical barricade confirmed in place',
    observedAt: '2026-10-14T10:38:00Z',
    submittedAt: '2026-10-14T10:41:00Z',
    method: 'Direct visual inspection at west bridgehead',
    notes: 'Flashing road flares and Type 3 barricades deployed by highway patrol. Civilian traffic successfully rerouted.',
    submitterId: 'resp-unit-4',
    submitterRole: 'First-Hand Responder',
    reviewStatus: 'pending_review',
    reviewerNotes: 'Awaiting secondary confirmation from district dispatch center.'
  }
];
