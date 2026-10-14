export type ReviewStatus = 'pending_review' | 'accepted' | 'rejected' | 'needs_info';

export interface ObservationSubmission {
  id: string;
  incidentId: string;
  taskId?: string;
  asset: string;
  property: string;
  value: string;
  observedAt: string;
  submittedAt: string;
  method: string;
  notes?: string;
  photoUrl?: string;
  submitterId: string;
  submitterRole: string;
  reviewStatus: ReviewStatus;
  reviewerNotes?: string;
}
