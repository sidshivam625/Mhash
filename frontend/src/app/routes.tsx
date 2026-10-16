// Route table. Which roles see a screen is declared once, in navigation.ts; this file only maps paths to pages.
import type { ReactElement } from 'react';
import { AnalysisPage } from '@/features/analyst/AnalysisPage';
import { EvidencePage } from '@/features/analyst/EvidencePage';
import { InsightPage } from '@/features/insight/InsightPage';
import { ImportsPage } from '@/features/analyst/ImportsPage';
import { ReplayPage } from '@/features/analyst/ReplayPage';
import { ReviewPage } from '@/features/analyst/ReviewPage';
import { SourcesPage } from '@/features/analyst/SourcesPage';
import { AreasPage } from '@/features/public/AreasPage';
import { FollowingPage } from '@/features/public/FollowingPage';
import { ForYouPage } from '@/features/public/foryou/ForYouPage';
import { SituationPage } from '@/features/public/SituationPage';
import { UpdatesPage } from '@/features/public/UpdatesPage';
import { PipelinePage } from '@/features/pipeline/PipelinePage';
import { AssistantPage } from '@/features/assistant/AssistantPage';
import { GraphExplorerPage } from '@/features/assistant/GraphExplorerPage';
import { FieldTasksPage } from '@/features/responder/FieldTasksPage';
import { SubmissionsPage } from '@/features/responder/SubmissionsPage';
import { SubmitObservationPage } from '@/features/responder/SubmitObservationPage';

export const PAGES: Record<string, ReactElement> = {
  '/for-you': <ForYouPage />,
  '/situation': <SituationPage />,
  '/pipeline': <PipelinePage />,
  '/assistant': <AssistantPage />,
  '/graph': <GraphExplorerPage />,
  '/updates': <UpdatesPage />,
  '/areas': <AreasPage />,
  '/following': <FollowingPage />,
  '/analysis': <AnalysisPage />,
  '/evidence': <EvidencePage />,
  '/insight': <InsightPage />,
  '/review': <ReviewPage />,
  '/replay': <ReplayPage />,
  '/sources': <SourcesPage />,
  '/imports': <ImportsPage />,
  '/field/tasks': <FieldTasksPage />,
  '/field/submit': <SubmitObservationPage />,
  '/field/submissions': <SubmissionsPage />
};
