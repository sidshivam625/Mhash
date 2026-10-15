import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { useUiText } from '@/state/LanguageContext';

interface DialogProps {
  open: boolean;
  title: string;
  subtitle?: string;
  /** 'side' slides in from the right (evidence inspector); 'center' is a normal modal. */
  placement?: 'center' | 'side';
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
}

/** Wraps the native <dialog>, which supplies the focus trap, Escape handling and inert background for free. */
export function Dialog({ open, title, subtitle, placement = 'center', onClose, footer, children }: DialogProps) {
  const t = useUiText();
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={`dialog dialog--${placement}`}
      onClose={onClose}
      onClick={event => { if (event.target === ref.current) onClose(); }}
      aria-labelledby="dialog-title"
    >
      {open && (
        <div className="dialog__content">
          <header className="dialog__header">
            <div>
              <h2 id="dialog-title">{title}</h2>
              {subtitle && <p className="panel__subtitle">{subtitle}</p>}
            </div>
            <button type="button" className="icon-button" onClick={onClose} aria-label={t('Close')}><X size={18} /></button>
          </header>
          <div className="dialog__body">{children}</div>
          {footer && <footer className="dialog__footer">{footer}</footer>}
        </div>
      )}
    </dialog>
  );
}
