import React, { Suspense, lazy, useState } from 'react';
import { DemoRoleProvider, useDemoRole } from './access/DemoRoleContext';
import { IncidentProvider, useIncident } from './context/IncidentContext';
import { ThemeProvider } from './context/ThemeContext';
import { AppShell } from './layout/AppShell';

// Features - Public
import { SituationOverviewPage } from '../features/public/SituationOverviewPage';
import { OfficialUpdatesPage } from '../features/public/OfficialUpdatesPage';
import { AreaStatusPage } from '../features/public/AreaStatusPage';
import { FollowedIncidentsPage } from '../features/public/FollowedIncidentsPage';
const ExplorePage = lazy(() => import('../features/public/ExplorePage').then((module) => ({ default: module.ExplorePage })));

// Features - Analyst
import { AnalysisOverviewPage } from '../features/analyst/AnalysisOverviewPage';
import { EvidenceExplorerPage } from '../features/analyst/EvidenceExplorerPage';
import { VerificationQueuePage } from '../features/analyst/VerificationQueuePage';
import { ReplayEvaluationPage } from '../features/analyst/ReplayEvaluationPage';
import { SourceHealthPage } from '../features/analyst/SourceHealthPage';

// Features - Responder
import { MyFieldTasksPage } from '../features/responder/MyFieldTasksPage';
import { SubmitObservationPage } from '../features/responder/SubmitObservationPage';
import { MySubmissionsPage } from '../features/responder/MySubmissionsPage';

// UI
import { EvidenceDetailDrawer } from '../components/evidence/EvidenceDetailDrawer';
import { Modal } from '../components/ui/Modal';
import { Toast, ToastMessage } from '../components/ui/Toast';
import { evidenceService } from '../services/evidenceService';
import { taskService } from '../services/taskService';
import { EvidenceRecord } from '../types/evidence';
import { VerificationTask, TaskPriority } from '../types/task';

