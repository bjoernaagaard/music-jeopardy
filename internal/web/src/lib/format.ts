/** Strips the http(s):// scheme so the public player URL fits cleanly on screen. */
export const displayPublicUrl = (publicUrl: string) =>
  (publicUrl || globalThis.location.origin).replace(/^https?:\/\//u, "");

/** Reports whether an optional wire string holds text; Go omits empty strings while the organizer may hold "". */
export const hasText = (value: string | undefined): value is string =>
  value !== undefined && value !== "";

/** Labels a clue's value; the 0-point warm-up clue reads as practice. */
export const clueValueLabel = (points: number) =>
  points > 0 ? `${points} point` : "Prøverunde, ingen point";

/** Labels the correct-answer button; the 0-point warm-up clue awards nothing. */
export const awardLabel = (points: number) =>
  points > 0 ? `Rigtigt +${points}` : "Rigtigt";

const englishPlurals = new Intl.PluralRules("da-DK");

/** Formats a count with its singular or plural noun via Intl.PluralRules. */
export const formatCount = (
  count: number,
  singular: string,
  plural: string
) => {
  const noun = englishPlurals.select(count) === "one" ? singular : plural;

  return `${count} ${noun}`;
};
