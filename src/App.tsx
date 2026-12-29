import { useEffect, useMemo, useRef, useState } from 'react';
import { applyAction, createGame, getLegalBids, replayGame, undoGame } from './game/engine';
import { GameRuleError } from './game/errors';
import type { GameAction, GameSetup, GameState } from './game/types';
import { useOfflineStatus } from './pwa/useOfflineStatus';
import { useGameStorage } from './storage/useGameStorage';
import { ActionControls, ActionFeedback } from './ui/ActionControls';
import { ConfirmDialog } from './ui/ConfirmDialog';
import type { ConfirmationAction } from './ui/ConfirmDialog';
import { GameDetails } from './ui/GameDetails';
import type { DetailSelection } from './ui/GameDetails';
import type { BeefDraft, TableInteraction } from './ui/phoneInteraction';
import { ScoreTable } from './ui/ScoreTable';
import { SetupForm } from './ui/SetupForm';
import { feedbackCells } from './ui/tableFeedback';
import type { TableFeedback } from './ui/tableFeedback';

const emptyDraft: BeefDraft = { beefMode: false, selectedIds: [] };

function playerLabel(state: GameState, id: string): string {
  const index = state.setup.players.findIndex((player) => player.id === id);
  return `${state.setup.players[index]!.name} · Platz ${index + 1}`;
}

function actionFeedback(state: GameState, action: GameAction): string {
  const round = state.rounds[state.roundIndex]!;
  const context = `Runde ${round.spec.index + 1}`;
  if (action.type === 'bid') {
    return `${context} · Ansage erfasst: ${playerLabel(state, action.playerId)}: ${action.value} ${action.value === 1 ? 'Stich' : 'Stiche'}.`;
  }
  const result = action.playerIds.length === 1 ? 'Gewinner erfasst' : 'Beef erfasst';
  const players = action.playerIds.map((id) => playerLabel(state, id)).join(', ');
  return action.type === 'draw'
    ? `${context} · Entscheidungsziehen · ${result}: ${players}.${action.playerIds.length === 1 ? ' Beef aufgelöst.' : ''}`
    : `${context} · Stich ${round.turnsPlayed + 1} · ${result}: ${players}.`;
}

