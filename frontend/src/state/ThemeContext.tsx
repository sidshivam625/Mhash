// Light / dark / follow-the-system, remembered on this device. Until the person chooses, the public gets the light
// reading theme and signed-in staff get the dark command theme.
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useStoredState } from '@/hooks/useStoredState';
import { useSession } from './SessionContext';

export type ThemeMode = 'light' | 'dark' | 'system';
type ResolvedTheme = 'light' | 'dark';

interface ThemeValue {
  mode: ThemeMode;
  resolved: ResolvedTheme;
  setMode: (mode: ThemeMode) => void;
}

const ThemeContext = createContext<ThemeValue | null>(null);
const DARK_QUERY = '(prefers-color-scheme: dark)';

function useSystemTheme(): ResolvedTheme {
  const [dark, setDark] = useState(() => window.matchMedia?.(DARK_QUERY).matches ?? false);
  useEffect(() => {
    const query = window.matchMedia?.(DARK_QUERY);
    if (!query) return;
    const onChange = (event: MediaQueryListEvent) => setDark(event.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return dark ? 'dark' : 'light';
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const { role } = useSession();
  const [saved, setSaved] = useStoredState<ThemeMode | null>('signal-theme', null);
  const system = useSystemTheme();

  const mode: ThemeMode = saved ?? (role === 'public' ? 'light' : 'dark');
  const resolved: ResolvedTheme = mode === 'system' ? system : mode;

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = resolved;
    root.style.colorScheme = resolved;
  }, [resolved]);

  const value = useMemo(() => ({ mode, resolved, setMode: setSaved }), [mode, resolved, setSaved]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeValue {
  const context = useContext(ThemeContext);
  if (!context) throw new Error('useTheme must be used inside <ThemeProvider>.');
  return context;
}
