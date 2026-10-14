import React, { useState, useEffect } from 'react';
import { useIncident } from '../../app/context/IncidentContext';
import { taskService } from '../../services/taskService';
import { VerificationTask } from '../../types/task';
import { MetricCard } from '../../components/ui/MetricCard';
import { LoadingSkeleton } from '../../components/ui/LoadingSkeleton';
import { ClipboardList, AlertTriangle, Clock, ShieldAlert, PlusCircle } from 'lucide-react';

interface MyFieldTasksPageProps {
  onStartObservation: (task: VerificationTask) => void;
  onNavigateView: (view: string) => void;
}

export const MyFieldTasksPage: React.FC<MyFieldTasksPageProps> = ({ onStartObservation, onNavigateView }) => {
  const { selectedIncidentId } = useIncident();
  const [tasks, setTasks] = useState<VerificationTask[]>([]);
  const [selectedTask, setSelectedTask] = useState<VerificationTask | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    setIsLoading(true);
    taskService.getTasks(selectedIncidentId).then((res) => {
      // Show tasks assigned to field unit or open
      setTasks(res.data);
      if (res.data.length > 0) {
        setSelectedTask(res.data[0]);
      }
      setIsLoading(false);
    });
  }, [selectedIncidentId]);

  return (
    <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 'var(--space-4)' }}>
        <div>
          <div style={{ fontSize: 'var(--font-size-xs)', fontWeight: 'var(--font-weight-bold)', color: 'var(--color-accent-teal)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>
            First-Hand Responder Workspace · Field Operations
          </div>
          <h1 style={{ fontSize: 'var(--font-size-2xl)', marginTop: '4px' }}>My Assigned Field Verification Tasks</h1>
          <p style={{ color: 'var(--color-text-secondary)', marginTop: '4px', maxWidth: '780px' }}>
            Inspect physical assets and record exact conditions. Always differentiate what you directly inspected from hearsay or external radio broadcasts.
          </p>
        </div>

        <button className="btn btn-primary" onClick={() => onNavigateView('submit')}>
          <PlusCircle size={16} />
          <span>New Ad-Hoc Observation</span>
        </button>
      </div>

      {/* Field Safety First Notice */}
      <div
        style={{
          padding: 'var(--space-3) var(--space-4)',
          backgroundColor: '#fffbeb',
          border: '1px solid #fde68a',
          borderRadius: 'var(--radius-md)',
          color: '#92400e',
          fontSize: 'var(--font-size-sm)',
          display: 'flex',
          gap: 'var(--space-3)',
          alignItems: 'center'
        }}
      >
        <ShieldAlert size={20} style={{ color: '#d97706', flexShrink: 0 }} />
        <div>
          <strong>Field Safety Directive:</strong> Do not enter compromised structures or active floodwaters to verify a property. If conditions prevent inspection, submit the observation as <em>"Unable to verify"</em> with limitations noted.
        </div>
      </div>

      {/* Metrics Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 'var(--space-4)' }}>
        <MetricCard label="Tasks In Queue" value={tasks.length} subtext="Assigned field targets" icon={ClipboardList} accentColor="#1d6fa5" />
        <MetricCard label="High Priority" value={tasks.filter((t) => t.priority === 'HIGH').length} subtext="Immediate decision impact" icon={AlertTriangle} accentColor="#ba3f48" iconBgColor="#ffeaeb" />
        <MetricCard label="Pending Completion" value={tasks.filter((t) => t.status !== 'REVIEWED').length} subtext="Awaiting observation report" icon={Clock} accentColor="#a9670a" iconBgColor="#fff4dc" />
      </div>

      {/* Task List and Briefing Panel */}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.2fr) minmax(360px, 1fr)', gap: 'var(--space-5)' }}>
        {/* Task Cards */}
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Assigned Field Tasks ({tasks.length})</h2>
              <p className="card-subtitle">Select a task to review instructions and start capture</p>
            </div>
          </div>
          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
            {isLoading ? (
              <LoadingSkeleton rows={4} />
            ) : (
              tasks.map((task) => {
                const isSelected = selectedTask?.id === task.id;
                const priorityBg = task.priority === 'HIGH' ? '#ffeaeb' : '#fff4dc';
                const priorityText = task.priority === 'HIGH' ? '#ba3f48' : '#a9670a';

                return (
                  <div
                    key={task.id}
                    onClick={() => setSelectedTask(task)}
                    style={{
                      padding: 'var(--space-4)',
                      border: isSelected ? '2px solid var(--color-accent-teal)' : '1px solid var(--color-border)',
                      borderRadius: 'var(--radius-md)',
                      cursor: 'pointer',
                      backgroundColor: isSelected ? 'var(--status-supported-bg)' : '#ffffff',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 'var(--space-2)'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                      <div>
                        <div style={{ fontWeight: 'bold', fontSize: 'var(--font-size-sm)', color: 'var(--color-navy-900)' }}>
                          {task.title}
                        </div>
                        <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-muted)' }}>
                          {task.asset}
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
                        {task.priority}
                      </span>
                    </div>

                    <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-secondary)' }}>
                      <strong>Required:</strong> {task.property}
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: 'var(--color-text-muted)', marginTop: '2px' }}>
                      <span>Due: {task.dueTime}</span>
                      <span style={{ fontWeight: 'bold' }}>{task.status}</span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Selected Task Action Panel */}
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Field Task Briefing</h2>
              <p className="card-subtitle">Execute observation for this target</p>
            </div>
          </div>
          <div className="card-body">
            {selectedTask ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
                <div>
                  <div style={{ fontSize: 'var(--font-size-xs)', fontWeight: 'bold', color: 'var(--color-accent-teal)', textTransform: 'uppercase' }}>
                    {selectedTask.priority} Priority Target
                  </div>
                  <h3 style={{ fontSize: 'var(--font-size-md)', marginTop: '2px' }}>{selectedTask.title}</h3>
                  <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-muted)' }}>{selectedTask.asset}</div>
                </div>

                <div>
                  <div style={{ fontWeight: 'bold', fontSize: 'var(--font-size-xs)', marginBottom: '3px' }}>Why Verification is Needed:</div>
                  <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-secondary)', lineHeight: '1.5' }}>
                    {selectedTask.why}
                  </div>
                </div>

                <div>
                  <div style={{ fontWeight: 'bold', fontSize: 'var(--font-size-xs)', marginBottom: '3px' }}>Inspection Instructions:</div>
                  <p style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-secondary)', lineHeight: '1.5' }}>
                    {selectedTask.detail}
                  </p>
                </div>

                <div style={{ padding: 'var(--space-3)', backgroundColor: 'var(--color-bg-surface-subtle)', borderRadius: 'var(--radius-md)', fontSize: 'var(--font-size-xs)' }}>
                  <div><strong>Property to Verify:</strong> {selectedTask.property}</div>
                  <div><strong>Scope:</strong> {selectedTask.locationScope}</div>
                  <div><strong>Deadline:</strong> {selectedTask.dueTime}</div>
                </div>

                <button
                  className="btn btn-primary"
                  style={{ width: '100%', padding: 'var(--space-3)' }}
                  onClick={() => onStartObservation(selectedTask)}
                >
                  <PlusCircle size={16} />
                  <span>Submit Observation for This Task</span>
                </button>
              </div>
            ) : (
              <div style={{ color: 'var(--color-text-muted)', textAlign: 'center', padding: 'var(--space-6)' }}>
                Select a task on the left to review instructions.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
