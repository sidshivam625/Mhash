import React, { createContext, useContext, useState, useEffect } from 'react';
import { Incident } from '../../types/incident';
import { incidentService } from '../../services/incidentService';

interface IncidentContextValue {
  incidents: Incident[];
  selectedIncident: Incident | null;
  selectedIncidentId: string;
  setSelectedIncidentId: (id: string) => void;
  followedIncidentIds: string[];
  toggleFollowIncident: (id: string) => boolean;
  isLoading: boolean;
}

const IncidentContext = createContext<IncidentContextValue | undefined>(undefined);

export const IncidentProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [selectedIncidentId, setSelectedIncidentId] = useState<string>('inc-tohk-01');
  const [followedIncidentIds, setFollowedIncidentIds] = useState<string[]>(['inc-tohk-01']);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  useEffect(() => {
    incidentService.getIncidents().then((res) => {
      setIncidents(res.data);
      if (res.data.length > 0 && !res.data.some((i) => i.id === selectedIncidentId)) {
        setSelectedIncidentId(res.data[0].id);
      }
      setIsLoading(false);
    });
  }, []);

  const toggleFollowIncident = (id: string): boolean => {
    const isCurrentlyFollowed = followedIncidentIds.includes(id);
    let next: string[];
    if (isCurrentlyFollowed) {
      next = followedIncidentIds.filter((item) => item !== id);
    } else {
      next = [...followedIncidentIds, id];
    }
    setFollowedIncidentIds(next);
    return !isCurrentlyFollowed;
  };

  const selectedIncident = incidents.find((i) => i.id === selectedIncidentId) || null;

  return (
    <IncidentContext.Provider
      value={{
        incidents,
        selectedIncident,
        selectedIncidentId,
        setSelectedIncidentId,
        followedIncidentIds,
        toggleFollowIncident,
        isLoading
      }}
    >
      {children}
    </IncidentContext.Provider>
  );
};

export const useIncident = (): IncidentContextValue => {
  const context = useContext(IncidentContext);
  if (!context) {
    throw new Error('useIncident must be used within an IncidentProvider');
  }
  return context;
};
