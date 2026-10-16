// The one list of screens. The sidebar, the router and the post-sign-in redirect all read this, so adding a screen is
// a single edit. `roles` only decides what is shown: the server enforces what each role may actually do.
import {
  Activity, BookmarkCheck, ClipboardList, FileCheck2, History, Layers, LayoutDashboard, ListChecks, MapPin, PlusCircle,
  MessageSquareText, Network, Sparkles, TrendingDown, Upload, Workflow, type LucideIcon
} from 'lucide-react';
import type { ViewerRole } from '@/state/SessionContext';

export interface NavItem {
  path: string;
  label: string;
  icon: LucideIcon;
  roles: ViewerRole[];
}

export interface NavSection {
  title: string;
  items: NavItem[];
}

const ALL: ViewerRole[] = ['public', 'analyst', 'responder'];

export const NAV_SECTIONS: NavSection[] = [
  {
    title: 'For everyone',
    items: [
      { path: '/for-you', label: 'For you', icon: Sparkles, roles: ALL },
      { path: '/situation', label: 'Situation overview', icon: LayoutDashboard, roles: ALL },
      { path: '/pipeline', label: 'Model pipeline', icon: Workflow, roles: ALL },
      { path: '/updates', label: 'Reports by source', icon: FileCheck2, roles: ['public'] },
      { path: '/areas', label: 'Area status', icon: MapPin, roles: ['public'] },
      { path: '/following', label: 'Followed incidents', icon: BookmarkCheck, roles: ['public'] }
    ]
  },
  {
    title: 'Analysis',
    items: [
      { path: '/assistant', label: 'Evidence assistant', icon: MessageSquareText, roles: ['analyst', 'responder'] },
      { path: '/graph', label: 'Evidence network', icon: Network, roles: ['analyst', 'responder'] },
      { path: '/analysis', label: 'Analysis overview', icon: LayoutDashboard, roles: ['analyst'] },
      { path: '/evidence', label: 'Evidence explorer', icon: Layers, roles: ['analyst', 'responder'] },
      { path: '/insight', label: 'Evidence age', icon: TrendingDown, roles: ['analyst'] },
      { path: '/review', label: 'Review queue', icon: ListChecks, roles: ['analyst'] },
      { path: '/replay', label: 'Historical replay', icon: History, roles: ['analyst'] },
      { path: '/sources', label: 'Source health', icon: Activity, roles: ['analyst'] },
      { path: '/imports', label: 'Import desk', icon: Upload, roles: ['analyst'] }
    ]
  },
  {
    title: 'In the field',
    items: [
      { path: '/field/tasks', label: 'My field tasks', icon: ClipboardList, roles: ['responder'] },
      { path: '/field/submit', label: 'Submit observation', icon: PlusCircle, roles: ['responder'] },
      { path: '/field/submissions', label: 'My submissions', icon: FileCheck2, roles: ['responder'] }
    ]
  }
];

export const HOME_PATH: Record<ViewerRole, string> = { public: '/for-you', analyst: '/analysis', responder: '/field/tasks' };

export const ROLE_LABEL: Record<ViewerRole, string> = { public: 'Community', analyst: 'Analyst', responder: 'First-hand responder' };

export function allowedPaths(role: ViewerRole): string[] {
  return NAV_SECTIONS.flatMap(section => section.items).filter(item => item.roles.includes(role)).map(item => item.path);
}
