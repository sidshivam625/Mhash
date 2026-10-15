import React from 'react';
import { SecurityNoticeBanner } from './SecurityNoticeBanner';
import { TopBar } from './TopBar';
import { Sidebar } from './Sidebar';

interface AppShellProps {
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({ children }) => {
  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <SecurityNoticeBanner />
      <TopBar />
      <div className="app-layout-container" style={{ display: 'flex', flex: 1, minHeight: 'calc(100vh - 100px)' }}>
        <Sidebar />
        <main
          className="app-main-content"
          style={{
            flex: 1,
            padding: 'var(--space-6) var(--space-8)',
            maxWidth: 'var(--content-max-width)',
            width: '100%',
            margin: '0 auto',
            overflowY: 'auto'
          }}
          id="main-content"
          tabIndex={-1}
        >
          {children}
        </main>
      </div>
    </div>
  );
};
