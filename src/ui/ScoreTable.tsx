import { useEffect, useId, useRef } from 'react';
import { projectTable } from '../game/engine';
import type { GameState } from '../game/types';
import type { TableFeedback } from './tableFeedback';
import './ScoreTable.css';

export function ScoreTable({ state, feedback }: { state: GameState; feedback: TableFeedback }) {
  const descriptionId = useId();
  const scrollRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLTableSectionElement>(null);
  const activeRowRef = useRef<HTMLTableRowElement>(null);
  const rows = projectTable(state);

  useEffect(() => {
    const container = scrollRef.current;
    const row = activeRowRef.current;
    if (!container || !row) return;

    const headerHeight = headerRef.current?.getBoundingClientRect().height ?? 0;
    const rowBounds = row.getBoundingClientRect();
    const containerBounds = container.getBoundingClientRect();
    const rowTop = rowBounds.top - containerBounds.top - container.clientTop + container.scrollTop;
    const rowBottom = rowTop + rowBounds.height;
    const visibleTop = container.scrollTop + headerHeight + 8;
    const visibleBottom = container.scrollTop + container.clientHeight - 8;

    if (rowTop < visibleTop || rowBounds.height > visibleBottom - visibleTop) {
      container.scrollTop = Math.max(0, rowTop - headerHeight - 8);
    } else if (rowBottom > visibleBottom) {
      container.scrollTop = rowBottom - container.clientHeight + 8;
    }
  }, [state.roundIndex, state.phase]);

  return (
    <div className="score-table">
      <p className="score-table-help" id={descriptionId}>
        Die Spielerspalten bleiben in Sitzreihenfolge. Die Tabelle lässt sich waagrecht und
        senkrecht scrollen, mit Tastaturfokus auch per Pfeiltasten. Feststehende Spielerwerte
        werden sofort abgerechnet; nur betroffene Beef-Teilnehmer bleiben offen.
      </p>
      <div
        className="score-table-scroll"
        ref={scrollRef}
        role="region"
        aria-label="Punktetabelle, scrollbar"
        aria-describedby={descriptionId}
        tabIndex={0}
      >
        <table
          className="score-table-grid"
          style={{ width: `${11.5 + state.setup.players.length * 11}rem` }}
        >
          <caption className="score-table-caption">
            Punktestand nach jeder Runde. Gesamt = kumulierte Punkte.
            Leere Spielerzellen gehören zu noch nicht begonnenen Runden.
          </caption>
          <colgroup>
            <col className="score-table-round-column" />
            {state.setup.players.map((player) => <col key={player.id} />)}
          </colgroup>
          <thead ref={headerRef}>
            <tr>
              <th className="score-table-corner" scope="col">Runde / Karten</th>
              {state.setup.players.map((player, index) => (
                <th className="score-table-player" key={player.id} scope="col">
                  <span className="score-table-seat">Platz {index + 1}</span>
                  {player.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              const active = state.phase !== 'complete' && index === state.roundIndex;
              const starterIndex = state.setup.players.findIndex((player) => player.id === row.spec.starterId);
              const starter = state.setup.players[starterIndex]!;
              const unresolved = (state.beef?.pending[row.spec.id] ?? 0) > 0;
              const status = row.status === 'future'
                ? 'Noch nicht begonnen'
                : row.status === 'pending'
                  ? 'Offen · Beef'
                  : row.status === 'final'
                    ? 'Abgerechnet'
                    : unresolved
                      ? 'Offen · Beef'
                      : 'Offen';

              return (
                <tr
                  className={`score-table-row${active ? ' score-table-row-active' : ''}`}
                  key={row.spec.id}
                  ref={active ? activeRowRef : null}
                >
                  <th className="score-table-round" scope="row">
                    <span className="score-table-round-title">Runde {row.spec.index + 1}</span>
                    <span>{row.spec.cards} {row.spec.cards === 1 ? 'Karte' : 'Karten'} pro Person</span>
                    <span className="score-table-starter">Start: Platz {starterIndex + 1} · {starter.name}</span>
                    {active && <span className="score-table-active-label">Aktuelle Runde</span>}
                    <span className="score-table-status">{status}</span>
                  </th>
                  {row.cells.map((cell) => {
                    const visible = row.status !== 'future';
                    const selected = visible && feedback.selected.some((target) =>
                      target.roundId === row.spec.id && target.playerId === cell.playerId);
                    const recorded = visible && feedback.recorded.some((target) =>
                      target.roundId === row.spec.id && target.playerId === cell.playerId);

                    return (
                      <td
                        className={`score-table-cell${selected ? ' score-table-cell-selected' : ''}`}
                        data-selected={selected || undefined}
                        key={cell.playerId}
                      >
                        {visible && (
                          <>
                            {selected && <span className="score-table-feedback-label">Ausgewählt</span>}
                            {recorded && (
                              <span
                                className="score-table-flash"
                                key={feedback.revision}
                                aria-hidden="true"
                              />
                            )}
                            {recorded && <span className="score-table-feedback-label">Gerade aktualisiert</span>}
                            <span className="score-table-total-label">Gesamt</span>
                            <strong className="score-table-total">{cell.cumulative}</strong>
                            {cell.provisional && <span className="score-table-provisional">vorläufig</span>}
                            <dl className="score-table-details">
                              <div><dt>Angesagt</dt><dd>{cell.bid ?? 'Offen'}</dd></div>
                              <div>
                                <dt>Erreicht</dt>
                                <dd>
                                  {cell.won}
                                  {unresolved && cell.points === null && state.beef?.eligibleIds.includes(cell.playerId)
                                    ? ' vorläufig' : row.status === 'active' ? ' bisher' : ''}
                                </dd>
                              </div>
                              <div>
                                <dt>Rundenpunkte</dt>
                                <dd>{cell.points ?? (unresolved ? 'Offen · Beef' : 'Offen')}</dd>
                              </div>
                            </dl>
                          </>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <th className="score-table-round" scope="row">
                {state.phase === 'complete' ? 'Endstand' : 'Gesamtstand'}
                <span className="score-table-status">{state.phase === 'complete' ? 'Alle Runden abgerechnet' : 'Abgerechnete Spielerwerte'}</span>
              </th>
              {state.setup.players.map((player) => {
                const pending = state.rounds.some((round) =>
                  round.turnsPlayed === round.spec.cards && round.scores[player.id] === null);
                return (
                  <td className="score-table-cell" key={player.id}>
                    <span className="score-table-total-label">Gesamtpunkte</span>
                    <strong className="score-table-total">{state.totals[player.id]}</strong>
                    {pending && <span className="score-table-provisional">vorläufig · Beef</span>}
                  </td>
                );
              })}
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
