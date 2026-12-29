import { Fragment, useId, useLayoutEffect, useRef } from 'react';
import { projectTable } from '../game/engine';
import type { GameState } from '../game/types';
import type { TableInteraction } from './phoneInteraction';
import { OutcomeCellButton } from './OutcomeCellButton';
import type { TableFeedback } from './tableFeedback';
import './ScoreTable.css';

interface Props {
  state: GameState;
  feedback: TableFeedback;
  view: 'play' | 'history';
  interaction: TableInteraction;
}

export function ScoreTable({ state, feedback, view, interaction }: Props) {
  const descriptionId = useId();
  const scrollRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLTableSectionElement>(null);
  const spacerRef = useRef<HTMLTableCellElement>(null);
  const rows = projectTable(state).filter((row) => view === 'history' || row.spec.index <= state.roundIndex);
  const currentRound = state.rounds[state.roundIndex]!;
  const outcomePhase = state.phase === 'playing' || state.phase === 'final-draw';

  useLayoutEffect(() => {
    const container = scrollRef.current;
    const header = headerRef.current;
    const spacer = spacerRef.current;
    if (!container || !header || !spacer) return;
    const sizeSpacer = () => {
      const rowHeight = Array.from(container.querySelectorAll<HTMLTableRowElement>('.score-table-row'))
        .reduce((height, row) => height + row.offsetHeight, 0);
      spacer.style.height = `${Math.max(0, container.clientHeight - header.offsetHeight - rowHeight)}px`;
    };
    sizeSpacer();
    const observer = new ResizeObserver(sizeSpacer);
    observer.observe(container);
    observer.observe(header);
    return () => observer.disconnect();
  }, [view, rows.length]);

  return (
    <div className={`score-table score-table-${view}`}>
      <p className="score-table-help" id={descriptionId}>
        Punkte · Ansage / Stiche · ? offen · ↦ Beginn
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
          style={{ minWidth: `${52 + state.setup.players.length * 52}px` }}
        >
          <caption className="score-table-caption">
            Punktestand in fester Sitzreihenfolge. Jede Zelle zeigt die kumulierten Punkte
            und darunter Ansage / gewonnene Stiche. Ein Fragezeichen am Punktestand bedeutet
            vorläufig; nur betroffene Spielerwerte bleiben offen. Details über Namen, Runde
            oder frühere Zellen öffnen.
          </caption>
          <colgroup>
            <col className="score-table-round-column" />
            {state.setup.players.map((player) => <col key={player.id} />)}
          </colgroup>
          <thead ref={headerRef}>
            <tr>
              <th className="score-table-corner" scope="col">
                <span>Runde</span>
                <span className="score-table-seat">Karten</span>
              </th>
              {state.setup.players.map((player, index) => (
                <th className="score-table-player" key={player.id} scope="col">
                  <button
                    type="button"
                    className="score-table-header-button"
                    aria-label={`${player.name} · Platz ${index + 1}${view === 'play' && player.id === currentRound.spec.starterId ? ' · beginnt die Runde' : ''} · Spielerdetails`}
                    title={`${player.name} · Platz ${index + 1}`}
                    onClick={() => interaction.onDetails(currentRound.spec.id, player.id)}
                  >
                    <span className="score-table-player-name">{player.name}</span>
                    <span className="score-table-seat">{view === 'play' && player.id === currentRound.spec.starterId ? '↦ ' : ''}Platz {index + 1}</span>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const current = row.spec.index === state.roundIndex;
              const active = current && state.phase !== 'complete';
              const outcomes = active && outcomePhase && view === 'play';
              const unresolved = (state.beef?.pending[row.spec.id] ?? 0) > 0;
              return (
                <Fragment key={row.spec.id}>
                  {view === 'play' && current && (
                    <tr className="score-table-spacer" aria-hidden="true">
                      <td ref={spacerRef} colSpan={state.setup.players.length + 1} />
                    </tr>
                  )}
                  <tr
                    className={`score-table-row${active ? ' score-table-row-active' : ''}${current && view === 'play' ? ' score-table-row-pinned' : ''}${outcomes ? ' player-choices' : ''}`}
                    data-round-index={row.spec.index}
                    aria-current={active ? 'step' : undefined}
                  >
                    <th className="score-table-round" scope="row">
                      <button
                        type="button"
                        className="score-table-round-button"
                        aria-label={`Runde ${row.spec.index + 1} · ${row.spec.cards} Karten · Details`}
                        onClick={() => interaction.onDetails(row.spec.id)}
                      >
                        <strong>R{row.spec.index + 1}</strong>
                        <span>{row.spec.cards} K.</span>
                        <small>{active ? 'Jetzt' : unresolved ? 'Beef' : row.status === 'future' ? 'später' : ''}</small>
                      </button>
                    </th>
                    {row.cells.map((cell, index) => {
                      const player = state.setup.players[index]!;
                      const visible = row.status !== 'future';
                      const selected = visible && feedback.selected.some((target) =>
                        target.roundId === row.spec.id && target.playerId === cell.playerId);
                      const recorded = visible && feedback.recorded.some((target) =>
                        target.roundId === row.spec.id && target.playerId === cell.playerId);
                      const eligible = state.eligibleIds.includes(cell.playerId);
                      const bidder = view === 'play' && active && state.phase === 'announcing' && state.nextBidderId === cell.playerId;
                      const draft = view === 'play' && active && state.phase === 'announcing'
                        && state.nextBidderId === cell.playerId && interaction.draftBid !== null;
                      const bid = draft ? interaction.draftBid : cell.bid;
                      const name = `${player.name} · Platz ${index + 1}`;
                      const cellLabel = visible
                        ? `Gesamt ${cell.cumulative}${cell.provisional ? ' vorläufig' : ''} · Ansage ${bid ?? 'offen'}${draft ? ' Entwurf' : ''} · Stiche ${cell.won ?? 'offen'}`
                        : 'noch nicht begonnen';
                      const outcomeLabel = interaction.beefMode
                        ? `Beef ${selected ? 'abwählen' : 'auswählen'}`
                        : state.phase === 'final-draw' ? 'Entscheidungsziehen gewinnen' : 'Stich gewinnen';
                      const content = visible ? (
                        <>
                          <strong
                            className="score-table-total"
                            aria-label={`Gesamt ${cell.cumulative}${cell.provisional ? ', vorläufig' : ''}`}
                          >
                            {cell.cumulative}
                            {cell.provisional && <span className="score-table-provisional" aria-hidden="true">?</span>}
                          </strong>
                          <span className={`score-table-pair${draft ? ' score-table-pair-draft' : ''}`}>
                            <span aria-label={`Ansage ${bid ?? 'offen'}`}>{bid ?? '?'}</span>
                            <span aria-hidden="true"> / </span>
                            <span aria-label={`Stiche ${cell.won ?? 'offen'}`}>{cell.won ?? '?'}</span>
                          </span>
                          {draft && <small className="score-table-draft">Entwurf</small>}
                        </>
                      ) : null;

                      return (
                        <td
                          className={`score-table-cell${bidder ? ' score-table-cell-bidder' : ''}${selected ? ' score-table-cell-selected' : ''}`}
                          data-selected={selected || undefined}
                          key={cell.playerId}
                        >
                          {visible && (outcomes ? (
                            <OutcomeCellButton
                              className="score-table-cell-button score-table-outcome-button"
                              disabled={!eligible}
                              revision={feedback.revision}
                              aria-label={`${name} · ${outcomeLabel}${!eligible ? ' · nicht im Beef' : ''} · ${cellLabel}`}
                              aria-pressed={interaction.beefMode ? selected : undefined}
                              onTap={() => interaction.onPlayerTap(cell.playerId)}
                              onHold={() => interaction.onPlayerHold(cell.playerId)}
                            >{content}</OutcomeCellButton>
                          ) : (
                            <button
                              type="button"
                              className="score-table-cell-button"
                              aria-label={`Runde ${row.spec.index + 1} · ${name} · ${cellLabel} · Details`}
                              onClick={() => interaction.onDetails(row.spec.id, cell.playerId)}
                            >{content}</button>
                          ))}
                          {selected && <span className="score-table-feedback-label">Ausgewählt</span>}
                          {recorded && (
                            <span className="score-table-flash" key={feedback.revision} aria-hidden="true" />
                          )}
                          {recorded && <span className="score-table-feedback-label">Gerade aktualisiert</span>}
                        </td>
                      );
                    })}
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
