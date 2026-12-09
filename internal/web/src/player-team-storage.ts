import type { Team } from "./quiz-wire.gen.js";
import { decodeTrustedJson } from "./trusted-json.js";

const SAVED_TEAM_STORAGE_KEY = "music_jeopardy_team_v1";

/** The team this phone last joined, kept in localStorage so a reload rejoins it. */
export type SavedTeam = Pick<Team, "id" | "name">;

const savedTeamStorage = () => {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
};

/** Reads the saved team from localStorage; null when absent, malformed, or storage is blocked. */
export const loadSavedTeam = () => {
  const raw = savedTeamStorage()?.getItem(SAVED_TEAM_STORAGE_KEY) ?? null;

  return raw === null ? null : decodeTrustedJson("savedTeam", raw);
};

/** Saves the joined team to localStorage so a reload rejoins it, and returns the saved copy. */
export const storeSavedTeam = (team: Team) => {
  const saved: SavedTeam = { id: team.id, name: team.name };

  savedTeamStorage()?.setItem(SAVED_TEAM_STORAGE_KEY, JSON.stringify(saved));

  return saved;
};

/** Forgets the saved team so this phone joins as a new team. */
export const clearSavedTeam = () => {
  savedTeamStorage()?.removeItem(SAVED_TEAM_STORAGE_KEY);
};
