export type UserRole = 'public' | 'analyst' | 'responder';

export interface RoleConfig {
  id: UserRole;
  label: string;
  badge: string;
  description: string;
  allowedViews: string[];
}

export const ROLE_CONFIGS: Record<UserRole, RoleConfig> = {
  public: {
    id: 'public',
    label: 'General User',
    badge: 'GU',
    description: 'Plain-language situation overview and verified official guidance. Public report submission is disabled.',
    allowedViews: ['explore', 'overview', 'updates', 'areas', 'following']
  },
  analyst: {
    id: 'analyst',
    label: 'Analyst',
    badge: 'AN',
    description: 'Evidence verification, claims provenance, conflict analysis, and historical replay.',
    allowedViews: ['explore', 'overview', 'evidence', 'tasks', 'replay', 'sources']
  },
  responder: {
    id: 'responder',
    label: 'First-Hand Responder',
    badge: 'FR',
    description: 'Complete analyst intelligence capabilities plus mobile field tasks, direct observations, and submission tracking.',
    allowedViews: ['explore', 'overview', 'evidence', 'tasks', 'replay', 'sources', 'field-tasks', 'submit', 'submissions']
  }
};
