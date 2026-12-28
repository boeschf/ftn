import { useEffect, useRef, useState } from 'react';
import { getLegalBids } from '../game/engine';
import type { GameAction, GameState } from '../game/types';

interface Props {
  state: GameState;
  revision: number;
  feedback: string | null;
  onAction: (action: GameAction) => void;
  onPreview: (playerIds: readonly string[]) => void;
}

function playerName(state: GameState, id: string): string {
  const index = state.setup.players.findIndex((player) => player.id === id);
  return `${state.setup.players[index]!.name} · Platz ${index + 1}`;
}

function AnnouncementSummary({ state }: { state: GameState }) {
  const round = state.rounds[state.roundIndex]!;
  return (
    <ol className="announcement-list" aria-label="Ansagen in Spielreihenfolge">
      {round.spec.order.map((id) => {
        const value = round.bids[id];
        const automatic = value !== null && round.spec.cards === 1 && state.beef !== null
          && !state.beef.eligibleIds.includes(id);
        return (
          <li key={id} aria-current={state.nextBidderId === id ? 'step' : undefined}>
            <span>{playerName(state, id)}</span>
            <strong>{value === null ? 'noch offen' : `${value} angesagt`}</strong>
            {automatic && (
              <small>
                {value === 1
                  ? 'Automatisch 1: nicht am Beef beteiligt; als letzte Ansage ist 0 verboten.'
                  : 'Automatisch 0: nicht am Beef beteiligt.'}
              </small>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function BidControls({ state, onAction, onPreview }: Pick<Props, 'state' | 'onAction' | 'onPreview'>) {
  const [selected, setSelected] = useState<number | null>(null);
  const round = state.rounds[state.roundIndex]!;
  const legal = getLegalBids(state);
  const total = Object.values(round.bids).reduce<number>((sum, value) => sum + (value ?? 0), 0);
  const forbidden = Array.from({ length: round.spec.cards + 1 }, (_, value) => value)
    .find((value) => !legal.includes(value));
  return (
    <>
      <h3>Ansage: {playerName(state, state.nextBidderId!)}</h3>
      <p>Summe angesagt: <strong>{total}</strong> · Karten pro Person: {round.spec.cards}</p>
      {forbidden !== undefined && (
        <p id="forbidden-bid" className="notice">
          {forbidden} ist verboten: Die letzte Ansage darf die Summe nicht auf {round.spec.cards} bringen.
        </p>
      )}
      <form onSubmit={(event) => {
        event.preventDefault();
        if (selected !== null) onAction({ type: 'bid', playerId: state.nextBidderId!, value: selected });
      }}>
        <fieldset aria-describedby={forbidden !== undefined ? 'forbidden-bid' : undefined}>
          <legend>Wie viele Stiche?</legend>
          <div className="number-choices">
            {Array.from({ length: round.spec.cards + 1 }, (_, value) => (
              <button
                type="button"
                key={value}
                disabled={!legal.includes(value)}
                aria-pressed={selected === value}
                aria-label={`${value} Stiche`}
                autoFocus={value === legal[0]}
                onClick={() => {
                  setSelected(value);
                  onPreview([state.nextBidderId!]);
                }}
              >{value}</button>
            ))}
          </div>
        </fieldset>
        <p className="selection-feedback" role="status" aria-label="Ausgewählte Ansage" aria-live="polite" aria-atomic="true">
          {selected === null ? 'Noch keine Ansage ausgewählt.' : `Ausgewählt: ${selected} ${selected === 1 ? 'Stich' : 'Stiche'}.`}
        </p>
        <button className="primary confirm-bid" type="submit" disabled={selected === null}>
          Ansage bestätigen
        </button>
      </form>
    </>
  );
}

function OutcomeControls({ state, revision, onAction, onPreview }: Omit<Props, 'feedback'>) {
  const [choice, setChoice] = useState<{
    context: number;
    beefMode: boolean;
    selected: readonly string[];
  }>({ context: revision, beefMode: false, selected: [] });
  const currentChoice = choice.context === revision ? choice : null;
  const beefMode = currentChoice?.beefMode ?? false;
  const selected: readonly string[] = currentChoice?.selected ?? [];
  const firstEligible = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // Keep a surviving button's focus; restore it only if a removed control held focus.
    if (document.activeElement === document.body) firstEligible.current?.focus();
  }, [revision]);
  const finalDraw = state.phase === 'final-draw';
  const round = state.rounds[state.roundIndex]!;
  const type = finalDraw ? 'draw' : 'turn';
  return (
    <>
      <h3>{finalDraw ? 'Entscheidungsziehen' : `Stich ${round.turnsPlayed + 1} von ${round.spec.cards}`}</h3>
      <p>
        {finalDraw
          ? 'Nur die verbliebenen Beef-Spieler ziehen. Es entsteht kein zusätzlicher Stich.'
          : state.beef
            ? 'Nur die verbliebenen Beef-Spieler können diesen Stich gewinnen.'
            : 'Ein Tipp auf den Namen erfasst den gewonnenen Stich.'}
      </p>
      <div className="mode-switch" aria-label="Ergebnisart">
        <button type="button" aria-pressed={!beefMode} onClick={() => {
          setChoice({ context: revision, beefMode: false, selected: [] });
          onPreview([]);
        }}>
          Einzelner Gewinner
        </button>
        <button type="button" aria-pressed={beefMode} onClick={() => {
          setChoice({ context: revision, beefMode: true, selected: [] });
          onPreview([]);
        }}>
          Beef auswählen
        </button>
      </div>
      {beefMode && <p id="beef-selection-help">Mindestens zwei gleich hohe Spieler auswählen und bestätigen.</p>}
      <div className="player-choices" role="group" aria-label={beefMode ? 'Am Gleichstand beteiligt' : 'Gewinner auswählen'}
        aria-describedby={beefMode ? 'beef-selection-help' : undefined}>
        {state.setup.players.map((player, index) => {
          const eligible = state.eligibleIds.includes(player.id);
          return (
            <button
              type="button"
              key={player.id}
              ref={player.id === state.eligibleIds[0] ? firstEligible : undefined}
              disabled={!eligible}
              aria-pressed={beefMode ? selected.includes(player.id) : undefined}
              onClick={() => {
                if (!beefMode) {
                  onAction({ type, playerIds: [player.id] });
                } else {
                  const playerIds = selected.includes(player.id)
                    ? selected.filter((id) => id !== player.id) : [...selected, player.id];
                  setChoice({ context: revision, beefMode: true, selected: playerIds });
                  onPreview(playerIds);
                }
              }}
            >
              <strong>{player.name}</strong>
              <small>Platz {index + 1}{!eligible ? ' · nicht im Beef' : ''}</small>
            </button>
          );
        })}
      </div>
      {beefMode && (
        <>
          <p className="selection-feedback" role="status" aria-label="Ausgewählte Beef-Spieler" aria-live="polite" aria-atomic="true">
            {selected.length === 0 ? 'Noch keine Spieler ausgewählt.' : `Ausgewählt (${selected.length}): ${selected.map((id) => playerName(state, id)).join(', ')}.`}
          </p>
          <button type="button" className="primary" disabled={selected.length < 2}
            onClick={() => onAction({ type, playerIds: selected })}>
            Beef bestätigen ({selected.length})
          </button>
        </>
      )}
    </>
  );
}

export function ActionFeedback({ message }: { message: string | null }) {
  return (
    <p className="action-feedback" role="status" aria-label="Letzte Eingabe" aria-live="polite" aria-atomic="true">
      {message}
    </p>
  );
}

export function ActionControls({ state, revision, onAction, onPreview, feedback }: Props) {
  const round = state.rounds[state.roundIndex]!;
  const phaseKey = `${round.spec.id}:${state.phase}:${revision}`;
  return (
    <section className="action-panel" aria-labelledby="action-heading">
      <p className="eyebrow">Runde {state.roundIndex + 1} · {round.spec.cards} {round.spec.cards === 1 ? 'Karte' : 'Karten'} pro Person</p>
      <h2 id="action-heading">{state.phase === 'announcing' ? 'Stiche ansagen' : state.phase === 'final-draw' ? 'Letzten Beef klären' : 'Ergebnis erfassen'}</h2>
      {state.beef && (
        <aside className="beef-pool" aria-label="Offene Stiche im Beef">
          <strong>Beef offen</strong>
          <ul>
            {Object.entries(state.beef.pending).map(([roundId, count]) => {
              const original = state.rounds.find((entry) => entry.spec.id === roundId)!;
              return <li key={roundId}>Runde {original.spec.index + 1}: {count} {count === 1 ? 'Stich' : 'Stiche'}</li>;
            })}
          </ul>
          <p>Jeder Stich zählt in seiner ursprünglichen Runde.</p>
        </aside>
      )}
      <ActionFeedback message={feedback} />
      {state.phase === 'announcing'
        ? <BidControls key={phaseKey} state={state} onAction={onAction} onPreview={onPreview} />
        : <OutcomeControls key={`${round.spec.id}:${state.phase}`} state={state} revision={revision} onAction={onAction} onPreview={onPreview} />}
      <details className="announcement-details" open={state.phase === 'announcing'}>
        <summary>Ansagen dieser Runde</summary>
        <AnnouncementSummary state={state} />
      </details>
    </section>
  );
}
