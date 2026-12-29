import { useEffect, useRef } from 'react';
import { projectTable } from '../game/engine';
import type { GameState } from '../game/types';
import './GameDetails.css';

export type DetailSelection =
  | { readonly kind: 'help' }
  | { readonly kind: 'round'; readonly roundId: string; readonly playerId?: string };

export function GameDetails({ state, selection, onClose }: {
  state: GameState;
  selection: DetailSelection | null;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (selection && !dialog.open) dialog.showModal();
    else if (!selection && dialog.open) dialog.close();
  }, [selection]);

  const round = selection?.kind === 'round'
    ? state.rounds.find((entry) => entry.spec.id === selection.roundId)
    : state.rounds[state.roundIndex];
  const focusedPlayer = selection?.kind === 'round' && selection.playerId
    ? state.setup.players.find((player) => player.id === selection.playerId) : null;
  const future = round ? round.spec.index > state.roundIndex : false;
  const detailRow = selection?.kind === 'round' && round ? projectTable(state)[round.spec.index] : null;
  const title = selection?.kind === 'help' ? 'Hilfe & Regeln'
    : round ? `Runde ${round.spec.index + 1}${focusedPlayer ? ` · ${focusedPlayer.name}` : ''}` : 'Rundendetails';

  return (
    <dialog className="game-details" ref={dialogRef} aria-labelledby="game-details-heading"
      onCancel={(event) => { event.preventDefault(); onClose(); }} onClose={onClose}>
      <header className="game-details-header">
        <h2 id="game-details-heading">{title}</h2>
        <button type="button" onClick={onClose} autoFocus>Schließen</button>
      </header>
      {selection?.kind === 'help' ? (
        <div className="game-details-body">
          <section>
            <h3>Bedienung</h3>
            <p>Die aktuelle Runde bleibt unten in der Tabelle sichtbar. Die Zeilen darüber lassen sich scrollen. Bei mehr Spielern lässt sich die Tabelle auch seitlich verschieben.</p>
            <p>Die große Zahl ist der bisher abgerechnete Gesamtstand. Darunter stehen <strong>Ansage / erreichte Stiche</strong>. „Offen“ kennzeichnet einen noch nicht feststehenden persönlichen Wert.</p>
            <p>Beim Ansagen erfasst ein Antippen der Zahl die Ansage sofort. „Letzte Eingabe zurücknehmen“ korrigiert sie. Die letzte Ansage darf die Summe nicht genau auf die Kartenanzahl bringen. Die Vorschau im Kopf zeigt Kartenanzahl und Art der nächsten Runde.</p>
            <p>Beim Spielen die aktuelle Zelle des Gewinners antippen. Für Beef eine berechtigte Zelle halten, bis die Auswahl erscheint, dann loslassen und die anderen Beteiligten antippen. Erneutes Antippen wählt ab. Mindestens zwei auswählen und bestätigen.</p>
            <p>„Beef auswählen“ funktioniert ohne Halten. „Abbrechen“ verwirft nur die Auswahl. „Letzte Eingabe zurücknehmen“ korrigiert die letzte erfasste Aktion, auch über Rundengrenzen hinweg.</p>
            <p>Alte Zellen und Spielernamen öffnen Details, ohne einen Stich zu erfassen. Die gesamte Tabelle mit zukünftigen Runden ist im Menü unter „Gesamte Tabelle / Spielplan“ erreichbar.</p>
          </section>
          <section>
            <h3>Punkte</h3>
            <p>Genau 0 angesagt und erreicht: 7 Punkte. Sonst bei genauer Ansage: erreichte Stiche zum Quadrat plus 10. Bei Abweichung: −5 Punkte je Stich daneben.</p>
            <h3>Beef und offene Ergebnisse</h3>
            <p>Nur die verbliebenen Teilnehmer können offene Stiche gewinnen. Jeder Stich zählt in seiner ursprünglichen Runde. Wer aus dem Beef ausscheidet, erhält bereits feststehende Punkte früherer Runden sofort.</p>
            <p>In einer Ein-Karten-Runde mit getragenem Beef erhalten ausgeschlossene Spieler automatisch die Ansage 0. Ist eine ausgeschlossene Person zuletzt und 0 verboten, muss sie 1 ansagen. In Runden mit mehreren Karten sagen weiterhin alle normal an.</p>
            <p>Am Spielende wird offener Beef durch Ziehen entschieden. Dabei entsteht kein zusätzlicher Stich.</p>
          </section>
          <section>
            <h3>Diese Partie</h3>
            <p>{state.setup.players.length} Personen · maximal {state.setup.maxCards} Karten · {state.setup.oneCardRounds === 'single' ? 'eine Ein-Karten-Runde' : 'eine Ein-Karten-Runde pro Person'}.</p>
            <ol>{state.setup.players.map((player) => <li key={player.id}>{player.name}</li>)}</ol>
            <p>Bei verfügbarem Browserspeicher und Tab-Schutz wird die Partie automatisch auf diesem Gerät gespeichert. Der Speicherstatus im Kopf zeigt, ob das gelungen ist; bei Fehlern bleiben Änderungen nur in diesem Tab. Nur ein Tab darf die Partie bearbeiten. Browserdaten zu löschen kann auch den Spielstand entfernen; es gibt keine Synchronisierung oder automatische Sicherung.</p>
            <p>Offline-Start ist nach erfolgreichem Laden der Produktionsversion über HTTPS verfügbar. Eine lokale Entwicklungsseite ist kein Offline-Nachweis. Neue Versionen laden eine laufende Partie nicht automatisch neu; für ein bereitstehendes Update erst speichern, dann alle FTN-Tabs schließen und neu öffnen.</p>
          </section>
        </div>
      ) : round && (
        <div className="game-details-body">
          <p>{round.spec.cards} {round.spec.cards === 1 ? 'Karte' : 'Karten'} pro Person · Beginn: {state.setup.players.find((player) => player.id === round.spec.starterId)!.name}</p>
          <p>{future ? 'Diese Runde hat noch nicht begonnen.' : `${round.turnsPlayed} von ${round.spec.cards} Stichen gespielt.`}</p>
          {state.beef?.pending[round.spec.id] && (
            <p className="detail-notice">Beef: {state.beef.pending[round.spec.id]} Stiche dieser Runde sind noch offen. Bereits ausgeschlossene Spieler können trotzdem abgerechnet sein.</p>
          )}
          <ol className="round-player-details" aria-label="Ansagen in Spielreihenfolge">
            {round.spec.order.filter((id) => !focusedPlayer || id === focusedPlayer.id).map((id) => {
              const playerIndex = state.setup.players.findIndex((player) => player.id === id);
              const player = state.setup.players[playerIndex]!;
              const result = detailRow?.cells.find((cell) => cell.playerId === id);
              const automatic = round.spec.index === state.roundIndex && round.spec.cards === 1
                && state.beef !== null && !state.beef.eligibleIds.includes(id) && round.bids[id] !== null;
              return (
                <li key={id}>
                  <h3>{player.name} · Platz {playerIndex + 1}</h3>
                  <dl>
                    <div><dt>Angesagt</dt><dd>{round.bids[id] ?? 'Offen'}</dd></div>
                    <div><dt>Erreicht</dt><dd>{future ? 'Noch nicht gespielt' : round.wins[id]}</dd></div>
                    <div><dt>Rundenpunkte</dt><dd>{round.scores[id] ?? 'Offen'}</dd></div>
                    <div><dt>Gesamt nach dieser Runde</dt><dd>{result?.cumulative ?? 'Noch offen'}{result?.provisional ? ' · vorläufig' : ''}</dd></div>
                  </dl>
                  {automatic && <p className="detail-notice">{round.bids[id] === 1
                    ? 'Automatisch 1: nicht am Beef beteiligt; als letzte Ansage ist 0 verboten.'
                    : 'Automatisch 0: nicht am Beef beteiligt.'}</p>}
                </li>
              );
            })}
          </ol>
          {state.beef && (
            <section>
              <h3>Verbliebene Beef-Teilnehmer</h3>
              <ul>{state.beef.eligibleIds.map((id) => {
                const index = state.setup.players.findIndex((player) => player.id === id);
                return <li key={id}>{state.setup.players[index]!.name} · Platz {index + 1}</li>;
              })}</ul>
              <h3>Offene Stiche nach Ursprungsrunde</h3>
              <ul>{Object.entries(state.beef.pending).map(([id, count]) => {
                const origin = state.rounds.find((entry) => entry.spec.id === id)!;
                return <li key={id}>Runde {origin.spec.index + 1}: {count} {count === 1 ? 'Stich' : 'Stiche'}</li>;
              })}</ul>
            </section>
          )}
        </div>
      )}
    </dialog>
  );
}
