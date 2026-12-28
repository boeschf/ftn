import { generateSchedule } from './game/schedule';
import { scoreRound } from './game/scoring';
import { defaultMaxCards } from './game/setup';
import type { GameSetup } from './game/types';

const players = [
  { id: 'anna', name: 'Anna' },
  { id: 'beat', name: 'Beat' },
  { id: 'carla', name: 'Carla' },
  { id: 'david', name: 'David' },
] as const;

const setup: GameSetup = {
  players,
  maxCards: defaultMaxCards(players.length),
  oneCardRounds: 'per-player',
};
const schedule = generateSchedule(setup);
const playerNames = new Map(players.map((player) => [player.id as string, player.name]));
const scoringExamples = [
  { bid: 0, won: 0 },
  { bid: 2, won: 2 },
  { bid: 1, won: 0 },
] as const;

export default function App() {
  return (
    <main>
      <header className="page-header">
        <p className="eyebrow">FTN · Schweizer Jasskarten</p>
        <h1>Regelübersicht</h1>
        <p className="intro">
          Rundenplan und Punkte auf einen Blick. Diese Übersicht verwendet die
          Spielregeln der Anwendung, ist aber noch keine spielbare Punkteerfassung.
        </p>
      </header>

      <section aria-labelledby="schedule-heading">
        <h2 id="schedule-heading">Ein Rundenplan für vier Personen</h2>
        <p>
          {players.map((player) => player.name).join(', ')} spielen in dieser
          Reihenfolge. Der Standard sind maximal {setup.maxCards} Karten pro
          Person und hier eine Ein-Karten-Runde pro Person.
        </p>
        <p>
          Normale Runden und Ein-Karten-Runden wechseln ihre Startperson
          unabhängig voneinander. Beide beginnen bei Anna.
        </p>
        <div className="table-scroll" role="region" aria-label="Rundenplan" tabIndex={0}>
          <table>
            <caption>Berechneter Plan: {schedule.length} Runden</caption>
            <thead>
              <tr>
                <th scope="col">Runde</th>
                <th scope="col">Karten pro Person</th>
                <th scope="col">Rundenart</th>
                <th scope="col">Startperson</th>
              </tr>
            </thead>
            <tbody>
              {schedule.map((round, index) => (
                <tr key={round.id}>
                  <th scope="row">{index + 1}</th>
                  <td>{round.cards}</td>
                  <td>{round.kind === 'one-card' ? 'Ein-Karten-Runde' : 'Normale Runde'}</td>
                  <td>{playerNames.get(round.starterId)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="scoring-heading">
        <h2 id="scoring-heading">Punkte berechnen</h2>
        <p>
          Genau null Stiche angesagt und erreicht ergeben 7 Punkte. Jede andere
          genaue Ansage ergibt die erreichten Stiche zum Quadrat plus 10. Bei
          einer verfehlten Ansage gibt es −5 Punkte pro Stich Abweichung.
        </p>
        <div className="table-scroll" role="region" aria-label="Punktebeispiele" tabIndex={0}>
          <table>
            <caption>Beispiele aus der Punkteberechnung</caption>
            <thead>
              <tr>
                <th scope="col">Angesagt</th>
                <th scope="col">Erreicht</th>
                <th scope="col">Punkte</th>
              </tr>
            </thead>
            <tbody>
              {scoringExamples.map(({ bid, won }) => (
                <tr key={`${bid}-${won}`}>
                  <td>{bid}</td>
                  <td>{won}</td>
                  <td>{scoreRound(bid, won)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="rules-heading">
        <h2 id="rules-heading">Ansagen, Stiche und Beef</h2>
        <ul className="rules-list">
          <li>
            Alle sagen der Reihe nach zwischen null und der aktuellen Kartenzahl
            an. Die letzte Person darf die Summe der Ansagen nicht genau auf die
            Kartenzahl bringen.
          </li>
          <li>
            Jeder ausgespielte Zug erzeugt einen Stich. Ein Gleichstand startet
            oder verlängert einen Beef; nur die darin verbliebenen Personen
            können ihn gewinnen.
          </li>
          <li>
            Beef kann über Rundengrenzen bestehen bleiben. Die spätere Gewinnerin
            oder der spätere Gewinner erhält jeden offenen Stich in dessen
            ursprünglicher Runde, ohne zusätzliche Beef-Punkte.
          </li>
          <li>
            Rundenpunkte stehen erst fest, wenn alle Züge gespielt und alle
            Stiche der Runde geklärt sind. Offener Beef am Spielende wird durch
            Ziehen entschieden; dabei entstehen keine neuen Stiche.
          </li>
        </ul>
      </section>
      <footer>Regelübersicht · keine Eingabe, Speicherung oder laufende Partie</footer>
    </main>
  );
}
