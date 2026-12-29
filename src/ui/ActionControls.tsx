import { useEffect, useRef } from 'react';
import { getLegalBids } from '../game/engine';
import type { GameState } from '../game/types';
import type { EntryDraft } from './phoneInteraction';
import './ActionControls.css';

interface Props {
  state: GameState;
  draft: EntryDraft;
  onBidSelect: (value: number) => void;
  onBidConfirm: () => void;
  onBeefStart: () => void;
  onBeefConfirm: () => void;
  onBeefCancel: () => void;
  onUndo: () => void;
  canUndo: boolean;
  feedback: string | null;
}

function playerName(state: GameState, id: string): string {
  const index = state.setup.players.findIndex((player) => player.id === id);
  return `${state.setup.players[index]!.name} · Platz ${index + 1}`;
}

export function ActionFeedback({ message }: { message: string | null }) {
  return (
    <p className="action-feedback" role="status" aria-label="Letzte Eingabe"
      aria-live="polite" aria-atomic="true" title={message ?? undefined}>
      {message}
    </p>
  );
}

export function ActionControls({
  state, draft, onBidSelect, onBidConfirm, onBeefStart, onBeefConfirm,
  onBeefCancel, onUndo, canUndo, feedback,
}: Props) {
  const dock = useRef<HTMLElement>(null);
  const beefStart = useRef<HTMLButtonElement>(null);
  const beefCancel = useRef<HTMLButtonElement>(null);
  const ownedFocus = useRef(false);
  const previousBeefMode = useRef(draft.beefMode);

  useEffect(() => {
    if (previousBeefMode.current === draft.beefMode) return;
    previousBeefMode.current = draft.beefMode;
    // Mode changes from table cells must not steal their keyboard focus.
    if (dock.current?.contains(document.activeElement)
      || (ownedFocus.current && document.activeElement === document.body)) {
      (draft.beefMode ? beefCancel.current : beefStart.current)?.focus({ preventScroll: true });
    }
  }, [draft.beefMode]);

  const round = state.rounds[state.roundIndex]!;
  const bidding = state.phase === 'announcing';
  const finalDraw = state.phase === 'final-draw';
  const legal = bidding ? getLegalBids(state) : [];
  const total = Object.values(round.bids).reduce<number>((sum, value) => sum + (value ?? 0), 0);
  const forbidden = bidding
    ? Array.from({ length: round.spec.cards + 1 }, (_, value) => value)
      .find((value) => !legal.includes(value))
    : undefined;
  const lastBidder = round.spec.order[round.spec.order.length - 1]!;
  const forcedLastOne = round.spec.cards === 1 && state.beef !== null
    && !state.beef.eligibleIds.includes(lastBidder) && round.bids[lastBidder] === 1;
  const selectedNames = draft.selectedIds.map((id) => playerName(state, id)).join(', ');
  const heading = bidding
    ? `Ansage: ${playerName(state, state.nextBidderId!)}`
    : finalDraw ? 'Entscheidungsziehen' : `Stich ${round.turnsPlayed + 1} von ${round.spec.cards}`;

  return (
    <section className="action-dock" ref={dock} aria-labelledby="action-heading"
      onFocusCapture={() => { ownedFocus.current = true; }}
      onBlurCapture={(event) => {
        if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) {
          ownedFocus.current = false;
        }
      }}>
      <div className="action-dock-heading">
        <h2 id="action-heading" title={heading}>{heading}</h2>
        {bidding && <span className="action-dock-total" aria-label={`${total} angesagt bei ${round.spec.cards} Karten`}>
          {total} / {round.spec.cards} angesagt
        </span>}
      </div>
      {bidding ? (
        <form className="action-dock-bid" onSubmit={(event) => {
          event.preventDefault();
          if (draft.bid !== null && legal.includes(draft.bid)) onBidConfirm();
        }}>
          <div className="action-dock-numbers" role="group" aria-label="Stiche ansagen"
            aria-describedby={forbidden !== undefined ? 'forbidden-bid' : undefined}>
            {Array.from({ length: round.spec.cards + 1 }, (_, value) => (
              <button type="button" key={value} disabled={!legal.includes(value)}
                aria-pressed={draft.bid === value} aria-label={`${value} ${value === 1 ? 'Stich' : 'Stiche'}`}
                onClick={() => onBidSelect(value)}>{value}</button>
            ))}
          </div>
          {forbidden !== undefined && (
            <p id="forbidden-bid" className="action-dock-note">
              {forbidden} gesperrt: Ansagesumme darf nicht {round.spec.cards} sein.
            </p>
          )}
          <div className="action-dock-actions">
            <button className="action-dock-primary" type="submit"
              disabled={draft.bid === null || !legal.includes(draft.bid)}>
              Ansage bestätigen
            </button>
            <button type="button" disabled={!canUndo} onClick={onUndo} aria-label="Letzte Eingabe zurücknehmen">Rückgängig</button>
          </div>
        </form>
      ) : (
        <>
          {draft.beefMode ? (
            <p className="action-dock-selection" role="status" aria-label="Ausgewählte Beef-Spieler"
              aria-live="polite" aria-atomic="true" title={selectedNames}>
              {draft.selectedIds.length} ausgewählt{selectedNames ? `: ${selectedNames}` : ' · Zellen antippen'}
            </p>
          ) : (
            <p className="action-dock-note">
              {finalDraw ? 'Kein zusätzlicher Stich · ' : ''}Tippen: Sieg · Halten: Beef
            </p>
          )}
          <div className="action-dock-actions">
            {draft.beefMode ? (
              <>
                <button type="button" className="action-dock-primary"
                  disabled={draft.selectedIds.length < 2} onClick={onBeefConfirm}>
                  Beef bestätigen ({draft.selectedIds.length})
                </button>
                <button type="button" ref={beefCancel} onClick={onBeefCancel}>Abbrechen</button>
              </>
            ) : (
              <button type="button" ref={beefStart} onClick={onBeefStart}>Beef auswählen</button>
            )}
            <button type="button" disabled={!canUndo} onClick={onUndo} aria-label="Letzte Eingabe zurücknehmen">Rückgängig</button>
          </div>
        </>
      )}
      {forcedLastOne && <p className="action-dock-note">Letzte Ansage automatisch 1 · 0 war gesperrt.</p>}
      <ActionFeedback message={feedback} />
    </section>
  );
}
