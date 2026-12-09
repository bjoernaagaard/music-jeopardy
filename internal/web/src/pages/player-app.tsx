import { cn } from "cn";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useQuizSocket } from "@/hooks/use-quiz-socket";
import type { ConnectionStatus } from "@/hooks/use-quiz-socket";
import { useServerTimer } from "@/hooks/use-server-timer";
import { useWakeLock } from "@/hooks/use-wake-lock";
import { teamToneClass } from "@/lib/team-tone";
import { describeBuzzer, describePlayerClue } from "@/player-buzzer-text";
import {
  clearSavedTeam,
  loadSavedTeam,
  storeSavedTeam,
} from "@/player-team-storage";
import type { SavedTeam } from "@/player-team-storage";
import type { BuzzerState, PlayerSnapshot, Team } from "@/quiz-wire.gen";
import type { PlayerMessage, PlayerServerMessage } from "@/server-wire";

const PING_INTERVAL_MS = 3000;

const BUZZER_STYLES: Record<BuzzerState, string> = {
  standby: "editorial-buzzer-plate border-border bg-card/70 text-foreground/75",
  armed: "editorial-buzzer-armed",
  winner: "editorial-buzzer-first",
  locked:
    "editorial-buzzer-plate border-buzzer-locked-border bg-buzzer-locked text-buzzer-locked-foreground",
  wrong:
    "editorial-buzzer-plate border-buzzer-wrong-border bg-buzzer-wrong text-buzzer-wrong-foreground",
};

const BUZZER_KICKER_TONE: Record<BuzzerState, string> = {
  standby: "text-muted-foreground",
  armed: "text-studio-live",
  winner: "text-editorial-accent",
  locked: "text-muted-foreground",
  wrong: "text-editorial-accent",
};

const PlayerHeaderBar = ({
  status,
  team,
  pingMs,
  onSwitchTeam,
}: {
  status: ConnectionStatus;
  team: Team | undefined;
  pingMs: number | null;
  onSwitchTeam: () => void;
}) => (
  <header className="flex items-center justify-between gap-2 border-b pb-3">
    <div className="flex min-w-0 flex-1 items-center gap-2.5">
      <span
        className={cn(
          "size-1.5 shrink-0 rounded-full",
          status === "live" ? "bg-studio-live" : "bg-editorial-accent"
        )}
        aria-hidden="true"
      />
      <span className="sr-only">
        {status === "live" ? "Forbundet" : "Genopretter forbindelse"}
      </span>
      <strong className="editorial-serif text-foreground truncate text-lg font-normal">
        <bdi>{team ? team.name : "Buzzer"}</bdi>
      </strong>
    </div>

    <div className="flex shrink-0 items-center gap-2.5 whitespace-nowrap">
      <span className="text-muted-foreground font-mono text-xs tabular-nums">
        {pingMs === null ? "— ms" : `${pingMs} ms`}
      </span>
      {team && (
        <>
          <strong className="editorial-serif text-foreground text-base font-normal tabular-nums">
            {team.score}
          </strong>
          <Button
            variant="outline"
            size="xs"
            aria-label="Skift hold"
            onClick={onSwitchTeam}
          >
            Skift
          </Button>
        </>
      )}
    </div>
  </header>
);

const PlayerJoinCard = ({
  nameInput,
  joinError,
  onNameChange,
  onSubmit,
}: {
  nameInput: string;
  joinError: string;
  onNameChange: (value: string) => void;
  onSubmit: (event: React.SubmitEvent<HTMLFormElement>) => void;
}) => (
  <div className="my-auto">
    <Card>
      <CardHeader>
        <CardTitle>
          <span className="editorial-serif text-foreground text-2xl font-normal">
            Deltag
          </span>
        </CardTitle>
        <CardDescription>Skriv jeres holdnavn.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="team-name">Holdnavn</Label>
            <Input
              id="team-name"
              name="team"
              type="text"
              maxLength={32}
              placeholder="Ørehængerne"
              autoComplete="nickname"
              aria-invalid={joinError ? true : undefined}
              aria-describedby={joinError ? "join-error" : undefined}
              value={nameInput}
              onChange={(event) => {
                onNameChange(event.target.value);
              }}
              required
            />
          </div>
          {joinError && (
            <p
              id="join-error"
              role="alert"
              className="text-destructive text-sm font-medium"
            >
              {joinError}
            </p>
          )}
          <div className="grid">
            <Button type="submit" size="lg">
              Deltag i quizzen
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  </div>
);

