import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { UserRole } from '../../types/role';

export type ThemeMode = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

export interface ThemeContextValue {
  /** Selected mode: 'light', 'dark', or 'system' */
  mode: ThemeMode;
  /** Effective rendered theme: 'light' or 'dark' (kept as `theme` for backward compatibility) */
  theme: ResolvedTheme;
  /** Resolved theme alias */
  resolvedTheme: ResolvedTheme;
  /** Change the theme mode */
  setMode: (mode: ThemeMode) => void;
  /** Quick toggle through modes: dark -> light -> system -> dark */
  toggleTheme: () => void;
  /** Explicitly set resolved theme */
  setTheme: (theme: ResolvedTheme) => void;
  /** Whether the user has explicitly overridden the role default */
  isUserOverridden: boolean;
  /** Reset preference back to role default */
  resetToRoleDefault: () => void;
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

const STORAGE_KEY = 'signal_theme_mode';
const LEGACY_KEY = 'signal_user_theme_override';

function getSystemPreference(): ResolvedTheme {
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'dark';
}

interface ThemeProviderProps {
  role: UserRole;
  children: React.ReactNode;
}

export const ThemeProvider: React.FC<ThemeProviderProps> = ({ role, children }) => {
  // Determine role default mode: Public -> light, Analyst/Responder -> dark
  const roleDefaultMode: ThemeMode = role === 'public' ? 'light' : 'dark';

  const [savedMode, setSavedMode] = useState<ThemeMode | null>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_KEY);
      if (stored === 'dark' || stored === 'light' || stored === 'system') {
        return stored as ThemeMode;
      }
    } catch {
      // Storage access may be restricted
    }
    return null;
  });

  const [systemTheme, setSystemTheme] = useState<ResolvedTheme>(getSystemPreference);

  // Listen to OS system color-scheme changes
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = (e: MediaQueryListEvent) => {
      setSystemTheme(e.matches ? 'dark' : 'light');
    };

    if (mediaQuery.addEventListener) {
      mediaQuery.addEventListener('change', handler);
      return () => mediaQuery.removeEventListener('change', handler);
    } else if ('addListener' in mediaQuery) {
      // Compatibility with older WebKit browsers
      (mediaQuery as { addListener: (cb: (e: MediaQueryListEvent) => void) => void }).addListener(handler);
      return () => {
        (mediaQuery as { removeListener: (cb: (e: MediaQueryListEvent) => void) => void }).removeListener(handler);
      };
    }
  }, []);

  const activeMode: ThemeMode = savedMode || roleDefaultMode;
  const resolvedTheme: ResolvedTheme = activeMode === 'system' ? systemTheme : activeMode;

  // Sync with DOM element attributes
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', resolvedTheme);
    document.documentElement.setAttribute('data-theme-mode', activeMode);
    document.documentElement.style.colorScheme = resolvedTheme;
  }, [resolvedTheme, activeMode]);

  const setMode = useCallback((newMode: ThemeMode) => {
    setSavedMode(newMode);
    try {
      localStorage.setItem(STORAGE_KEY, newMode);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const setTheme = useCallback((theme: ResolvedTheme) => {
    setMode(theme);
  }, [setMode]);

  const toggleTheme = useCallback(() => {
    setMode(activeMode === 'dark' ? 'light' : activeMode === 'light' ? 'system' : 'dark');
  }, [activeMode, setMode]);

  const resetToRoleDefault = useCallback(() => {
    setSavedMode(null);
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(LEGACY_KEY);
    } catch {
      // Ignore storage errors
    }
  }, []);

  return (
    <ThemeContext.Provider
      value={{
        mode: activeMode,
        theme: resolvedTheme,
        resolvedTheme,
        setMode,
        toggleTheme,
        setTheme,
        isUserOverridden: savedMode !== null,
        resetToRoleDefault
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = (): ThemeContextValue => {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
};
