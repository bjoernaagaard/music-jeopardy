const PALETTE_TONE_BY_HEX = new Map<string, string>([
  ["#f59e0b", "team-tone-0"],
  ["#38bdf8", "team-tone-1"],
  ["#86efac", "team-tone-2"],
  ["#34d399", "team-tone-2"],
  ["#2dd4bf", "team-tone-2"],
  ["#fb7185", "team-tone-3"],
  ["#f472b6", "team-tone-3"],
  ["#fde047", "team-tone-4"],
  ["#facc15", "team-tone-4"],
  ["#818cf8", "team-tone-5"],
  ["#a78bfa", "team-tone-5"],
  ["#f1f5f9", "team-tone-6"],
  ["#ec4899", "team-tone-7"],
]);

/** Returns a CSS tone class for a team color hex (including legacy persisted team colors). */
export const teamToneClass = (hex: string | undefined) =>
  PALETTE_TONE_BY_HEX.get((hex ?? "").toLowerCase()) ?? "team-tone-0";

/** Returns the Tailwind/CSS grid column class for 1 to 8 quiz categories. */
export const quizGridColsClass = (count: number) => {
  const clamped = Math.max(1, Math.min(8, count));

  return `quiz-grid-${clamped}`;
};
