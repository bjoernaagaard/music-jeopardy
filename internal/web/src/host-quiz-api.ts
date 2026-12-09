import type { Board } from "./quiz-wire.gen.js";
import { decodeTrustedJson } from "./trusted-json.js";
import type { TrustedJsonKinds } from "./trusted-json.js";

/** Outcome of one /api call: the decoded body, or the message to show the host. */
export type QuizApiResult<TBody> =
  | { ok: true; body: TBody }
  | { ok: false; message: string };

const failureMessage = (status: number, text: string) =>
  decodeTrustedJson("apiError", text)?.error ?? `HTTP ${status}`;

const callQuizApi = async <TKind extends "quizApi" | "mediaUpload">(
  kind: TKind,
  url: string,
  init: RequestInit
) => {
  try {
    const response = await fetch(url, init);
    const text = await response.text();

    if (!response.ok) {
      return {
        ok: false,
        message: failureMessage(response.status, text),
      } satisfies QuizApiResult<never>;
    }

    const body = decodeTrustedJson(kind, text);

    if (body === null) {
      return {
        ok: false,
        message: `Malformed ${kind} response`,
      } satisfies QuizApiResult<never>;
    }

    return { ok: true, body } satisfies QuizApiResult<TrustedJsonKinds[TKind]>;
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : "Netværksfejl",
    } satisfies QuizApiResult<never>;
  }
};

/** Loads the quiz board and media list from GET /api/quiz. */
export const fetchQuizBoard = async () =>
  await callQuizApi("quizApi", "/api/quiz", {});

/** Saves the quiz board through PUT /api/quiz; the result body is the server's normalized copy. */
export const saveQuizBoard = async (board: Board) =>
  await callQuizApi("quizApi", "/api/quiz", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(board),
  });

/** Uploads an audio clip (optionally trimmed by start_sec and duration_sec) through POST /api/media. */
export const uploadMediaClip = async (form: FormData) =>
  await callQuizApi("mediaUpload", "/api/media", {
    method: "POST",
    body: form,
  });
