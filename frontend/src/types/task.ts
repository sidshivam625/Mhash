export type TaskPriority = 'HIGH' | 'MEDIUM' | 'LOW';
export type TaskState = 'OPEN' | 'ASSIGNED' | 'IN_PROGRESS' | 'SUBMITTED' | 'REVIEWED' | 'CLOSED';

export interface VerificationTask {
  id: string;
  incidentId: string;
  title: string;
  asset: string;
  property: string;
  why: string;
  detail: string;
  priority: TaskPriority;
  status: TaskState;
  assignedTo?: string;
  dueTime: string;
  createdAt: string;
  locationScope: string;
  relatedEvidenceId?: string;
}