const PlayerBuzzerSurface = ({
  snapshot,
  alreadyBuzzed,
  onBuzz,
}: {
  snapshot: PlayerSnapshot;
  alreadyBuzzed: boolean;
  onBuzz: () => void;
}) => {
  const timer = useServerTimer(snapshot.timer);
  const clue = describePlayerClue(snapshot);
  const buzzer = describeBuzzer(snapshot, alreadyBuzzed, timer);
  const buzzerState = snapshot.buzzer_state;

  return (
    <section className="flex min-h-0 flex-col gap-4">
      <div className="border-b py-2.5 text-center">
        <div className="editorial-kicker text-muted-foreground">
          {clue.title}
        </div>
        <div className="editorial-serif text-foreground mt-1.5 text-lg leading-snug">
          {clue.sub}
        </div>
      </div>

      <button
        type="button"
        onPointerDown={(event) => {
          event.preventDefault();
          onBuzz();
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            onBuzz();
          }
        }}
        className={cn(
          "editorial-press focus-visible:ring-ring flex min-h-56 flex-1 touch-manipulation flex-col items-center justify-center gap-3 rounded-xs border p-8 text-center outline-none select-none focus-visible:ring-2",
          BUZZER_STYLES[buzzerState]
        )}
      >
        <span
          className={cn("editorial-kicker", BUZZER_KICKER_TONE[buzzerState])}
        >
          {buzzer.kicker}
        </span>
        {buzzer.title !== "" && (
          <span className="buzzer-title-text leading-tight">
            {buzzer.title}
          </span>
        )}
        <output
          aria-live="polite"
          className="text-muted-foreground text-sm font-normal"
        >
          {buzzer.sub}
        </output>
      </button>
    </section>
  );
};

const PlayerScoreStrip = ({ teams }: { teams: Team[] }) => {
  if (teams.length === 0) {
    return null;
  }

  return (
    <section
      aria-label="Holdenes point"
      className="flex gap-5 overflow-x-auto border-t pt-2.5 pb-0.5"
    >
      {teams.map((team) => (
        <div
          key={team.id}
          className="border-foreground/15 flex shrink-0 items-baseline gap-2.5 border-b pb-1 text-sm tabular-nums"
        >
          <span className="flex items-center gap-1.5">
            <span
              className={cn(
                "team-dot size-1.5 shrink-0 rounded-full",
                teamToneClass(team.color)
              )}
              aria-hidden="true"
            />
            <span className="text-foreground/80">
              <bdi>{team.name}</bdi>
            </span>
          </span>
          <strong className="editorial-serif text-foreground text-base font-normal">
            {team.score}
          </strong>
        </div>
      ))}
    </section>
  );
};

const usePlayerPingLoop = (
  sendRef: React.RefObject<((msg: PlayerMessage) => void) | null>,
  savedTeamRef: React.RefObject<SavedTeam | null>
) => {
  const pingTimerRef = useRef<ReturnType<typeof setInterval> | undefined>(
    undefined
  );

  const sendPing = useCallback(() => {
    sendRef.current?.({ type: "ping", t1: performance.now() });
  }, [sendRef]);

  const handleOpen = useCallback(() => {
    sendPing();
    clearInterval(pingTimerRef.current);
    pingTimerRef.current = setInterval(sendPing, PING_INTERVAL_MS);
    const saved = savedTeamRef.current;

    if (saved) {
      sendRef.current?.({ type: "join", team_id: saved.id, name: saved.name });
    }
  }, [savedTeamRef, sendPing, sendRef]);

  const handleClose = useCallback(() => {
    clearInterval(pingTimerRef.current);
  }, []);

  useEffect(
    () => () => {
      clearInterval(pingTimerRef.current);
    },
    []
  );

  return { handleOpen, handleClose };
};

