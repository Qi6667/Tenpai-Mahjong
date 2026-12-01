import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import './guide.css';

interface GuideDialogProps {
  title: string;
  subtitle: string;
  kind: 'rules' | 'yaku';
  onClose: () => void;
  children: ReactNode;
}

/** Render outside the rotated table so the learning guide stays readable on phones. */
export function GuideDialog({ title, subtitle, kind, onClose, children }: GuideDialogProps) {
  const panel = useRef<HTMLElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panel.current?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeRef.current();
      }
      if (event.key !== 'Tab' || !panel.current) return;
      const focusable = [...panel.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), a[href], [tabindex="0"]',
      )].filter((element) => element.offsetParent !== null);
      const first = focusable[0];
      const last = focusable.at(-1);
      if (!first || !last) {
        event.preventDefault();
        panel.current.focus();
      } else if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || document.activeElement === panel.current)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', keydown, true);
    return () => {
      document.removeEventListener('keydown', keydown, true);
      document.body.style.overflow = previousOverflow;
      previous?.focus();
    };
  }, []);

  return createPortal(
    <div className="guide-backdrop" onClick={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section
        ref={panel}
        className={'guide-dialog guide-' + kind}
        role="dialog"
        aria-modal="true"
        aria-labelledby={kind + '-guide-title'}
        aria-describedby={kind + '-guide-subtitle'}
        tabIndex={-1}
      >
        <header className="guide-heading">
          <div>
            <h2 id={kind + '-guide-title'}>{title}</h2>
            <p id={kind + '-guide-subtitle'}>{subtitle}</p>
          </div>
          <button type="button" className="guide-close" onClick={onClose} aria-label={'关闭' + (kind === 'rules' ? '规则' : '役种')}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
              <path d="m6 6 12 12M6 18 18 6" />
            </svg>
          </button>
        </header>
        <div className="guide-content">{children}</div>
      </section>
    </div>,
    document.body,
  );
}