const AppContent: React.FC = () => {
  const { role, currentView, setCurrentView } = useDemoRole();
  const { selectedIncidentId } = useIncident();

  // Selected Evidence for Drawer
  const [selectedEvidence, setSelectedEvidence] = useState<EvidenceRecord | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [reviewedEvidenceIds, setReviewedEvidenceIds] = useState<string[]>([]);

  // Task Creation Modal
  const [isTaskModalOpen, setIsTaskModalOpen] = useState(false);
  const [taskModalTargetEvidence, setTaskModalTargetEvidence] = useState<EvidenceRecord | null>(null);
  const [newTaskTitle, setNewTaskTitle] = useState('Recheck asset condition');
  const [newTaskProperty, setNewTaskProperty] = useState('Accessibility');
  const [newTaskPriority, setNewTaskPriority] = useState<TaskPriority>('HIGH');
  const [newTaskWhy, setNewTaskWhy] = useState('Observation preceded condition change.');

  // Pre-selected task for responder observation
  const [activeObservationTask, setActiveObservationTask] = useState<VerificationTask | null>(null);

  // Toast
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const showToast = (message: string, type: ToastMessage['type'] = 'info') => {
    setToast({
      id: String(Date.now()),
      type,
      message
    });
    setTimeout(() => {
      setToast((current) => (current?.message === message ? null : current));
    }, 3800);
  };

  const handleOpenEvidence = async (id: string) => {
    const res = await evidenceService.getEvidenceById(id);
    if (res.data) {
      setSelectedEvidence(res.data);
      setIsDrawerOpen(true);
    }
  };

  const handleMarkReviewed = (id: string) => {
    const isReviewed = reviewedEvidenceIds.includes(id);
    if (isReviewed) {
      setReviewedEvidenceIds((prev) => prev.filter((item) => item !== id));
      showToast('Removed reviewed badge (local session state).');
    } else {
      setReviewedEvidenceIds((prev) => [...prev, id]);
      showToast('Marked claim as reviewed (local session state).');
    }
  };

  const handleOpenCreateTaskModal = (evidence?: EvidenceRecord) => {
    if (evidence) {
      setTaskModalTargetEvidence(evidence);
      setNewTaskTitle(`Reverify ${evidence.entityName}`);
      setNewTaskProperty(evidence.featureName);
      setNewTaskWhy(evidence.reason);
    } else {
      setTaskModalTargetEvidence(null);
      setNewTaskTitle('New verification target');
      setNewTaskProperty('Accessibility / condition');
      setNewTaskWhy('Analyst requested targeted field observation.');
    }
    setIsTaskModalOpen(true);
  };

  const handleConfirmCreateTask = async () => {
    await taskService.createTask({
      incidentId: selectedIncidentId,
      title: newTaskTitle,
      asset: taskModalTargetEvidence?.entityName || 'Unspecified Sector',
      property: newTaskProperty,
      why: newTaskWhy,
      detail: 'Inspect physical asset and record exact conditions. Differentiate direct observation from third-party reports.',
      priority: newTaskPriority,
      status: 'OPEN',
      dueTime: 'Next Window (11:30 UTC)',
      locationScope: taskModalTargetEvidence?.locationScope || 'Incident Area'
    });

    setIsTaskModalOpen(false);
    showToast(`Verification task "${newTaskTitle}" created in local queue.`, 'success');
  };

  const handleStartObservationForTask = (task: VerificationTask) => {
    setActiveObservationTask(task);
    setCurrentView('submit');
  };

  // Render view depending on active role and route
  const renderView = () => {
    if (role === 'public') {
      switch (currentView) {
        case 'explore':
          return <Suspense fallback={<div role="status">Loading global view…</div>}><ExplorePage /></Suspense>;
        case 'updates':
          return <OfficialUpdatesPage onOpenEvidence={handleOpenEvidence} />;
        case 'areas':
          return <AreaStatusPage onOpenEvidence={handleOpenEvidence} />;
        case 'following':
          return <FollowedIncidentsPage onNavigateView={setCurrentView} showToast={showToast} />;
        case 'overview':
        default:
          return (
            <SituationOverviewPage
              onNavigateView={setCurrentView}
              onOpenEvidence={handleOpenEvidence}
              showToast={showToast}
            />
          );
      }
    }

    if (role === 'analyst') {
      switch (currentView) {
        case 'explore':
          return <Suspense fallback={<div role="status">Loading global view…</div>}><ExplorePage /></Suspense>;
        case 'evidence':
          return <EvidenceExplorerPage onOpenEvidence={handleOpenEvidence} onNavigateView={setCurrentView} />;
        case 'tasks':
          return (
            <VerificationQueuePage
              onOpenCreateTaskModal={() => handleOpenCreateTaskModal()}
              showToast={showToast}
            />
          );
        case 'replay':
          return <ReplayEvaluationPage />;
        case 'sources':
          return <SourceHealthPage />;
        case 'overview':
        default:
          return (
            <AnalysisOverviewPage
              onNavigateView={setCurrentView}
              onOpenEvidence={handleOpenEvidence}
              onCreateTask={handleOpenCreateTaskModal}
            />
          );
      }
    }

    // Responder Role (inherits all analyst screens plus 3 field screens)
    if (role === 'responder') {
      switch (currentView) {
        case 'explore':
          return <Suspense fallback={<div role="status">Loading global view…</div>}><ExplorePage /></Suspense>;
        case 'field-tasks':
          return (
            <MyFieldTasksPage
              onStartObservation={handleStartObservationForTask}
              onNavigateView={setCurrentView}
            />
          );
        case 'submit':
          return (
            <SubmitObservationPage
              initialTask={activeObservationTask}
              onNavigateView={setCurrentView}
              showToast={showToast}
            />
          );
        case 'submissions':
          return <MySubmissionsPage onNavigateView={setCurrentView} />;
        case 'evidence':
          return <EvidenceExplorerPage onOpenEvidence={handleOpenEvidence} onNavigateView={setCurrentView} />;
        case 'tasks':
          return (
            <VerificationQueuePage
              onOpenCreateTaskModal={() => handleOpenCreateTaskModal()}
              showToast={showToast}
            />
          );
        case 'replay':
          return <ReplayEvaluationPage />;
        case 'sources':
          return <SourceHealthPage />;
        case 'overview':
        default:
          return (
            <AnalysisOverviewPage
              onNavigateView={setCurrentView}
              onOpenEvidence={handleOpenEvidence}
              onCreateTask={handleOpenCreateTaskModal}
            />
          );
      }
    }

    return null;
  };

  const content = (
    <>
      {renderView()}

      {/* Global Evidence Inspector Drawer */}
      <EvidenceDetailDrawer
        evidence={selectedEvidence}
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        onCreateTask={role !== 'public' ? (ev) => handleOpenCreateTaskModal(ev) : undefined}
        onMarkReviewed={role !== 'public' ? (id) => handleMarkReviewed(id) : undefined}
        isReviewed={selectedEvidence ? reviewedEvidenceIds.includes(selectedEvidence.id) : false}
      />

      {/* Create Task Modal */}
      <Modal
        isOpen={isTaskModalOpen}
        title="Create Field Verification Target"
        subtitle="Translate evidence uncertainty into an actionable field task"
        onClose={() => setIsTaskModalOpen(false)}
        confirmLabel="Dispatch Target to Queue"
        onConfirm={handleConfirmCreateTask}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <div className="form-group">
            <label className="form-label">Target Title *</label>
            <input
              type="text"
              value={newTaskTitle}
              onChange={(e) => setNewTaskTitle(e.target.value)}
              className="form-input"
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-3)' }}>
            <div className="form-group">
              <label className="form-label">Priority</label>
              <select
                value={newTaskPriority}
                onChange={(e) => setNewTaskPriority(e.target.value as TaskPriority)}
                className="form-select"
              >
                <option value="HIGH">High Priority</option>
                <option value="MEDIUM">Medium Priority</option>
                <option value="LOW">Low Priority</option>
              </select>
            </div>

            <div className="form-group">
              <label className="form-label">Target Property</label>
              <input
                type="text"
                value={newTaskProperty}
                onChange={(e) => setNewTaskProperty(e.target.value)}
                className="form-input"
              />
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">Evidence Gap / Why Needed</label>
            <textarea
              value={newTaskWhy}
              onChange={(e) => setNewTaskWhy(e.target.value)}
              className="form-textarea"
              rows={3}
            />
          </div>

          <div style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>
            * Target will be added to the local demo queue. In production, assignment triggers field unit notifications and database persistence.
          </div>
        </div>
      </Modal>

      {/* Global Toast Notification */}
      <Toast toast={toast} onClose={() => setToast(null)} />
    </>
  );

  if (currentView === 'explore') {
    return (
      <div className="explore-landing">
        <header className="explore-landing-header">
          <img className="crisislens-brand-logo explore-landing-header__logo" src="/crisislens-logo.svg" alt="CrisisLens — Disaster Information Verification & Intelligence" />
          <button className="explore-landing-header__dashboard" onClick={() => setCurrentView('overview')}>
            <span aria-hidden="true" /> Incident overview data
          </button>
        </header>
        {content}
      </div>
    );
  }

  return <AppShell>{content}</AppShell>;
};

const ThemedAppContent: React.FC = () => {
  const { role } = useDemoRole();
  return (
    <ThemeProvider role={role}>
      <IncidentProvider>
        <AppContent />
      </IncidentProvider>
    </ThemeProvider>
  );
};

export const App: React.FC = () => {
  return (
    <DemoRoleProvider>
      <ThemedAppContent />
    </DemoRoleProvider>
  );
};

export default App;