const dropTeamFromSnapshot = (prev: PlayerSnapshot | undefined) => {
  if (!prev) {
    return prev;
  }

  const { team: _dropped, ...rest } = prev;

  return rest;
};

const REMOVED_TEAM_MESSAGE = "Holdet er fjernet. Tilmeld jer igen.";

const usePlayerSocketHandlers = ({
  sendRef,
  savedTeamRef,
  joinedRef,
  raceIdRef,
  armedAtRef,
  requestWakeLock,
  setPingMs,
  setJoinError,
  setCurrentRaceId,
  setBuzzedRaceId,
  setSnapshot,
  onTeamRemoved,
}: {
  sendRef: React.RefObject<((msg: PlayerMessage) => void) | null>;
  savedTeamRef: React.RefObject<SavedTeam | null>;
  joinedRef: React.RefObject<boolean>;
  raceIdRef: React.RefObject<number>;
  armedAtRef: React.RefObject<number>;
  requestWakeLock: () => Promise<void>;
  setPingMs: (value: number) => void;
  setJoinError: (value: string) => void;
  setCurrentRaceId: (value: number) => void;
  setBuzzedRaceId: (value: number) => void;
  setSnapshot: (value: PlayerSnapshot) => void;
  onTeamRemoved: (reason: string) => void;
}) =>
  useCallback(
    (message: PlayerServerMessage) => {
      if (message.type === "pong") {
        const rtt = Math.max(0, performance.now() - message.data.t1);
        setPingMs(Math.round(rtt));
        sendRef.current?.({ type: "rtt", rtt_ms: rtt });
      } else if (message.type === "joined") {
        savedTeamRef.current = storeSavedTeam(message.data.team);
        joinedRef.current = true;
        setJoinError("");
        void requestWakeLock();
      } else if (message.type === "team_removed") {
        onTeamRemoved(REMOVED_TEAM_MESSAGE);
      } else if (message.type === "state") {
        const next = message.data;
        joinedRef.current ||= next.team !== undefined;

        if (next.race_id && next.race_id !== raceIdRef.current) {
          raceIdRef.current = next.race_id;
          setCurrentRaceId(next.race_id);
          setBuzzedRaceId(0);
          armedAtRef.current =
            next.buzzer_state === "armed" ? performance.now() : 0;
        } else if (next.buzzer_state === "armed" && armedAtRef.current === 0) {
          armedAtRef.current = performance.now();
        }

        if (next.team && next.team.rtt_ms > 0) {
          setPingMs(next.team.rtt_ms);
        }

        setSnapshot(next);
      } else {
        setJoinError(message.data.message);
      }
    },
    [
      armedAtRef,
      joinedRef,
      onTeamRemoved,
      raceIdRef,
      requestWakeLock,
      savedTeamRef,
      sendRef,
      setBuzzedRaceId,
      setCurrentRaceId,
      setJoinError,
      setPingMs,
      setSnapshot,
    ]
  );

const canSendBuzz = (
  snapshot: PlayerSnapshot | undefined,
  currentRaceId: number,
  buzzedRaceId: number
) => {
  const state = snapshot?.buzzer_state ?? "standby";

  return (
    Boolean(snapshot?.team) &&
    currentRaceId > 0 &&
    buzzedRaceId !== currentRaceId &&
    (state === "armed" || state === "locked")
  );
};

const usePlayerTeamMemory = (
  setSnapshot: React.Dispatch<React.SetStateAction<PlayerSnapshot | undefined>>
) => {
  const [joinError, setJoinError] = useState("");
  const savedTeamRef = useRef<SavedTeam | null>(loadSavedTeam());
  const joinedRef = useRef(false);

  const forgetTeam = useCallback(
    (reason: string) => {
      joinedRef.current = false;
      savedTeamRef.current = null;
      clearSavedTeam();
      setJoinError(reason);
      setSnapshot(dropTeamFromSnapshot);
    },
    [setSnapshot]
  );

  return { joinError, setJoinError, savedTeamRef, joinedRef, forgetTeam };
};

