import { useEffect, useMemo, useState } from 'react';
import { applyAction, createGame, replayGame, undoGame } from './game/engine';
import { GameRuleError } from './game/errors';
import type { GameAction, GameRecord, GameSetup, GameState } from './game/types';
import { ActionControls, ActionFeedback } from './ui/ActionControls';
import { ScoreTable } from './ui/ScoreTable';
import { SetupForm } from './ui/SetupForm';
import { feedbackCells } from './ui/tableFeedback';
import type { TableFeedback } from './ui/tableFeedback';

function actionFeedback(state: GameState, action: GameAction): string {
  const round = state.rounds[state.roundIndex]!;
  const playerLabel = (id: string) => {
    const index = state.setup.players.findIndex((player) => player.id === id);
    return `${state.setup.players[index]!.name} · Platz ${index + 1}`;
  };
  const context = `Runde ${round.spec.index + 1}`;
  if (action.type === 'bid') {
    return `${context} · Ansage erfasst: ${playerLabel(action.playerId)}: ${action.value} ${action.value === 1 ? 'Stich' : 'Stiche'}.`;
  }
  const result = action.playerIds.length === 1 ? 'Gewinner erfasst' : 'Beef erfasst';
  const players = action.playerIds.map(playerLabel).join(', ');
  if (action.type === 'draw') {
    return `${context} · Entscheidungsziehen · ${result}: ${players}.${action.playerIds.length === 1 ? ' Beef aufgelöst.' : ''}`;
  }
  return `${context} · Stich ${round.turnsPlayed + 1} · ${result}: ${players}.`;
}

