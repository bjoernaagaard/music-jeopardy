import type {
  Board,
  ClueID,
  PlayerSnapshot,
  Snapshot,
  Team,
  TeamID,
} from "./quiz-wire.gen.js";

/** Payload of a server error envelope after the server rejects a host or player message. */
export interface ServerErrorPayload {
  message: string;
}

/** Envelope the projector board WebSocket receives. */
export interface BoardServerMessage {
  type: "state";
  data: Snapshot;
}

/** Envelopes the host console WebSocket receives. */
export type HostServerMessage =
  | { type: "state"; data: Snapshot }
  | { type: "team_removed"; data: Team }
  | { type: "error"; data: ServerErrorPayload };

/** Envelopes a phone buzzer WebSocket receives. */
export type PlayerServerMessage =
  | { type: "state"; data: PlayerSnapshot }
  | { type: "joined"; data: { team: Team } }
  | { type: "team_removed"; data: Record<string, never> }
  | { type: "pong"; data: { t1: number; server_ms: number } }
  | { type: "error"; data: ServerErrorPayload };

/** Host console command sent over the host WebSocket; mirrors hostCommand in host_commands.go. */
export type HostCommand =
  | { type: "set_phase"; phase: "lobby" | "board" }
  | { type: "select_clue"; clue_id: ClueID }
  | { type: "show_interlude"; interlude_id: string }
  | { type: "hide_interlude" }
  | {
      type:
        | "start_clue"
        | "arm"
        | "lock"
        | "reveal"
        | "back"
        | "correct"
        | "wrong";
    }
  | {
      type: "audio";
      action: "play" | "pause" | "restart";
      source?: "clue" | "answer";
    }
  | { type: "adjust_score"; team_id: TeamID; delta: number }
  | { type: "remove_team"; team_id: TeamID }
  | { type: "restore_team"; team: Team }
  | { type: "lobby_lock" | "auto_arm" | "deduct_on_wrong"; value: boolean }
  | { type: "reload_quiz" | "reset_game" };

/** Phone buzzer message sent over the player WebSocket; mirrors playerMessage in player_messages.go. */
export type PlayerMessage =
  | { type: "ping"; t1: number }
  | { type: "rtt"; rtt_ms: number }
  | { type: "join"; name: string; team_id?: TeamID }
  | { type: "buzz"; race_id: number; reaction_ms: number };

/** One audio clip or reveal image in game-media/, as listed by GET /api/media. */
export interface MediaFile {
  name: string;
  bytes: number;
  kind: "audio" | "image";
}

/** Body of GET and PUT /api/quiz. */
export interface QuizApiResponse {
  board: Board;
  media: MediaFile[];
}

/** Body of POST /api/media after a clip upload. */
export interface MediaUploadResponse {
  file: MediaFile;
  media: MediaFile[];
}

/** Body of any failed /api request. */
export interface ApiErrorResponse {
  error: string;
}