export default function App() {
  const storage = useGameStorage();
  const { game } = storage;
  const offline = useOfflineStatus();
  const [previousSetup, setPreviousSetup] = useState<GameSetup | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [lastActionFeedback, setLastActionFeedback] = useState<string | null>(null);
  const [draft, setDraft] = useState<BeefDraft>(emptyDraft);
  const [view, setView] = useState<'play' | 'history'>('play');
  const [selection, setSelection] = useState<DetailSelection | null>(null);
  const [confirmation, setConfirmation] = useState<ConfirmationAction | null>(null);
  const [transition, setTransition] = useState<{
    before: GameState;
    action: GameAction;
    undo: boolean;
  } | null>(null);
  const menuRef = useRef<HTMLDetailsElement>(null);
  const state = useMemo(() => game ? replayGame(game) : null, [game]);
  const recordedCells = useMemo(() => {
    if (!state || !transition) return [];
    return transition.undo
      ? feedbackCells(state, transition.before, transition.action)
      : feedbackCells(transition.before, state, transition.action);
  }, [state, transition]);
  const selectedIds = draft.beefMode ? draft.selectedIds : [];
  const tableFeedback: TableFeedback = {
    revision,
    selected: state && view === 'play' ? selectedIds.map((playerId) => ({
      roundId: state.rounds[state.roundIndex]!.spec.id, playerId,
    })) : [],
    recorded: recordedCells,
  };
  const canEnterOutcome = view === 'play' && state !== null
    && storage.canEdit && (state.phase === 'playing' || state.phase === 'final-draw');

  useEffect(() => {
    if (!storage.hasUnsavedChanges) return;
    const warnOnReload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warnOnReload);
    return () => window.removeEventListener('beforeunload', warnOnReload);
  }, [storage.hasUnsavedChanges]);

  useEffect(() => {
    if ((confirmation === 'new-game' && (!storage.canEdit || game === null))
      || (confirmation === 'reset-storage' && !storage.canResetStorage)) {
      setConfirmation(null);
    }
  }, [confirmation, storage.canEdit, storage.canResetStorage, game]);

  function closeMenu() {
    if (menuRef.current) menuRef.current.open = false;
  }

  function changeView(next: 'play' | 'history') {
    setView(next);
    setDraft(emptyDraft);
    closeMenu();
  }

  function openDetails(roundId: string, playerId?: string) {
    setSelection({ kind: 'round', roundId, ...(playerId ? { playerId } : {}) });
    closeMenu();
  }

  function recordAction(action: GameAction) {
    if (!game || !state || !storage.canEdit) return;
    try {
      if (!storage.replaceGame(applyAction(game, action))) return;
      setTransition({ before: state, action, undo: false });
      setDraft(emptyDraft);
      setLastActionFeedback(actionFeedback(state, action));
      setRevision((value) => value + 1);
      setError(null);
    } catch (error) {
      if (!(error instanceof GameRuleError)) throw error;
      setError('Diese Eingabe ist gerade nicht erlaubt. Bitte die Auswahl prüfen.');
    }
  }

  function undo() {
    if (!game || !state || !storage.canEdit || game.actions.length === 0) return;
    if (!storage.replaceGame(undoGame(game))) return;
    setTransition({ before: state, action: game.actions.at(-1)!, undo: true });
    setDraft(emptyDraft);
    setSelection(null);
    setRevision((value) => value + 1);
    setError(null);
    setLastActionFeedback('Letzte Eingabe zurückgenommen.');
  }

  function requestConfirmation(action: ConfirmationAction, trigger: HTMLElement) {
    if (action === 'new-game' ? !storage.canEdit || game === null : !storage.canResetStorage) return;
    const opener = menuRef.current?.contains(trigger) ? menuRef.current.querySelector('summary') : trigger;
    closeMenu();
    opener?.focus({ preventScroll: true });
    setConfirmation(action);
  }

  function newGame() {
    if (confirmation !== 'new-game' || !storage.canEdit || !game) return;
    if (!storage.replaceGame(null)) return;
    setPreviousSetup(game.setup);
    setError(null);
    setLastActionFeedback(null);
    setDraft(emptyDraft);
    setTransition(null);
    setSelection(null);
    setView('play');
  }

  function playerTap(id: string) {
    if (!canEnterOutcome || !state || !state.eligibleIds.includes(id)) return;
    if (draft.beefMode) {
      setDraft({ beefMode: true, selectedIds: draft.selectedIds.includes(id)
        ? draft.selectedIds.filter((playerId) => playerId !== id) : [...draft.selectedIds, id] });
    } else {
      recordAction({ type: state.phase === 'final-draw' ? 'draw' : 'turn', playerIds: [id] });
    }
  }

  function playerHold(id: string) {
    if (!canEnterOutcome || !state || !state.eligibleIds.includes(id)) return;
    setDraft({ beefMode: true, selectedIds: draft.beefMode
      ? draft.selectedIds.includes(id) ? draft.selectedIds : [...draft.selectedIds, id] : [id] });
  }

  function downloadSave() {
    if (storage.exportData === null) return;
    const url = URL.createObjectURL(new Blob([storage.exportData], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = game ? 'ftn-spielstand.json' : 'ftn-gesicherte-daten.txt';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const saveLabel = storage.status === 'saved' ? (game ? 'Lokal gespeichert' : 'Automatisches Speichern auf diesem Gerät')
    : storage.status === 'loading' ? 'Spielstand wird geladen'
      : storage.status === 'blocked' ? 'Nur ansehen'
        : storage.status === 'invalid' ? 'Spielstand nicht geladen' : 'Nicht gespeichert';
  const offlineLabel = offline.status === 'ready' ? 'offline bereit'
    : offline.status === 'preparing' ? 'Offline wird vorbereitet'
      : import.meta.env.DEV ? 'Offline im Produktionsbuild' : 'offline nicht verfügbar';
  const storageSummary = `${saveLabel} · ${offlineLabel}${offline.updateWaiting ? ' · Update bereit' : ''}`;
  const storageNotice = storage.status !== 'saved' && storage.status !== 'loading' ? (
    <section className="storage-alert" aria-labelledby="storage-alert-heading">
      <h2 id="storage-alert-heading">{storage.status === 'invalid' ? 'Spielstand nicht lesbar'
        : storage.status === 'blocked' ? 'Nur ansehen' : 'Nicht gespeichert'}</h2>
      <p role="alert">{storage.message}</p>
      <div className="storage-actions">
        {storage.status === 'unsaved' && storage.canRetrySave && <button type="button" onClick={storage.retrySave}>Speichern erneut versuchen</button>}
        {storage.status === 'blocked' && <button type="button" onClick={() => window.location.reload()}>Neu laden</button>}
        {storage.exportData !== null && <button type="button" onClick={downloadSave}>Daten herunterladen</button>}
        {storage.status === 'invalid' && storage.canResetStorage && <button type="button"
          onClick={(event) => requestConfirmation('reset-storage', event.currentTarget)}>Gespeicherte Daten löschen</button>}
      </div>
    </section>
  ) : null;
  const confirmationDialog = confirmation ? (
    <ConfirmDialog action={confirmation} onCancel={() => setConfirmation(null)} onConfirm={() => {
      if (confirmation === 'new-game') newGame();
      else storage.resetStorage();
      setConfirmation(null);
    }} />
  ) : null;

  if (!state || !game) {
    return (
      <main className="app-setup">
        <header className="setup-header"><h1>FTN <span>Punkte zählen.</span></h1></header>
        <p className="setup-storage-note" role="status" aria-label="Speicherstatus">{storageSummary}</p>
        {storageNotice}
        {offline.message && !import.meta.env.DEV && offline.status !== 'ready' && offline.status !== 'preparing'
          && <p className="offline-note">{offline.message}</p>}
        {storage.canEdit && <SetupForm {...(previousSetup ? { initialSetup: previousSetup } : {})} onStart={(setup) => {
          if (!storage.replaceGame(createGame(setup))) return;
          setRevision((value) => value + 1);
          setError(null);
          setLastActionFeedback(null);
          setDraft(emptyDraft);
          setTransition(null);
          setSelection(null);
          setView('play');
        }} />}
        {confirmationDialog}
      </main>
    );
  }

  const round = state.rounds[state.roundIndex]!;
  const nextRound = state.rounds[state.roundIndex + 1]?.spec;
  const nextRoundText = nextRound
    ? `Danach: ${nextRound.cards} ${nextRound.cards === 1 ? 'Karte' : 'Karten'} · ${nextRound.kind === 'one-card' ? 'Ein-Karten-Runde' : 'normale Runde'}`
    : state.phase === 'complete' || state.phase === 'final-draw'
      ? 'Keine weitere Runde' : 'Letzte Runde · danach Spielende';
  const highest = Math.max(...Object.values(state.totals));
  const winners = state.setup.players.filter((player) => state.totals[player.id] === highest);
  const phaseText = state.phase === 'complete' ? 'Alle Punkte stehen fest.'
    : state.phase === 'announcing' ? `${playerLabel(state, state.nextBidderId!)} sagt an`
      : state.phase === 'final-draw' ? 'Entscheidungsziehen · kein zusätzlicher Stich'
        : `Stich ${round.turnsPlayed + 1} von ${round.spec.cards} · Gewinner antippen`;
  const interaction: TableInteraction = {
    beefMode: draft.beefMode, readOnly: !storage.canEdit,
    onPlayerTap: playerTap, onPlayerHold: playerHold, onDetails: openDetails,
  };
  const pendingCount = Object.values(state.beef?.pending ?? {}).reduce((sum, count) => sum + count, 0);

  return (
    <main className="app-game" data-phase={state.phase}>
      <header className="play-header">
        <div className="play-context">
          <h1>{view === 'history' ? 'Gesamte Tabelle' : state.phase === 'complete' ? 'FTN · Endstand' : `Runde ${state.roundIndex + 1}`}
            <span> · {round.spec.cards} {round.spec.cards === 1 ? 'Karte' : 'Karten'}</span>
          </h1>
          <p className="phase-status" role="status" aria-live="polite" title={phaseText}>{phaseText}</p>
          <p className={`next-round${nextRound?.kind === 'one-card' ? ' next-round-one-card' : ''}`}
            role="status" aria-label="Nächste Runde" aria-live="polite" aria-atomic="true">
            {nextRoundText}
          </p>
          <span className="storage-inline" role="status" aria-label="Speicherstatus">{storageSummary}</span>
        </div>
        <details className="game-menu" ref={menuRef}>
          <summary>Menü</summary>
          <nav aria-label="Partieoptionen">
            <button type="button" onClick={() => changeView(view === 'play' ? 'history' : 'play')}>
              {view === 'play' ? 'Gesamte Tabelle / Spielplan' : 'Zur Partie'}
            </button>
            <button type="button" onClick={() => openDetails(round.spec.id)}>Rundendetails</button>
            <button type="button" onClick={() => { setSelection({ kind: 'help' }); closeMenu(); }}>Hilfe & Regeln</button>
            {storage.exportData !== null && <button type="button" onClick={downloadSave}>Spielstand herunterladen</button>}
            <button type="button" disabled={!storage.canEdit}
              onClick={(event) => requestConfirmation('new-game', event.currentTarget)}>Neue Partie</button>
            {offline.updateWaiting && <p className="menu-note">Update bereit. Erst speichern, dann alle FTN-Tabs schließen und neu öffnen. Kein automatisches Neuladen.</p>}
            {offline.message && offline.status !== 'ready' && offline.status !== 'preparing'
              && <p className="menu-note">{offline.message}</p>}
          </nav>
        </details>
        {state.beef && (
          <button type="button" className="beef-banner" onClick={() => openDetails(round.spec.id)}
            title={state.beef.eligibleIds.map((id) => playerLabel(state, id)).join(', ')}>
            Beef · {pendingCount} {pendingCount === 1 ? 'Stich offen' : 'Stiche offen'} · {state.beef.eligibleIds.map((id) => state.setup.players.find((player) => player.id === id)!.name).join(', ')}
          </button>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        {storageNotice}
      </header>
      <div className="game-main">
        {state.phase === 'complete' && (
          <section className="completion" aria-labelledby="completion-heading">
            <h2 id="completion-heading">{winners.length === 1 ? 'Gewonnen!' : 'Gemeinsamer Sieg!'}</h2>
            <ul>{winners.map((player) => <li key={player.id}><strong>{player.name}</strong> · Platz {state.setup.players.indexOf(player) + 1} · {highest} Punkte</li>)}</ul>
            <ActionFeedback message={lastActionFeedback} />
          </section>
        )}
        <ScoreTable state={state} feedback={tableFeedback} view={view} interaction={interaction} />
      </div>
      {view === 'play' && state.phase !== 'complete' && storage.canEdit ? (
        <ActionControls state={state} draft={draft} feedback={lastActionFeedback}
          canUndo={game.actions.length > 0} onUndo={undo}
          onBid={(value) => {
            if (state.phase === 'announcing' && state.nextBidderId && getLegalBids(state).includes(value)) {
              recordAction({ type: 'bid', playerId: state.nextBidderId, value });
            }
          }}
          onBeefStart={() => { if (canEnterOutcome) setDraft({ beefMode: true, selectedIds: [] }); }}
          onBeefCancel={() => setDraft(emptyDraft)}
          onBeefConfirm={() => {
            if (canEnterOutcome && draft.beefMode && draft.selectedIds.length >= 2) {
              recordAction({ type: state.phase === 'final-draw' ? 'draw' : 'turn', playerIds: draft.selectedIds });
            }
          }} />
      ) : (
        <footer className="return-dock">
          {view === 'history' || storage.canEdit
            ? <button type="button" onClick={view === 'history' ? () => changeView('play')
              : (event) => requestConfirmation('new-game', event.currentTarget)}>{view === 'history' ? 'Zur Partie' : 'Neue Partie einrichten'}</button>
            : <span className="read-only-label">Nur ansehen · Details bleiben verfügbar</span>}
          {storage.canEdit && <button type="button" disabled={game.actions.length === 0} onClick={undo}>Letzte Eingabe zurücknehmen</button>}
        </footer>
      )}
      <GameDetails state={state} selection={selection} onClose={() => setSelection(null)} />
      {confirmationDialog}
    </main>
  );
}
