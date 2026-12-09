import type { Team } from "./quiz-wire.gen.js";
import type {
  ApiErrorResponse,
  BoardServerMessage,
  HostServerMessage,
  MediaUploadResponse,
  PlayerServerMessage,
  QuizApiResponse,
} from "./server-wire.js";

/** Every JSON payload this app decodes, keyed by where it comes from. */
export interface TrustedJsonKinds {
  boardMessage: BoardServerMessage;
  hostMessage: HostServerMessage;
  playerMessage: PlayerServerMessage;
  quizApi: QuizApiResponse;
  mediaUpload: MediaUploadResponse;
  apiError: ApiErrorResponse;
  savedTeam: Pick<Team, "id" | "name">;
}

const parseJsonText = (raw: string) => {
  try {
    const parsed: unknown = JSON.parse(raw);

    return parsed;
  } catch {
    return null;
  }
};

/**
 * Decodes JSON that this app wrote itself (Go server payloads and this phone's saved team) as the
 * named kind; returns null when the text is not JSON.
 */
export const decodeTrustedJson = <TKind extends keyof TrustedJsonKinds>(
  _kind: TKind,
  raw: string
) => {
  const parsed = parseJsonText(raw);

  // SAFETY: Go encodes these from the structs tygo generates quiz-wire.gen.ts from; the server re-validates ids and names.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the single trust boundary for JSON this app produced
  return parsed as TrustedJsonKinds[TKind] | null;
};
