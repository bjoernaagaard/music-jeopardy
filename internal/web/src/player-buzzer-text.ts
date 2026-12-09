import type { LiveTimerState } from "./hooks/use-server-timer.js";
import type { BuzzerState, PlayerSnapshot } from "./quiz-wire.gen.js";

/** Kicker, headline, and subtitle shown on the phone buzzer press plate. */
export interface BuzzerText {
  kicker: string;
  title: string;
  sub: string;
}

const describeLockedBuzzer = (
  snapshot: PlayerSnapshot,
  timer: LiveTimerState
) => {
  let kicker = "Buzzer låst";

  if (timer.active && timer.kind === "answer") {
    kicker = timer.expired
      ? "Tiden er gået"
      : `Buzzer låst · ${timer.ceilSec} s`;
  }

  return {
    kicker,
    title: `${snapshot.winner_name ?? "Et andet hold"} var først`,
    sub:
      (snapshot.own_place ?? 0) > 1
        ? `Nr. ${snapshot.own_place} · +${snapshot.own_margin_ms ?? 0} ms`
        : "Tryk for at registrere jeres tid",
  };
};

const fairSeconds = (snapshot: PlayerSnapshot) =>
  ((snapshot.own_fair_ms ?? 0) / 1000).toFixed(2).replace(".", ",");

const describeWinnerBuzzer = (
  snapshot: PlayerSnapshot,
  timer: LiveTimerState
) => {
  if (timer.active && timer.kind === "answer" && timer.expired) {
    return {
      kicker: "Tiden er gået",
      title: "Tiden er udløbet",
      sub: "Vent på værtens afgørelse",
    };
  }

  const kicker =
    timer.active && timer.kind === "answer"
      ? `Først på buzzeren · ${timer.ceilSec} s`
      : "Først på buzzeren";

  return {
    kicker,
    title: "Svar højt",
    sub:
      (snapshot.own_fair_ms ?? 0) > 0
        ? `Reaktionstid ${fairSeconds(snapshot)} s`
        : "I har ordet",
  };
};

const describeStandbyBuzzer = (
  snapshot: PlayerSnapshot,
  timer: LiveTimerState
) => {
  if (snapshot.phase === "clue" && timer.active && timer.kind === "lead_in") {
    return {
      kicker: "Gør jer klar",
      title: `Starter om ${timer.ceilSec}`,
      sub: "Nummeret starter om lidt",
    };
  }

  return {
    kicker: "Standby",
    title: "",
    sub: "",
  };
};

const buzzerTextByState = {
  armed: (_snapshot, alreadyBuzzed) =>
    alreadyBuzzed
      ? {
          kicker: "Tryk registreret",
          title: "Hvem var først?",
          sub: "Sammenligner tider korrigeret for forsinkelse…",
        }
      : {
          kicker: "Buzzer åben",
          title: "Tryk for at svare",
          sub: "Tryk hvor som helst på feltet",
        },
  winner: (snapshot, _alreadyBuzzed, timer) =>
    describeWinnerBuzzer(snapshot, timer),
  locked: (snapshot, _alreadyBuzzed, timer) =>
    describeLockedBuzzer(snapshot, timer),
  wrong: () => ({
    kicker: "Låst ude",
    title: "I har allerede gættet",
    sub: "Vent på næste spørgsmål",
  }),
  standby: (snapshot, _alreadyBuzzed, timer) =>
    describeStandbyBuzzer(snapshot, timer),
} satisfies Record<
  BuzzerState,
  (
    snapshot: PlayerSnapshot,
    alreadyBuzzed: boolean,
    timer: LiveTimerState
  ) => BuzzerText
>;

/** Decides the editorial kicker, title, and subtitle for the phone buzzer plate. */
export const describeBuzzer = (
  snapshot: PlayerSnapshot,
  alreadyBuzzed: boolean,
  timer: LiveTimerState
) => buzzerTextByState[snapshot.buzzer_state](snapshot, alreadyBuzzed, timer);

/** Decides the clue meta line and clue text shown above the buzzer for the current phase. */
export const describePlayerClue = (snapshot: PlayerSnapshot) => {
  if (snapshot.phase === "clue" || snapshot.phase === "answer") {
    const answer = snapshot.phase === "answer" ? snapshot.answer : undefined;

    return {
      title: `${snapshot.category ?? "Spørgsmål"} / ${
        (snapshot.points ?? 0) > 0 ? `${snapshot.points} point` : "prøverunde"
      }`,
      sub: answer ?? snapshot.prompt ?? "Lyt til nummeret",
    };
  }

  if (snapshot.phase === "lobby") {
    return { title: "Lobby", sub: "Afvent" };
  }

  if (snapshot.phase === "interlude") {
    return { title: "Pause", sub: "Kig på skærmen" };
  }

  return {
    title: "Board",
    sub: "Næste kategori vælges på storskærmen",
  };
};
