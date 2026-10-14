import { Laptop, Moon, Sun } from 'lucide-react';
import { useTheme, type ThemeMode } from '@/state/ThemeContext';

const OPTIONS: { mode: ThemeMode; label: string; Icon: typeof Sun }[] = [
  { mode: 'light', label: 'Light', Icon: Sun },
  { mode: 'dark', label: 'Dark', Icon: Moon },
  { mode: 'system', label: 'Auto', Icon: Laptop }
];

export function ThemeSwitch() {
  const { mode, setMode } = useTheme();
  return (
    <div className="segmented" role="group" aria-label="Colour theme">
      {OPTIONS.map(({ mode: option, label, Icon }) => (
        <button key={option} type="button" className={`segmented__option${mode === option ? ' is-active' : ''}`}
          aria-pressed={mode === option} onClick={() => setMode(option)}>
          <Icon size={13} aria-hidden /><span>{label}</span>
        </button>
      ))}
    </div>
  );
}
