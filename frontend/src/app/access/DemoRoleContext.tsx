import React, { createContext, useContext, useState } from 'react';
import { UserRole, ROLE_CONFIGS } from '../../types/role';

interface DemoRoleContextValue {
  role: UserRole;
  currentView: string;
  setRole: (role: UserRole) => void;
  setCurrentView: (view: string) => void;
  isAllowedView: (view: string) => boolean;
}

const DemoRoleContext = createContext<DemoRoleContextValue | undefined>(undefined);

export const DemoRoleProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [role, setRoleState] = useState<UserRole>('public');
  // Open the existing global incident globe as the application's landing view.
  const [currentView, setCurrentView] = useState<string>('explore');

  const setRole = (newRole: UserRole) => {
    setRoleState(newRole);
    // When role changes, switch to default view for that role
    if (newRole === 'public') {
      setCurrentView('overview');
    } else if (newRole === 'analyst') {
      setCurrentView('overview');
    } else if (newRole === 'responder') {
      setCurrentView('field-tasks');
    }
  };

  const isAllowedView = (view: string) => {
    return ROLE_CONFIGS[role].allowedViews.includes(view);
  };

  return (
    <DemoRoleContext.Provider
      value={{
        role,
        currentView,
        setRole,
        setCurrentView,
        isAllowedView
      }}
    >
      {children}
    </DemoRoleContext.Provider>
  );
};

export const useDemoRole = (): DemoRoleContextValue => {
  const context = useContext(DemoRoleContext);
  if (!context) {
    throw new Error('useDemoRole must be used within a DemoRoleProvider');
  }
  return context;
};