const usePlayerSession = () => {
  const [snapshot, setSnapshot] = useState<PlayerSnapshot | undefined>();
  const [pingMs, setPingMs] = useState<number | null>(null);
  const [currentRaceId, setCurrentRaceId] = useState(0);
  const [buzzedRaceId, setBuzzedRaceId] = useState(0);

  const { joinError, setJoinError, savedTeamRef, joinedRef, forgetTeam } =
    usePlayerTeamMemory(setSnapshot);

  const raceIdRef = useRef(0);
  const armedAtRef = useRef(0);
  const sendRef = useRef<((msg: PlayerMessage) => void) | null>(null);
  const requestWakeLock = useWakeLock(joinedRef);
  const { handleOpen, handleClose } = usePlayerPingLoop(sendRef, savedTeamRef);

  const handleMessage = usePlayerSocketHandlers({
    sendRef,
    savedTeamRef,
    joinedRef,
    raceIdRef,
    armedAtRef,
    requestWakeLock,
    setPingMs,
    setJoinError,
    setCurrentRaceId,
    setBuzzedRaceId,
    setSnapshot,
    onTeamRemoved: forgetTeam,
  });

  const { status, send } = useQuizSocket({
    kind: "playerMessage",
    path: "/ws/player",
    retryMs: 1000,
    onOpen: handleOpen,
    onMessage: handleMessage,
    onClose: handleClose,
  });

  useEffect(() => {
    sendRef.current = send;
  }, [send]);

  const joinTeam = (name: string) => {
    setJoinError("");
    send({ type: "join", name });
    void requestWakeLock();
  };

  const handleBuzz = () => {
    if (!canSendBuzz(snapshot, currentRaceId, buzzedRaceId)) {
      return;
    }

    setBuzzedRaceId(currentRaceId);

    const reactionMs =
      armedAtRef.current > 0
        ? Math.max(0, performance.now() - armedAtRef.current)
        : 0;

    send({ type: "buzz", race_id: currentRaceId, reaction_ms: reactionMs });

    if ("vibrate" in navigator) {
      navigator.vibrate(35);
    }
  };

  return {
    status,
    snapshot,
    pingMs,
    joinError,
    setJoinError,
    alreadyBuzzed: currentRaceId > 0 && buzzedRaceId === currentRaceId,
    joinTeam,
    switchTeam: () => {
      forgetTeam("");
    },
    handleBuzz,
  };
};

/** Phone buzzer root view with single-line mobile header, join form, and tactile buzzer surface. */
export const PlayerApp = () => {
  const [nameInput, setNameInput] = useState("");
  const session = usePlayerSession();
  const team = session.snapshot?.team;

  const handleJoinSubmit = (event: React.SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = nameInput.trim();

    if (!trimmed) {
      session.setJoinError("Skriv et holdnavn (1 til 32 tegn).");

      return;
    }

    session.joinTeam(trimmed);
  };

  return (
    <main className="mx-auto grid min-h-dvh max-w-lg grid-rows-[auto_1fr_auto] gap-3.5 px-3.5 py-3.5">
      <PlayerHeaderBar
        status={session.status}
        team={team}
        pingMs={session.pingMs}
        onSwitchTeam={() => {
          setNameInput("");
          session.switchTeam();
        }}
      />

      {team && session.snapshot ? (
        <PlayerBuzzerSurface
          snapshot={session.snapshot}
          alreadyBuzzed={session.alreadyBuzzed}
          onBuzz={session.handleBuzz}
        />
      ) : (
        <PlayerJoinCard
          nameInput={nameInput}
          joinError={session.joinError}
          onNameChange={setNameInput}
          onSubmit={handleJoinSubmit}
        />
      )}

      <PlayerScoreStrip teams={session.snapshot?.teams ?? []} />
    </main>
  );
};
