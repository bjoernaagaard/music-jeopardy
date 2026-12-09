import type { Snapshot, TeamID } from "@/quiz-wire.gen";

const eligiblePool = (snapshot: Snapshot) => {
  const connected = snapshot.teams.filter((team) => team.connected);

  return connected.length > 0 ? connected : snapshot.teams;
};

/** Reports whether at least one team in the active pool can still buzz on the current clue. */
export const hasEligibleTeam = (
  snapshot: Snapshot,
  extraWrongTeamId?: TeamID
) => {
  const wrong = new Set(snapshot.wrong_teams);

  if (extraWrongTeamId !== undefined) {
    wrong.add(extraWrongTeamId);
  }

  return eligiblePool(snapshot).some((team) => !wrong.has(team.id));
};

/** Reports whether every eligible team has already guessed wrong on the active clue. */
export const allTeamsLockedOut = (snapshot: Snapshot) =>
  snapshot.phase === "clue" &&
  snapshot.winner === undefined &&
  snapshot.timer === undefined &&
  snapshot.teams.length > 0 &&
  !hasEligibleTeam(snapshot);
