import React, { useState, useEffect } from 'react';
import { useIncident } from '../../app/context/IncidentContext';
import { taskService } from '../../services/taskService';
import { VerificationTask } from '../../types/task';
import { MetricCard } from '../../components/ui/MetricCard';
import { LoadingSkeleton } from '../../components/ui/LoadingSkeleton';
import { ListTodo, AlertTriangle, Clock, CheckCircle2, PlusCircle, Check } from 'lucide-react';

interface VerificationQueuePageProps {
  onOpenCreateTaskModal: () => void;
  showToast: (msg: string) => void;
}

export const VerificationQueuePage: React.FC<VerificationQueuePageProps> = ({
  onOpenCreateTaskModal,
  showToast
}) => {
  const { selectedIncidentId } = useIncident();
  const [tasks, setTasks] = useState<VerificationTask[]>([]);
  const [selectedTask, setSelectedTask] = useState<VerificationTask | null>(null);
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    setIsLoading(true);
    taskService.getTasks(selectedIncidentId).then((res) => {
      setTasks(res.data);
      if (res.data.length > 0) {
        setSelectedTask(res.data[0]);
      }
      setIsLoading(false);
    });
  }, [selectedIncidentId]);

  const filteredTasks = tasks.filter((t) => priorityFilter === 'all' || t.priority === priorityFilter);

  const handleReviewOutcome = (taskId: string) => {
    taskService.updateTaskStatus(taskId, 'REVIEWED').then((res) => {
      if (res.data) {
        setTasks((prev) => prev.map((t) => (t.id === taskId ? res.data! : t)));
        setSelectedTask(res.data);
        showToast('Task marked reviewed (local demo state). In production, an audited event is logged.');
      }
    });
  };

  return (
    <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 'var(--space-4)' }}>
        <div>
          <div style={{ fontSize: 'var(--font-size-xs)', fontWeight: 'var(--font-weight-bold)', color: 'var(--color-accent-blue)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>
            Analyst Workspace · Operations
          </div>
          <h1 style={{ fontSize: 'var(--font-size-2xl)', marginTop: '4px' }}>Verification Task Queue</h1>
          <p style={{ color: 'var(--color-text-secondary)', marginTop: '4px', maxWidth: '780px' }}>
            Turn uncertainty and decaying information into targeted field requests. Prioritize by operational decision impact, observation decay, and the value of a timely new measurement.
          </p>
        </div>

        <button className="btn btn-primary" onClick={onOpenCreateTaskModal}>
          <PlusCircle size={16} />
          <span>New Verification Task</span>
        </button>
      </div>

      {/* Metrics Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 'var(--space-4)' }}>
        <MetricCard label="Open Tasks" value={tasks.length} subtext="Active requests in queue" icon={ListTodo} accentColor="#1d6fa5" />
        <MetricCard label="High Priority" value={tasks.filter((t) => t.priority === 'HIGH').length} subtext="Critical decision impact" icon={AlertTriangle} accentColor="#ba3f48" iconBgColor="#ffeaeb" />
        <MetricCard label="Assigned to Field" value={tasks.filter((t) => t.status === 'ASSIGNED' || t.status === 'IN_PROGRESS').length} subtext="Pending responder report" icon={Clock} accentColor="#a9670a" iconBgColor="#fff4dc" />
        <MetricCard label="Completed / Reviewed" value={tasks.filter((t) => t.status === 'REVIEWED').length} subtext="Verified observations" icon={CheckCircle2} accentColor="#14766f" iconBgColor="#e6f7f3" />
      </div>

      {/* Queue & Detail Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.2fr) minmax(360px, 1fr)', gap: 'var(--space-5)' }}>
        {/* Task List */}
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Prioritized Tasks ({filteredTasks.length})</h2>
              <p className="card-subtitle">Select a task to review instructions and dispatch status</p>
            </div>
            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              className="form-select"
              style={{ width: 'auto', fontSize: 'var(--font-size-xs)' }}
              aria-label="Filter tasks by priority"
            >
              <option value="all">All Priorities</option>
              <option value="HIGH">High Priority Only</option>
              <option value="MEDIUM">Medium Priority Only</option>
              <option value="LOW">Low Priority Only</option>
            </select>
          </div>
          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
            {isLoading ? (
              <LoadingSkeleton rows={4} />
            ) : (
              filteredTasks.map((t) => {
                const isSelected = selectedTask?.id === t.id;
                const priorityBg = t.priority === 'HIGH' ? '#ffeaeb' : t.priority === 'MEDIUM' ? '#fff4dc' : '#eef3f8';
                const priorityText = t.priority === 'HIGH' ? '#ba3f48' : t.priority === 'MEDIUM' ? '#a9670a' : '#4a5d73';

                return (
                  <div
                    key={t.id}
                    onClick={() => setSelectedTask(t)}
                    style={{
                      padding: 'var(--space-4)',
                      border: isSelected ? '2px solid var(--color-accent-blue)' : '1px solid var(--color-border)',
                      borderRadius: 'var(--radius-md)',
                      cursor: 'pointer',
                      backgroundColor: isSelected ? 'var(--color-accent-blue-subtle)' : '#ffffff',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 'var(--space-2)',
                      transition: 'border-color var(--transition-fast)'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 'var(--space-2)' }}>
                      <div>
                        <div style={{ fontWeight: 'bold', fontSize: 'var(--font-size-sm)', color: 'var(--color-navy-900)' }}>
                          {t.title}
                        </div>
                        <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-muted)', marginTop: '2px' }}>
                          {t.asset}
                        </div>
                      </div>
                      <span
                        style={{
                          fontSize: '11px',
                          fontWeight: 'bold',
                          padding: '2px 8px',
                          borderRadius: 'var(--radius-full)',
                          backgroundColor: priorityBg,
                          color: priorityText
                        }}
                      >
                        {t.priority}
                      </span>
                    </div>

                    <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-secondary)' }}>
                      <strong>Why:</strong> {t.why}
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11px', color: 'var(--color-text-muted)', marginTop: 'var(--space-1)' }}>
                      <span>Due: {t.dueTime}</span>
                      <span style={{ fontWeight: '600', color: t.status === 'REVIEWED' ? 'var(--color-accent-teal)' : 'var(--color-text-secondary)' }}>
                        Status: {t.status}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Task Details Card */}
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Task Dispatch & Instructions</h2>
              <p className="card-subtitle">Operational detail for field responder</p>
            </div>
            {selectedTask && (
              <span style={{ fontSize: '11px', fontWeight: 'bold', textTransform: 'uppercase', color: 'var(--color-accent-blue)' }}>
                {selectedTask.status}
              </span>
            )}
          </div>
          <div className="card-body">
            {selectedTask ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
                <div>
                  <div style={{ fontSize: 'var(--font-size-xs)', fontWeight: 'bold', color: 'var(--color-accent-blue)', textTransform: 'uppercase' }}>
                    {selectedTask.priority} Priority · {selectedTask.id}
                  </div>
                  <h3 style={{ fontSize: 'var(--font-size-md)', marginTop: '3px' }}>{selectedTask.title}</h3>
                  <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-muted)', marginTop: '2px' }}>
                    Asset: {selectedTask.asset}
                  </div>
                </div>

                <div>
                  <div style={{ fontWeight: 'bold', fontSize: 'var(--font-size-xs)', marginBottom: '3px' }}>Why This Task Exists:</div>
                  <div
                    style={{
                      padding: 'var(--space-3)',
                      backgroundColor: 'var(--color-bg-surface-subtle)',
                      borderLeft: '3px solid var(--color-accent-blue)',
                      fontSize: 'var(--font-size-xs)',
                      lineHeight: 'var(--line-height-relaxed)'
                    }}
                  >
                    {selectedTask.why} Note: A verification request reconfirms condition uncertainty; it does not declare the earlier report false.
                  </div>
                </div>

                <div>
                  <div style={{ fontWeight: 'bold', fontSize: 'var(--font-size-xs)', marginBottom: '3px' }}>Specific Instructions:</div>
                  <p style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-secondary)', lineHeight: 'var(--line-height-relaxed)' }}>
                    {selectedTask.detail}
                  </p>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: 'var(--font-size-xs)' }}>
                  <div><strong>Required Property:</strong> {selectedTask.property}</div>
                  <div><strong>Geographic Location Scope:</strong> {selectedTask.locationScope}</div>
                  <div><strong>Assigned To:</strong> {selectedTask.assignedTo || 'Unassigned / Open Pool'}</div>
                  <div><strong>Target Completion Window:</strong> {selectedTask.dueTime}</div>
                </div>

                <div style={{ display: 'flex', gap: 'var(--space-2)', marginTop: 'var(--space-2)' }}>
                  {selectedTask.status !== 'REVIEWED' && (
                    <button
                      className="btn btn-primary btn-sm"
                      onClick={() => handleReviewOutcome(selectedTask.id)}
                    >
                      <Check size={14} />
                      <span>Mark Outcome Reviewed</span>
                    </button>
                  )}
                </div>

                <div style={{ fontSize: '11px', color: 'var(--color-text-muted)', marginTop: 'var(--space-1)' }}>
                  * In production, assigning tasks and marking outcomes reviewed requires authenticated role authorization and generates an immutable audit record.
                </div>
              </div>
            ) : (
              <div style={{ color: 'var(--color-text-muted)', fontSize: 'var(--font-size-sm)', textAlign: 'center', padding: 'var(--space-6)' }}>
                Select a verification task from the queue to view details.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
