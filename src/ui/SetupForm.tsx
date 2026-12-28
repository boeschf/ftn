import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { generateSchedule } from '../game/schedule';
import { defaultMaxCards, validateSetup } from '../game/setup';
import type { GameSetup, Player, RoundSpec } from '../game/types';
import './SetupForm.css';

let nextPlayerId = 1;

function newPlayer(usedIds: ReadonlySet<string>): Player {
  let id: string;
  do {
    id = `setup-player-${nextPlayerId++}`;
  } while (usedIds.has(id));
  return { id, name: '' };
}

function initialPlayers(setup: GameSetup | undefined): Player[] {
  if (setup) return setup.players.map((player) => ({ ...player }));
  return Array.from({ length: 4 }, () => newPlayer(new Set<string>()));
}

export function SetupForm({
  onStart,
  initialSetup,
}: {
  onStart: (setup: GameSetup) => void;
  initialSetup?: GameSetup;
}) {
  const formId = useId();
  const [players, setPlayers] = useState(() => initialPlayers(initialSetup));
  const [maxCardsInput, setMaxCardsInput] = useState(() =>
    String(initialSetup?.maxCards ?? defaultMaxCards(4)),
  );
  const [oneCardRounds, setOneCardRounds] = useState<GameSetup['oneCardRounds']>(
    initialSetup?.oneCardRounds ?? 'per-player',
  );
  const [submitted, setSubmitted] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [notice, setNotice] = useState('');
  const nameInputs = useRef(new Map<string, HTMLInputElement>());
  const maxCardsControl = useRef<HTMLInputElement>(null);
  const focusAfterMove = useRef<string | null>(null);
  const cardLimit = Math.floor(36 / players.length);
  const maxCards = Number(maxCardsInput);
  const cardsValid = maxCardsInput.trim() !== '' && Number.isInteger(maxCards)
    && maxCards >= 2 && maxCards <= cardLimit;
  const cardsError = cardsValid ? '' : `Bitte gib eine ganze Zahl von 2 bis ${cardLimit} ein.`;
  const emptyNames = players.filter((player) => player.name.trim() === '');

  useLayoutEffect(() => {
    if (focusAfterMove.current !== null) {
      nameInputs.current.get(focusAfterMove.current)?.focus();
      focusAfterMove.current = null;
    }
  }, [players]);

  function changePlayerCount(count: number) {
    const updated = players.slice(0, count);
    const usedIds = new Set(players.map((player) => player.id));
    while (updated.length < count) {
      const player = newPlayer(usedIds);
      usedIds.add(player.id);
      updated.push(player);
    }
    setPlayers(updated);
    setSubmitError('');
    const limit = Math.floor(36 / count);
    if (Number.isFinite(maxCards) && maxCards > limit) {
      setMaxCardsInput(String(limit));
      setNotice(`Die maximale Kartenanzahl wurde auf ${limit} begrenzt: Das Blatt hat 36 Karten.`);
    } else {
      setNotice('');
    }
  }

  function movePlayer(index: number, direction: -1 | 1) {
    const destination = index + direction;
    const player = players[index];
    const neighbor = players[destination];
    if (!player || !neighbor) return;
    const updated = [...players];
    updated[index] = neighbor;
    updated[destination] = player;
    focusAfterMove.current = player.id;
    setPlayers(updated);
    setSubmitError('');
    setNotice(`${player.name.trim() || `Person an Position ${index + 1}`} steht jetzt an Position ${destination + 1}.`);
  }

  let preview: readonly RoundSpec[] = [];
  let previewError = '';
  const previewNames = new Map(players.map((player, index) => [
    player.id, player.name.trim() || `Spieler ${index + 1}`,
  ]));
  if (cardsValid) {
    try {
      preview = generateSchedule({
        players: players.map((player, index) => ({
          ...player,
          name: player.name.trim() || `Spieler ${index + 1}`,
        })),
        maxCards,
        oneCardRounds,
      });
    } catch {
      previewError = 'Der Rundenplan braucht 2 bis 18 Personen mit eindeutigen Spielerkennungen und eine gültige Kartenanzahl.';
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
    setSubmitError('');
    const firstEmpty = emptyNames[0];
    if (firstEmpty) {
      setSubmitError('Bitte trage für jede Person einen Namen ein. Nur Leerzeichen reichen nicht aus.');
      nameInputs.current.get(firstEmpty.id)?.focus();
      return;
    }
    if (!cardsValid) {
      setSubmitError(`Bei ${players.length} Personen sind 2 bis ${cardLimit} Karten pro Person möglich.`);
      maxCardsControl.current?.focus();
      return;
    }
    let setup: GameSetup;
    try {
      setup = validateSetup({ players, maxCards, oneCardRounds });
    } catch {
      setSubmitError('Bitte prüfe die Aufstellung: 2 bis 18 Personen mit Namen und eindeutigen Spielerkennungen, eine gültige Kartenanzahl und eine Ein-Karten-Variante sind erforderlich.');
      return;
    }
    onStart(setup);
  }

  return (
    <form className="setup-form" onSubmit={handleSubmit} noValidate aria-labelledby={`${formId}-heading`}>
      <h2 id={`${formId}-heading`}>Spiel vorbereiten</h2>
      <p className="setup-form__intro">Trage die Namen in Sitzreihenfolge ein. Die erste Person beginnt die erste Runde.</p>

      <div className="setup-form__settings">
        <div className="setup-form__field">
          <label htmlFor={`${formId}-count`}>Anzahl Personen</label>
          <select id={`${formId}-count`} value={players.length} onChange={(event) => changePlayerCount(Number(event.target.value))}>
            {Array.from({ length: 17 }, (_, index) => index + 2).map((count) => (
              <option key={count} value={count}>{count}</option>
            ))}
          </select>
        </div>
        <div className="setup-form__field">
          <label htmlFor={`${formId}-cards`}>Maximale Karten pro Person</label>
          <input
            ref={maxCardsControl}
            id={`${formId}-cards`}
            type="number"
            inputMode="numeric"
            min={2}
            max={cardLimit}
            step={1}
            required
            value={maxCardsInput}
            aria-invalid={!cardsValid}
            aria-describedby={`${formId}-cards-help${cardsError ? ` ${formId}-cards-error` : ''}`}
            onChange={(event) => {
              setMaxCardsInput(event.target.value);
              setSubmitError('');
              setNotice('');
            }}
          />
          <span className="setup-form__help" id={`${formId}-cards-help`}>2–{cardLimit} Karten möglich · insgesamt 36 Karten im Blatt</span>
          {cardsError && <span className="setup-form__error" id={`${formId}-cards-error`}>{cardsError}</span>}
        </div>
        <div className="setup-form__field setup-form__variant">
          <label htmlFor={`${formId}-variant`}>Ein-Karten-Runden</label>
          <select
            id={`${formId}-variant`}
            value={oneCardRounds}
            onChange={(event) => {
              setOneCardRounds(event.target.value === 'single' ? 'single' : 'per-player');
              setSubmitError('');
            }}
          >
            <option value="per-player">Eine pro Person ({players.length} Runden)</option>
            <option value="single">Genau eine Runde</option>
          </select>
        </div>
      </div>

      <fieldset className="setup-form__players">
        <legend>Namen und Sitzreihenfolge</legend>
        <p className="setup-form__help" id={`${formId}-names-help`}>Alle Namen sind erforderlich. Gleiche Namen sind erlaubt. Mit den Pfeilen änderst du die Reihenfolge.</p>
        <ol className="setup-form__player-list">
          {players.map((player, index) => {
            const inputId = `${formId}-name-${encodeURIComponent(player.id)}`;
            const nameError = submitted && player.name.trim() === '';
            const description = player.name.trim() || `Person an Position ${index + 1}`;
            return (
              <li className="setup-form__player" key={player.id}>
                <div className="setup-form__name">
                  <label htmlFor={inputId}>Name an Position {index + 1}</label>
                  <input
                    ref={(input) => {
                      if (input) nameInputs.current.set(player.id, input);
                      else nameInputs.current.delete(player.id);
                    }}
                    id={inputId}
                    type="text"
                    autoComplete="off"
                    required
                    value={player.name}
                    aria-invalid={nameError}
                    aria-describedby={`${formId}-names-help${nameError ? ` ${inputId}-error` : ''}`}
                    onChange={(event) => {
                      const name = event.target.value;
                      setPlayers((current) => current.map((entry) => entry.id === player.id ? { ...entry, name } : entry));
                      setSubmitError('');
                    }}
                  />
                  {nameError && <span className="setup-form__error" id={`${inputId}-error`}>Bitte einen Namen eingeben.</span>}
                </div>
                <div className="setup-form__move-controls">
                  <button type="button" disabled={index === 0} aria-label={`${description} eine Position nach oben verschieben`} onClick={() => movePlayer(index, -1)}>
                    <span aria-hidden="true">↑</span>
                  </button>
                  <button type="button" disabled={index === players.length - 1} aria-label={`${description} eine Position nach unten verschieben`} onClick={() => movePlayer(index, 1)}>
                    <span aria-hidden="true">↓</span>
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      </fieldset>

      <p className="setup-form__notice" role="status">{notice}</p>

      <div className="setup-form__preview" aria-labelledby={`${formId}-preview-heading`}>
        <h3 id={`${formId}-preview-heading`}>Rundenplan</h3>
        <p className="setup-form__preview-summary" aria-live="polite" aria-atomic="true">
          {preview.length > 0
            ? `${preview.length} Runden · ${oneCardRounds === 'single' ? 1 : players.length} Ein-Karten-Runden`
            : 'Die Vorschau erscheint mit einer gültigen Aufstellung und Kartenanzahl.'}
        </p>
        <p className="setup-form__help">Normale Runden und Ein-Karten-Runden haben getrennte Startreihenfolgen. Beide beginnen bei der ersten Person und wechseln nur innerhalb ihrer eigenen Rundenart weiter.</p>
        {emptyNames.length > 0 && <p className="setup-form__help">„Spieler N“ steht nur in dieser Vorschau für noch leere Namen. Vor dem Start sind eigene Namen erforderlich.</p>}
        {previewError && <p className="setup-form__error">{previewError}</p>}
        {preview.length > 0 && (
          <div className="setup-form__schedule-scroll" tabIndex={0} role="region" aria-label="Rundenplan mit Kartenanzahl und beginnender Person, scrollbar">
            <ol className="setup-form__schedule">
              {preview.map((round) => (
                <li key={round.id} className={round.kind === 'one-card' ? 'setup-form__round setup-form__round--one-card' : 'setup-form__round'}>
                  <span className="setup-form__round-number">Runde {round.index + 1}</span>
                  <strong>{round.cards} {round.cards === 1 ? 'Karte' : 'Karten'}</strong>
                  <span>Beginn: {previewNames.get(round.starterId)}</span>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>

      {submitError && <p className="setup-form__error setup-form__submit-error" role="alert">{submitError}</p>}
      <button className="setup-form__start" type="submit">Spiel starten</button>
    </form>
  );
}
