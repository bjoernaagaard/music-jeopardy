import { cn } from "cn";
import { useEffect, useRef } from "react";

import type { LiveTimerState } from "@/hooks/use-server-timer";
import { allTeamsLockedOut } from "@/lib/clue-eligibility";
import { displayPublicUrl, hasText } from "@/lib/format";
import { quizGridColsClass, teamToneClass } from "@/lib/team-tone";
import type {
  Interlude,
  PublicCategory,
  PublicClue,
  Snapshot,
  Team,
} from "@/quiz-wire.gen";

const DIAL_RADIUS = 50;
const DIAL_CIRCUMFERENCE = 2 * Math.PI * DIAL_RADIUS;

const formatRemaining = (seconds: number | null) => {
  if (seconds === null || !Number.isFinite(seconds)) {
    return "—";
  }

  const clamped = Math.max(0, Math.ceil(seconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;

  return mins > 0 ? `${mins}:${String(secs).padStart(2, "0")}` : `${secs}`;
};

const DialTicks = () => (
  <>
    <line
      x1="60"
      y1="6"
      x2="60"
      y2="12"
      strokeWidth="1"
      className="dial-tick"
    />
    <line
      x1="114"
      y1="60"
      x2="108"
      y2="60"
      strokeWidth="1"
      className="dial-tick"
    />
    <line
      x1="60"
      y1="114"
      x2="60"
      y2="108"
      strokeWidth="1"
      className="dial-tick"
    />
    <line
      x1="6"
      y1="60"
      x2="12"
      y2="60"
      strokeWidth="1"
      className="dial-tick"
    />
  </>
);

const DialSvg = ({
  offset,
  handAngle,
}: {
  offset: number;
  handAngle: number;
}) => (
  <svg
    viewBox="0 0 120 120"
    className="size-full"
    aria-hidden="true"
    focusable="false"
  >
    <circle
      cx="60"
      cy="60"
      r={DIAL_RADIUS}
      fill="none"
      strokeWidth="1.5"
      className="dial-track"
    />
    <DialTicks />
    <g transform="rotate(-90 60 60)">
      <circle
        cx="60"
        cy="60"
        r={DIAL_RADIUS}
        fill="none"
        strokeWidth="2.5"
        strokeDasharray={DIAL_CIRCUMFERENCE}
        strokeDashoffset={offset}
        className="dial-sweep"
      />
    </g>
    <line
      x1="60"
      y1="14"
      x2="60"
      y2="24"
      strokeWidth="1.5"
      transform={`rotate(${handAngle} 60 60)`}
      className="dial-hand"
    />
  </svg>
);

const BoardCountdownDial = ({
  progress,
  remainingSec,
  label,
  expired = false,
}: {
  progress: number;
  remainingSec: number | null;
  label?: string | undefined;
  expired?: boolean;
}) => {
  const clamped = Math.max(0, Math.min(1, progress));
  const offset = DIAL_CIRCUMFERENCE * clamped;
  const handAngle = clamped * 360;

  return (
    <div className="flex flex-col items-center gap-2">
      {label !== undefined && (
        <span
          className={cn(
            "editorial-kicker",
            expired ? "text-editorial-accent" : "text-muted-foreground"
          )}
        >
          {label}
        </span>
      )}
      <div
        className="relative flex size-28 items-center justify-center"
        aria-label={label ?? "Nedtælling"}
      >
        <DialSvg offset={offset} handAngle={handAngle} />
        <span
          className={cn(
            "editorial-serif absolute text-2xl tabular-nums",
            expired ? "text-editorial-accent" : "text-foreground"
          )}
        >
          {formatRemaining(remainingSec)}
        </span>
      </div>
    </div>
  );
};

/** Projector lobby showing the phone join QR code alongside the joined team roster. */
export const BoardLobbyView = ({ snapshot }: { snapshot: Snapshot }) => (
  <section className="stage-enter flex min-h-0 flex-1 flex-col items-center justify-center gap-10 border-t border-b py-8 lg:flex-row lg:gap-16">
    <div className="flex shrink-0 flex-col items-center text-center">
      <img
        src="/qr.png"
        alt="QR-kode til at deltage i quizzen med din telefon"
        className="qr-image-frame w-[min(24rem,50vh)] rounded-xs p-3"
      />
      <div className="editorial-serif text-foreground mt-5 text-2xl tracking-tight">
        {displayPublicUrl(snapshot.public_url)}
      </div>
    </div>

    <div className="flex max-h-full min-h-0 w-full max-w-[90rem] min-w-0 flex-col justify-center lg:flex-1">
      <h2 className="editorial-kicker text-muted-foreground mb-5">
        Hold ({snapshot.teams.length})
      </h2>
      {snapshot.teams.length === 0 ? (
        <p className="editorial-serif text-muted-foreground text-3xl">
          Scan for at deltage…
        </p>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] gap-x-8 gap-y-3 overflow-y-auto">
          {snapshot.teams.map((team) => (
            <div
              key={team.id}
              className="flex min-w-0 items-baseline gap-3 border-b pb-3"
            >
              <span
                className={cn(
                  "team-dot size-2.5 shrink-0 self-center rounded-full",
                  teamToneClass(team.color)
                )}
                aria-hidden="true"
              />
              <span className="editorial-serif text-foreground truncate text-xl">
                <bdi>{team.name}</bdi>
              </span>
              <span className="editorial-kicker text-muted-foreground shrink-0">
                {team.connected ? "Klar" : "Offline"}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  </section>
);

/** Architectural hairline Jeopardy board with uppercase tracked headers and serif tabular point values. */
export const BoardGridView = ({
  categories,
}: {
  categories: PublicCategory[];
}) => {
  const maxRows = Math.max(1, ...categories.map((cat) => cat.clues.length));
  const rowIndices = Array.from({ length: maxRows }, (_unused, idx) => idx);
  const colCount = categories.length;

  return (
    <section
      aria-label="Jeopardy-tavle"
      className={cn(
        "stage-enter grid min-h-0 flex-1 auto-rows-fr border-t",
        quizGridColsClass(colCount)
      )}
    >
      {categories.map((cat, ci) => (
        <div
          key={`cat-${cat.name}-${ci}`}
          className="board-cat-title text-muted-foreground border-foreground/20 flex items-center justify-center border-b px-3 py-3 text-center font-medium text-balance uppercase"
        >
          {cat.name}
        </div>
      ))}

      {rowIndices.flatMap((ri) =>
        categories.map((cat, ci) => {
          const clue = cat.clues[ri];
          const isLastCol = ci === colCount - 1;

          if (!clue) {
            return (
              <div
                key={`empty-${ci}-${ri}`}
                className={cn("border-b", !isLastCol && "border-r")}
              />
            );
          }

          return (
            <div
              key={clue.id}
              className={cn(
                "board-tile-pts flex items-center justify-center border-b tabular-nums transition-colors duration-200",
                !isLastCol && "border-border/60 border-r",
                clue.used === true
                  ? "text-muted-foreground/25"
                  : "text-foreground"
              )}
            >
              {clue.used === true ? "·" : clue.points}
            </div>
          );
        })
      )}
    </section>
  );
};

const BoardClueStatusBanners = ({ snapshot }: { snapshot: Snapshot }) => {
  const { winner } = snapshot;
  const lockedOut = allTeamsLockedOut(snapshot);

  return (
    <>
      {winner && (
        <div
          key={winner.team_id}
          className="reveal-enter border-editorial-accent/60 bg-studio-warn-surface/60 inline-flex flex-col items-center gap-1 border-t border-b px-10 py-4"
        >
          <span className="editorial-kicker text-editorial-accent">
            Først · {(winner.fair_ms / 1000).toFixed(2).replace(".", ",")} s
          </span>
          <span className="board-banner-text text-foreground">
            <bdi>{winner.team_name}</bdi>
          </span>
        </div>
      )}

      {!winner && snapshot.buzzers_armed && snapshot.phase === "clue" && (
        <div className="reveal-enter editorial-kicker text-studio-live border-studio-live-border inline-flex items-center gap-2.5 border-t border-b px-6 py-2.5">
          <span
            className="bg-studio-live size-1.5 rounded-full"
            aria-hidden="true"
          />
          <span>Buzzerne er åbne</span>
        </div>
      )}

      {lockedOut && (
        <div className="reveal-enter editorial-kicker text-muted-foreground border-border inline-flex items-center gap-2 border-t border-b px-6 py-2.5">
          <span>Alle hold er låst ude</span>
        </div>
      )}

      {snapshot.race_entries.length > 1 && (
        <div className="reveal-enter flex flex-wrap justify-center gap-x-6 gap-y-2 border-t pt-4">
          {snapshot.race_entries.slice(1, 5).map((entry) => (
            <div
              key={`${entry.team_id}-${entry.place}`}
              className="text-muted-foreground inline-flex items-baseline gap-2 text-sm tabular-nums"
            >
              <span className="font-mono text-xs">0{entry.place}</span>
              <span className="text-foreground/85">
                <bdi>{entry.team_name}</bdi>
              </span>
              <span className="font-mono text-xs">+{entry.margin_ms} ms</span>
            </div>
          ))}
        </div>
      )}
    </>
  );
};

const selectDialProps = (
  timer: LiveTimerState,
  clipProgress: number,
  clipRemainingSec: number | null
) => {
  if (timer.active && timer.kind === "lead_in") {
    return {
      label: "Starter om",
      progress: timer.progress,
      remainingSec: timer.remainingSec,
      expired: false,
    };
  }

  if (timer.active && timer.kind === "answer") {
    return {
      label: timer.expired ? "Tiden er gået" : "Svar",
      progress: timer.progress,
      remainingSec: timer.remainingSec,
      expired: timer.expired,
    };
  }

  if (clipRemainingSec !== null) {
    return {
      progress: clipProgress,
      remainingSec: clipRemainingSec,
      expired: false,
    };
  }

  return null;
};

const BoardAnswerReveal = ({
  clue,
  answer,
  playingAnswerClip,
}: {
  clue: PublicClue;
  answer: string;
  playingAnswerClip: boolean;
}) => {
  const answerImage = hasText(clue.answer_image) ? clue.answer_image : "";

  return (
    <div className="reveal-enter flex flex-col items-center gap-5 border-t border-b py-5 sm:flex-row sm:justify-center sm:gap-8">
      {answerImage && (
        <img
          src={`/media/${encodeURIComponent(answerImage)}`}
          alt={answer}
          className="bg-card max-h-[34vh] max-w-xs rounded-xs border object-contain p-1.5 sm:max-w-sm"
        />
      )}
      <div className={cn("text-center", answerImage && "sm:text-left")}>
        <div className="editorial-kicker text-editorial-accent mb-1">Svar</div>
        <div className="board-clue-answer text-foreground max-w-[min(48rem,60vw)] text-balance">
          {answer}
        </div>
        {playingAnswerClip && (
          <div className="editorial-kicker text-studio-live mt-3 inline-flex items-center gap-2">
            <span
              className="bg-studio-live size-1.5 rounded-full"
              aria-hidden="true"
            />
            <span>Afspiller svarklip</span>
          </div>
        )}
      </div>
    </div>
  );
};

/** Projector stage for an active clue, clockwise countdown dial, winner notice, splits, and revealed answer. */
export const BoardClueView = ({
  snapshot,
  clipProgress,
  clipRemainingSec,
  timer,
}: {
  snapshot: Snapshot;
  clipProgress: number;
  clipRemainingSec: number | null;
  timer: LiveTimerState;
}) => {
  const clue = snapshot.active_clue;

  if (!clue) {
    return null;
  }

  const answer = snapshot.phase === "answer" ? (clue.answer ?? "") : "";

  const dial = answer
    ? null
    : selectDialProps(timer, clipProgress, clipRemainingSec);

  const playingAnswerClip =
    Boolean(answer) &&
    hasText(clue.answer_clip) &&
    snapshot.audio.playing &&
    snapshot.audio.clip === clue.answer_clip;

  return (
    <section
      aria-live="polite"
      className="stage-enter flex min-h-0 flex-1 flex-col items-center justify-center gap-4 border-t border-b px-8 py-4 text-center"
    >
      <div className="stage-stagger-1 editorial-kicker text-muted-foreground flex flex-wrap items-center justify-center gap-3">
        <span>{clue.category}</span>
        <span aria-hidden="true">/</span>
        <span className="text-foreground tabular-nums">
          {clue.points > 0 ? clue.points : "Prøverunde"}
        </span>
        {clue.daily_double === true && (
          <>
            <span aria-hidden="true">/</span>
            <span className="text-editorial-accent">Daily Double</span>
          </>
        )}
      </div>

      <p className="stage-stagger-2 board-clue-prompt text-foreground max-w-[min(85vw,90rem)] leading-snug text-balance">
        {clue.prompt}
      </p>

      <div className="stage-stagger-3 flex flex-col items-center gap-6">
        {dial && (
          <BoardCountdownDial
            progress={dial.progress}
            remainingSec={dial.remainingSec}
            label={dial.label}
            expired={dial.expired}
          />
        )}

        {answer && (
          <BoardAnswerReveal
            clue={clue}
            answer={answer}
            playingAnswerClip={playingAnswerClip}
          />
        )}

        <BoardClueStatusBanners snapshot={snapshot} />
      </div>
    </section>
  );
};

/** Full-screen projector break video; asks for the audio gate again if the browser blocks sound. */
export const BoardInterludeView = ({
  interlude,
  muted,
  onAutoplayBlocked,
}: {
  interlude: Interlude;
  muted: boolean;
  onAutoplayBlocked: () => void;
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const video = videoRef.current;

    const start = async () => {
      try {
        await video?.play();
      } catch (error) {
        if (error instanceof DOMException && error.name === "NotAllowedError") {
          onAutoplayBlocked();
        }
      }
    };

    void start();

    return () => {
      video?.pause();
    };
  }, [onAutoplayBlocked]);

  return (
    <section
      aria-label={interlude.label}
      className="stage-enter flex min-h-0 flex-1 items-center justify-center bg-black"
    >
      <video
        ref={videoRef}
        src={`/media/${encodeURIComponent(interlude.video)}`}
        preload="auto"
        muted={muted}
        playsInline
        className="size-full object-contain"
      >
        <track kind="captions" />
      </video>
    </section>
  );
};

/** Bottom projector scoreboard ledger with architectural hairline underlines and serif numerals. */
export const BoardScoreboard = ({ teams }: { teams: Team[] }) => (
  <section
    aria-label="Stilling"
    className="grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-x-6 gap-y-1 pt-1 pb-0.5"
  >
    {teams.map((team) => (
      <div
        key={team.id}
        className="border-foreground/15 flex min-w-0 items-baseline justify-between gap-3 border-b pb-2"
      >
        <span className="flex min-w-0 items-center gap-2">
          <span
            className={cn(
              "team-dot size-1.5 shrink-0 rounded-full",
              teamToneClass(team.color)
            )}
            aria-hidden="true"
          />
          <span className="text-foreground/80 truncate text-sm font-medium">
            <bdi>{team.name}</bdi>
          </span>
        </span>
        <span className="editorial-serif text-foreground text-xl tabular-nums">
          {team.score}
        </span>
      </div>
    ))}
  </section>
);
