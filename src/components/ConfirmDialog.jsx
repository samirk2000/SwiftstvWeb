import { useEffect } from 'react';
import { FocusScope, setFocused, useFocusable } from './Focusable.jsx';
import { t } from '../lib/i18n.js';

/**
 * Simple yes/no question with two big buttons. Focus starts on "No" so an
 * accidental OK doesn't delete anything. Back closes it (App treats
 * [data-tv-modal-close] as the modal's close button).
 */
export default function ConfirmDialog({ open, title, message, confirmLabel, onCancel, onConfirm }) {
  const noRef = useFocusable('confirm-no');
  const yesRef = useFocusable('confirm-yes');

  useEffect(() => {
    if (!open) return undefined;
    const id = window.setTimeout(() => setFocused(noRef.ref.current, { native: false }), 40);
    return () => window.clearTimeout(id);
  }, [open, noRef.ref]);

  if (!open) return null;

  return (
    <div className="exit-overlay confirm-overlay" role="dialog" aria-modal="true">
      <FocusScope trap autoFocus className="exit-dialog">
        <h2>{title}</h2>
        {message ? <p>{message}</p> : null}
        <div className="exit-actions">
          <button ref={noRef.ref} tabIndex={0} className="btn-primary" data-focusable="true" onClick={onCancel}>
            {t('common.no')}
          </button>
          <button ref={yesRef.ref} tabIndex={0} className="btn-ghost" data-focusable="true" onClick={onConfirm}>
            {confirmLabel || t('common.yes')}
          </button>
        </div>
        <button type="button" data-tv-modal-close="true" className="confirm-hidden-close" tabIndex={-1} aria-hidden="true" onClick={onCancel} />
      </FocusScope>
    </div>
  );
}
