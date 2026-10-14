import { VerificationTask } from '../types/task';

export const MOCK_TASKS: VerificationTask[] = [
  {
    id: 'task-road-r12',
    incidentId: 'inc-tohk-01',
    title: 'Recheck Route R-12 access and passability',
    asset: 'Route R-12 · Coastal Sector A',
    property: 'Accessibility',
    why: 'Last access observation predates the 10:20 water surge condition change.',
    detail: 'Verify whether Route R-12 between KM 14 and 22 is passable. Record the observation time and exact segment or direction. Do not infer passability beyond the section you visually inspect.',
    priority: 'HIGH',
    status: 'ASSIGNED',
    assignedTo: 'Unit 4 (First-Hand Responder)',
    dueTime: '10:45 UTC',
    createdAt: '2026-10-14T10:20:00Z',
    locationScope: 'Coastal Sector A (KM 14-22)',
    relatedEvidenceId: 'ev-road-01'
  },
  {
    id: 'task-shelter-s02',
    incidentId: 'inc-tohk-01',
    title: 'Confirm Shelter S-02 available capacity count',
    asset: 'Shelter S-02 · East District Civic Center',
    property: 'Remaining capacity',
    why: 'Capacity count is approaching maximum threshold (18 beds remaining).',
    detail: 'Obtain a fresh space count from the shelter coordinator. Differentiate open beds from overflow areas, and confirm if medical intake space is separated.',
    priority: 'MEDIUM',
    status: 'OPEN',
    dueTime: '11:15 UTC',
    createdAt: '2026-10-14T10:25:00Z',
    locationScope: 'East District Ward 3',
    relatedEvidenceId: 'ev-shelter-02'
  },
  {
    id: 'task-warning-w04',
    incidentId: 'inc-tohk-01',
    title: 'Verify Warning W-04 bulletin version chain',
    asset: 'Coastal Sector A · Warning Bulletin W-04',
    property: 'Warning lifecycle',
    why: 'Two bulletin version identifiers (v1 and v2) are currently referenced in regional dissemination feeds.',
    detail: 'Inspect the authoritative meteorological distribution feed. Establish whether W-04-v2 was an amendment or a full cancellation of v1.',
    priority: 'HIGH',
    status: 'OPEN',
    dueTime: '11:00 UTC',
    createdAt: '2026-10-14T10:30:00Z',
    locationScope: 'Maritime & Coastal Inshore',
    relatedEvidenceId: 'ev-warning-03'
  },
  {
    id: 'task-bridge-b04',
    incidentId: 'inc-tohk-01',
    title: 'Inspect Causeway Bridge B-04 approach signs',
    asset: 'Causeway Bridge B-04',
    property: 'Physical closure barrier',
    why: 'Sensor ST-99 indicates water over deck; physical barricade status requires verification.',
    detail: 'Confirm physical closure barriers are placed across west and east bridgeheads to prevent civilian vehicle entry.',
    priority: 'HIGH',
    status: 'IN_PROGRESS',
    assignedTo: 'Unit 4 (First-Hand Responder)',
    dueTime: '10:50 UTC',
    createdAt: '2026-10-14T10:32:00Z',
    locationScope: 'Bridge B-04 West Approach',
    relatedEvidenceId: 'ev-bridge-04'
  }
];
