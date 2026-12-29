import { useEffect, useRef } from 'react';
import './ConfirmDialog.css';

export type ConfirmationAction = 'new-game' | 'reset-storage';

export function ConfirmDialog({ action, onConfirm, onCancel }: {
  action: ConfirmationAction;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const opener = document.activeElement;
    dialog.showModal();
    cancelRef.current?.focus();
    return () => {
      dialog.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  const newGame = action === 'new-game';
  return (
    <dialog className="confirm-dialog" ref={dialogRef}
      aria-labelledby="confirmation-heading" aria-describedby="confirmation-description"
      onCancel={(event) => { event.preventDefault(); onCancel(); }}
      onClose={(event) => { if (!event.currentTarget.open) onCancel(); }}>
      <h2 id="confirmation-heading">{newGame ? 'Neue Partie starten?' : 'Gespeicherte Daten löschen?'}</h2>
      <p id="confirmation-description">{newGame
        ? 'Die aktuelle Partie und alle Eingaben werden gelöscht. Das kann nicht rückgängig gemacht werden.'
        : 'Die gespeicherten Daten werden endgültig gelöscht. Lade sie vorher herunter, wenn du sie behalten möchtest.'}</p>
      <div className="confirm-dialog-actions">
        <button type="button" ref={cancelRef} autoFocus onClick={onCancel}>Abbrechen</button>
        <button type="button" className="confirm-dialog-danger" onClick={onConfirm}>
          {newGame ? 'Partie verwerfen' : 'Daten löschen'}
        </button>
      </div>
    </dialog>
  );
}