export default function App() {
  const [game, setGame] = useState<GameRecord | null>(null);
  const [previousSetup, setPreviousSetup] = useState<GameSetup | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [lastActionFeedback, setLastActionFeedback] = useState<string | null>(null);
  const [previewIds, setPreviewIds] = useState<readonly string[]>([]);
  const [transition, setTransition] = useState<{
    before: GameState;
    action: GameAction;
    undo: boolean;
  } | null>(null);
  const state = useMemo(() => game ? replayGame(game) : null, [game]);
  const recordedCells = useMemo(() => {
    if (!state || !transition) return [];
    return transition.undo
      ? feedbackCells(state, transition.before, transition.action)
      : feedbackCells(transition.before, state, transition.action);
  }, [state, transition]);
  const tableFeedback: TableFeedback = {
    revision,
    selected: state ? previewIds.map((playerId) => ({
      roundId: state.rounds[state.roundIndex]!.spec.id,
      playerId,
    })) : [],
    recorded: recordedCells,
  };

  useEffect(() => {
    if (!game || game.actions.length === 0) return;
    const warnOnReload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warnOnReload);
    return () => window.removeEventListener('beforeunload', warnOnReload);
  }, [game]);

  function recordAction(action: GameAction) {
    if (!game || !state) return;
    try {
      setGame(applyAction(game, action));
      setTransition({ before: state, action, undo: false });
      setPreviewIds([]);
      setLastActionFeedback(actionFeedback(state, action));
      setRevision((value) => value + 1);
      setError(null);
    } catch (error) {
      if (!(error instanceof GameRuleError)) throw error;
      setError('Diese Eingabe ist in der aktuellen Spielsituation nicht erlaubt. Bitte die Auswahl prüfen.');
    }
  }

  function newGame() {
    if (!game || !window.confirm('Aktuelle Partie verwerfen und eine neue Partie einrichten? Alle Eingaben dieser Partie gehen verloren.')) return;
    setPreviousSetup(game.setup);
    setGame(null);
    setError(null);
    setLastActionFeedback(null);
    setPreviewIds([]);
    setTransition(null);
  }

  const round = state?.rounds[state.roundIndex];
  const bidder = state?.setup.players.find((player) => player.id === state.nextBidderId);
  const announcement = !state ? 'Neue Partie einrichten.'
    : state.phase === 'complete' ? 'Partie abgeschlossen. Alle Punkte stehen fest.'
      : state.phase === 'announcing' ? `Runde ${state.roundIndex + 1}. ${bidder!.name} sagt an.`
        : state.phase === 'final-draw' ? 'Spielende: Entscheidungsziehen für den offenen Beef.'
          : `Runde ${state.roundIndex + 1}. Stich ${round!.turnsPlayed + 1} von ${round!.spec.cards}.`;
  const highest = state ? Math.max(...Object.values(state.totals)) : 0;
  const winners = state?.setup.players.filter((player) => state.totals[player.id] === highest) ?? [];

  return (
    <main>
      <header className="page-header">
        <div>
          <p className="eyebrow">Schweizer Karten · 36 Karten</p>
          <h1>FTN <span>Punkte zählen.</span></h1>
        </div>
        {game && (
          <nav className="game-toolbar" aria-label="Partie verwalten">
            <button type="button" disabled={game.actions.length === 0} onClick={() => {
              if (!state || game.actions.length === 0) return;
              setTransition({ before: state, action: game.actions.at(-1)!, undo: true });
              setPreviewIds([]);
              setGame(undoGame(game));
              setRevision((value) => value + 1);
              setError(null);
              setLastActionFeedback('Letzte Eingabe zurückgenommen.');
            }}>Letzte Eingabe zurücknehmen</button>
            <button type="button" onClick={newGame}>Neue Partie</button>
          </nav>
        )}
      </header>
      <p className="storage-notice">Noch ohne Speicherung: Die Partie bleibt nur in diesem Tab. Beim Neuladen gehen Eingaben verloren.</p>
      <p className="phase-status" role="status" aria-live="polite" aria-atomic="true">{announcement}</p>
      {error && <p className="error" role="alert">{error}</p>}
      {!state ? (
        <SetupForm {...(previousSetup ? { initialSetup: previousSetup } : {})} onStart={(setup) => {
          setGame(createGame(setup));
          setRevision((value) => value + 1);
          setError(null);
          setLastActionFeedback(null);
          setPreviewIds([]);
          setTransition(null);
        }} />
      ) : (
        <>
          {state.phase === 'complete' && (
            <section className="completion" aria-labelledby="completion-heading">
              <p className="eyebrow">Endstand</p>
              <h2 id="completion-heading">{winners.length === 1 ? 'Gewonnen!' : 'Gemeinsamer Sieg!'}</h2>
              <ActionFeedback message={lastActionFeedback} />
              <ul>{winners.map((player) => (
                <li key={player.id}><strong>{player.name}</strong> · Platz {state.setup.players.indexOf(player) + 1} · {highest} Punkte</li>
              ))}</ul>
              <p>Die vollständige Abrechnung steht in der Tabelle. Mit „Zurücknehmen“ lässt sich auch die letzte Entscheidung korrigieren.</p>
            </section>
          )}
          <div className={`game-layout${state.phase === 'complete' ? ' game-layout-complete' : ''}`}>
            <ScoreTable state={state} feedback={tableFeedback} />
            {state.phase !== 'complete' && game && (
              <ActionControls state={state} revision={revision} onAction={recordAction}
                feedback={lastActionFeedback} onPreview={setPreviewIds} />
            )}
          </div>
        </>
      )}
      <details className="rules-reference">
        <summary>Punkte und Beef kurz erklärt</summary>
        <p>Genau 0 angesagt und erreicht: 7 Punkte. Sonst bei genauer Ansage: erreichte Stiche zum Quadrat plus 10. Bei Abweichung: −5 Punkte je Stich daneben.</p>
        <p>Gleich hohe Karten erzeugen Beef. Nur die verbliebenen Teilnehmer können die offenen Stiche gewinnen. Jeder Stich bleibt seiner ursprünglichen Runde zugeordnet. Entscheidungsziehen am Spielende erzeugt keinen neuen Stich.</p>
      </details>
    </main>
  );
}
