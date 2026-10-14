import React, { useState, useEffect } from 'react';
import { useIncident } from '../../app/context/IncidentContext';
import { taskService } from '../../services/taskService';
import { VerificationTask } from '../../types/task';
import { MetricCard } from '../../components/ui/MetricCard';
import { LoadingSkeleton } from '../../components/ui/LoadingSkeleton';
import { IllustrativeMapPanel } from '../../components/evidence/IllustrativeMapPanel';
import { ClipboardList, AlertTriangle, Clock, ShieldAlert, PlusCircle, Target, ArrowRight, CheckCircle2 } from 'lucide-react';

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
      setTasks(res.data);
      if (res.data.length > 0) {
        setSelectedTask(res.data[0]);
      }
      setIsLoading(false);
    });
  }, [selectedIncidentId]);

  return (
    <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 'var(--space-4)' }}>
        <div>
          <div style={{ fontSize: 'var(--font-size-2xs)', fontWeight: 'var(--font-weight-black)', color: 'var(--color-accent-primary)', textTransform: 'uppercase', letterSpacing: '0.12em' }}>
            RESPONDER TACTICAL WORKSPACE · FIELD OPERATIONS
          </div>
          <h1 style={{ fontSize: 'var(--font-size-2xl)', marginTop: '2px', color: 'var(--color-text-primary)' }}>
            Assigned Field Verification Targets
          </h1>
          <p style={{ color: 'var(--color-text-secondary)', fontSize: 'var(--font-size-sm)', marginTop: '2px', maxWidth: '820px' }}>
            Verify physical infrastructure, access barricades, and shelter intake conditions. Differentiate personal visual inspection from radio relay.
          </p>
        </div>

        <button className="btn btn-primary" onClick={() => onNavigateView('submit')}>
          <PlusCircle size={15} />
          <span>New Field Observation</span>
        </button>
      </div>

      {/* Field Safety Directive Notice */}
      <div
        style={{
          padding: 'var(--space-3) var(--space-4)',
          backgroundColor: 'var(--status-ageing-bg)',
          border: '1px solid var(--status-ageing-border)',
          borderRadius: 'var(--radius-md)',
          color: 'var(--status-ageing-text)',
          fontSize: 'var(--font-size-xs)',
          display: 'flex',
          gap: 'var(--space-3)',
          alignItems: 'center'
        }}
      >
        <ShieldAlert size={18} style={{ flexShrink: 0 }} />
        <div>
          <strong>Safety Precedence:</strong> Never compromise personnel safety to verify a property. If fallen power lines or deep currents prevent inspection, submit the observation as <em>"Unable to verify"</em> with limitations documented.
        </div>
      </div>

      {/* Metrics Row (Inspired by Reference B: Active Operations) */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 'var(--space-3)' }}>
        <MetricCard label="Assigned Tasks" value={tasks.length} subtext="Active Field Targets" icon={ClipboardList} accentColor="#0284c7" />
        <MetricCard label="High Priority" value={tasks.filter((t) => t.priority === 'HIGH').length} subtext="Critical Decision Blockers" icon={AlertTriangle} accentColor="#ef4444" iconBgColor="rgba(239, 68, 68, 0.15)" />
        <MetricCard label="Pending Completion" value={tasks.filter((t) => t.status !== 'REVIEWED').length} subtext="Awaiting Observation" icon={Clock} accentColor="#f59e0b" iconBgColor="rgba(245, 158, 11, 0.15)" />
        <MetricCard label="Reviewed Today" value={tasks.filter((t) => t.status === 'REVIEWED').length} subtext="Verified by Supervisor" icon={CheckCircle2} accentColor="#10b981" iconBgColor="rgba(16, 185, 129, 0.15)" />
      </div>

      {/* Main Grid: Mission Task List + Map & Briefing */}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.25fr) minmax(380px, 1fr)', gap: 'var(--space-5)' }}>
        {/* Task Cards List (Inspired by Reference B: Assigned Missions) */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column' }}>
          <div className="card-header">
            <div>
              <h2 className="card-title">Assigned Field Mission Queue ({tasks.length})</h2>
              <p className="card-subtitle">Select a target to view spatial briefing and execute observation</p>
            </div>
          </div>
          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
            {isLoading ? (
              <LoadingSkeleton rows={4} />
            ) : (
              tasks.map((task) => {
                const isSelected = selectedTask?.id === task.id;
                const isHigh = task.priority === 'HIGH';

                return (
                  <div
                    key={task.id}
                    onClick={() => setSelectedTask(task)}
                    style={{
                      padding: 'var(--space-4)',
                      border: isSelected ? '2px solid var(--color-accent-primary)' : '1px solid var(--color-border)',
                      borderRadius: 'var(--radius-md)',
                      cursor: 'pointer',
                      backgroundColor: isSelected ? 'var(--color-accent-primary-subtle)' : 'var(--color-bg-surface-elevated)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 'var(--space-2)',
                      transition: 'all var(--transition-fast)'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <Target size={15} style={{ color: isHigh ? '#ef4444' : '#f59e0b' }} />
                        <span style={{ fontWeight: 'bold', fontSize: 'var(--font-size-sm)', color: 'var(--color-text-primary)' }}>
                          {task.title}
                        </span>
                      </div>
                      <span
                        style={{
                          fontSize: '10px',
                          fontWeight: 'bold',
                          padding: '2px 8px',
                          borderRadius: 'var(--radius-full)',
                          backgroundColor: isHigh ? 'var(--status-contested-bg)' : 'var(--status-ageing-bg)',
                          color: isHigh ? 'var(--status-contested-text)' : 'var(--status-ageing-text)',
                          border: isHigh ? '1px solid var(--status-contested-border)' : '1px solid var(--status-ageing-border)'
                        }}
                      >
                        {task.priority}
                      </span>
                    </div>

                    <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-secondary)' }}>
                      <strong>Asset / Location:</strong> {task.asset}
                    </div>

                    <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-muted)', lineHeight: 1.4 }}>
                      {task.why}
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11px', color: 'var(--color-text-muted)', marginTop: 'var(--space-1)' }}>
                      <span>Due Window: <strong style={{ color: 'var(--color-text-primary)' }}>{task.dueTime}</strong></span>
                      <span style={{ fontWeight: 'bold', color: task.status === 'REVIEWED' ? 'var(--status-supported-text)' : 'var(--color-text-secondary)' }}>
                        Status: {task.status}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Selected Task Target Map & Action Briefing */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column' }}>
          <div className="card-header">
            <div>
              <h2 className="card-title">Target Location & Mission Briefing</h2>
              <p className="card-subtitle">Spatial context and instructions for selected target</p>
            </div>
            {selectedTask && (
              <span style={{ fontSize: '11px', fontWeight: 'bold', color: 'var(--color-accent-primary)' }}>
                {selectedTask.id}
              </span>
            )}
          </div>

          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)', flex: 1 }}>
            {selectedTask ? (
              <>
                {/* Map Focus */}
                <IllustrativeMapPanel
                  selectedFeatureId={selectedTask.relatedEvidenceId}
                  height="220px"
                  showLayers={false}
                />

                <div>
                  <h3 style={{ fontSize: 'var(--font-size-md)', color: 'var(--color-text-primary)' }}>
                    {selectedTask.title}
                  </h3>
                  <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-muted)', marginTop: '2px' }}>
                    {selectedTask.asset} ({selectedTask.locationScope})
                  </div>
                </div>

                <div
                  style={{
                    padding: 'var(--space-3)',
                    backgroundColor: 'var(--color-bg-surface-elevated)',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--color-border)',
                    fontSize: 'var(--font-size-xs)',
                    lineHeight: 1.6
                  }}
                >
                  <div style={{ fontWeight: 'bold', color: 'var(--color-text-primary)', marginBottom: '2px' }}>
                    Observation Objective:
                  </div>
                  <div>{selectedTask.detail}</div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: 'var(--font-size-xs)', color: 'var(--color-text-secondary)' }}>
                  <div><strong>Property to Record:</strong> {selectedTask.property}</div>
                  <div><strong>Assigned Team:</strong> {selectedTask.assignedTo || 'Unit 4 (First-Hand Responder)'}</div>
                  <div><strong>Deadline:</strong> {selectedTask.dueTime}</div>
                </div>

                {/* Primary Action Button */}
                <button
                  className="btn btn-primary"
                  style={{ width: '100%', padding: '10px', marginTop: 'auto', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}
                  onClick={() => onStartObservation(selectedTask)}
                >
                  <PlusCircle size={16} />
                  <span>Execute Observation for This Task</span>
                  <ArrowRight size={15} />
                </button>
              </>
            ) : (
              <div style={{ color: 'var(--color-text-muted)', textAlign: 'center', padding: 'var(--space-8)' }}>
                Select a mission task on the left to review target briefing.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
