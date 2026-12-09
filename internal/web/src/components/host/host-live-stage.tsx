import {
  ArrowLeft,
  Check,
  Eye,
  Lock,
  Pause,
  Play,
  RotateCcw,
  Unlock,
  X,
} from "lucide-react";

import { HostBoardGrid } from "@/components/host/host-board-grid";
import {
  HostShortcutsCard,
  HostInterludeStage,
} from "@/components/host/host-interludes";
import type { HostShortcutsProps } from "@/components/host/host-interludes";
import { KbdHint } from "@/components/kbd-hint";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useServerTimer } from "@/hooks/use-server-timer";
import type { LiveTimerState } from "@/hooks/use-server-timer";
import { allTeamsLockedOut, hasEligibleTeam } from "@/lib/clue-eligibility";
import {
  awardLabel,
  clueValueLabel,
  displayPublicUrl,
  formatCount,
  hasText,
} from "@/lib/format";
import type { BuzzEntry, PublicClue, Snapshot } from "@/quiz-wire.gen";
import type { HostCommand } from "@/server-wire";

export interface HostLiveStageProps {
  snapshot: Snapshot;
  onSend: (command: HostCommand) => void;
}

const clueStatus = (
  snapshot: Snapshot,
  timer: LiveTimerState,
  lockedOut: boolean
) => {
  if (snapshot.phase === "answer") {
    return { label: "Svar vist", variant: "secondary" as const };
  }

  if (timer.active && timer.kind === "lead_in") {
    return {
      label: `Starter om ${timer.ceilSec} s`,
      variant: "warning" as const,
    };
  }

  if (snapshot.winner) {
    if (timer.active && timer.kind === "answer") {
      return timer.expired
        ? { label: "Tiden er gået · bekræft", variant: "destructive" as const }
        : {
            label: `${snapshot.winner.team_name} · ${timer.ceilSec} s`,
            variant: "warning" as const,
          };
    }

    return {
      label: `${snapshot.winner.team_name} buzzede først · på pause`,
      variant: "warning" as const,
    };
  }

  if (lockedOut) {
    return { label: "Alle hold er låst ude", variant: "outline" as const };
  }

  if (snapshot.buzzers_armed) {
    return {
      label: snapshot.audio.playing
        ? "Afspiller · buzzere åbne"
        : "Buzzere åbne",
      variant: "live" as const,
    };
  }

  return { label: "Buzzere låst", variant: "outline" as const };
};

const HostLobbyCard = ({ snapshot, onSend }: HostLiveStageProps) => {
  const online = snapshot.teams.filter((team) => team.connected).length;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Lobby på projektoren</CardTitle>
        <CardDescription>
          {formatCount(snapshot.teams.length, "hold", "hold")} ({online} online)
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="grid gap-5 sm:grid-cols-[164px_minmax(0,1fr)] sm:items-center">
          <img
            src="/qr.png"
            alt="QR-kode til at deltage i quizzen"
            className="qr-image-frame size-40 rounded-xl p-2"
          />
          <div className="min-w-0 space-y-3">
            <div className="space-y-1">
              <h2 className="text-lg font-semibold tracking-tight">
                Venter på, at holdene tilmelder sig
              </h2>
              <p className="text-muted-foreground text-sm text-pretty">
                Projektoren viser QR-koden til at deltage. Når holdene dukker op
                på listen, åbner du tavlen for at starte første runde.
              </p>
            </div>
            <div className="border-border text-foreground inline-flex max-w-full items-center border-b pb-1 font-mono text-xs">
              <span className="truncate">
                {displayPublicUrl(snapshot.public_url)}
              </span>
            </div>
            <div className="hidden flex-wrap gap-2 pt-1 md:flex">
              <Button
                size="lg"
                onClick={() => {
                  onSend({ type: "set_phase", phase: "board" });
                }}
              >
                Start showet
              </Button>
              {snapshot.warmup && (
                <Button
                  variant="secondary"
                  size="lg"
                  onClick={() => {
                    if (snapshot.warmup) {
                      onSend({
                        type: "select_clue",
                        clue_id: snapshot.warmup.id,
                      });
                    }
                  }}
                >
                  <Play aria-hidden="true" />
                  <span>Prøverunde</span>
                </Button>
              )}
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
};

const LeadInBar = ({
  ceilSec,
  onSend,
}: {
  ceilSec: number;
  onSend: (command: HostCommand) => void;
}) => (
  <div className="border-editorial-accent/60 bg-studio-warn-surface/60 flex flex-wrap items-center justify-between gap-3 border-t border-b px-4 py-4">
    <div className="min-w-0 space-y-0.5">
      <div className="editorial-kicker text-editorial-accent">Nedtælling</div>
      <p className="editorial-serif text-foreground text-xl tabular-nums">
        Starter om {ceilSec} s
      </p>
    </div>
    <Button
      variant="default"
      size="lg"
      className="hidden md:inline-flex"
      onClick={() => {
        onSend({ type: "start_clue" });
      }}
    >
      <Play aria-hidden="true" />
      <span>Start nu</span>
      <KbdHint tone="light">Space</KbdHint>
    </Button>
  </div>
);

const wrongButtonLabel = (
  snapshot: Snapshot,
  clue: PublicClue,
  winner: BuzzEntry
) => {
  const othersLeft = hasEligibleTeam(snapshot, winner.team_id);

  if (snapshot.deduct_on_wrong && clue.points > 0) {
    return othersLeft
      ? `Forkert (−${clue.points}) · fortsæt`
      : `Forkert (−${clue.points})`;
  }

  return othersLeft ? "Forkert · fortsæt klip" : "Forkert · lås spørgsmål";
};

const winnerKickerText = (timer: LiveTimerState) => {
  if (timer.active && timer.kind === "answer") {
    return timer.expired
      ? "Tiden er gået · bekræft afgørelse"
      : `Først på buzzeren · ${timer.ceilSec} s til at svare`;
  }

  return "Først på buzzeren";
};

const WinnerDecisionBar = ({
  snapshot,
  clue,
  winner,
  timer,
  onSend,
}: {
  snapshot: Snapshot;
  clue: PublicClue;
  winner: BuzzEntry;
  timer: LiveTimerState;
  onSend: (command: HostCommand) => void;
}) => (
  <div className="border-editorial-accent/60 bg-studio-warn-surface/60 flex flex-wrap items-center justify-between gap-3 border-t border-b px-4 py-4">
    <div className="min-w-0 space-y-0.5">
      <div className="editorial-kicker text-editorial-accent tabular-nums">
        {winnerKickerText(timer)}
      </div>
      <p className="editorial-serif text-foreground text-xl">
        <bdi>{winner.team_name}</bdi>
      </p>
      <p className="text-muted-foreground font-mono text-xs tabular-nums">
        {(winner.fair_ms / 1000).toFixed(3).replace(".", ",")} s ·{" "}
        {winner.rtt_ms} ms ping
        {winner.suspicious === true ? " · meget hurtig" : ""}
      </p>
    </div>
    <div className="hidden gap-2 md:flex md:flex-wrap">
      <Button
        variant="default"
        size="lg"
        onClick={() => {
          onSend({ type: "correct" });
        }}
      >
        <Check aria-hidden="true" />
        <span>{awardLabel(clue.points)}</span>
        <KbdHint tone="light">C</KbdHint>
      </Button>
      <Button
        variant="danger"
        size="lg"
        onClick={() => {
          onSend({ type: "wrong" });
        }}
      >
        <X aria-hidden="true" />
        <span>{wrongButtonLabel(snapshot, clue, winner)}</span>
        <KbdHint>W</KbdHint>
      </Button>
    </div>
  </div>
);

const BuzzerArmButton = ({
  armed,
  onSend,
}: {
  armed: boolean;
  onSend: (command: HostCommand) => void;
}) => (
  <Button
    variant="outline"
    onClick={() => {
      onSend({ type: armed ? "lock" : "arm" });
    }}
  >
    {armed ? <Lock aria-hidden="true" /> : <Unlock aria-hidden="true" />}
    <span>{armed ? "Lås buzzere" : "Åbn buzzere"}</span>
    <KbdHint>A</KbdHint>
  </Button>
);

const AudioTransportGroup = ({
  snapshot,
  clue,
  answerPhase,
  onSend,
}: {
  snapshot: Snapshot;
  clue: PublicClue;
  answerPhase: boolean;
  onSend: (command: HostCommand) => void;
}) => {
  const hasActiveAudio = hasText(snapshot.audio.clip);
  const hasClueClip = hasText(clue.clip);
  const hasAnswerClip = hasText(clue.answer_clip);

  const onAnswerClip =
    answerPhase && hasAnswerClip && snapshot.audio.clip === clue.answer_clip;

  const canSwitchClip = answerPhase && hasClueClip && hasAnswerClip;

  return (
    <div className="flex flex-wrap gap-2">
      <Button
        variant="secondary"
        disabled={!hasActiveAudio}
        onClick={() => {
          onSend({
            type: "audio",
            action: snapshot.audio.playing ? "pause" : "play",
          });
        }}
      >
        {snapshot.audio.playing ? (
          <Pause aria-hidden="true" />
        ) : (
          <Play aria-hidden="true" />
        )}
        <span>{snapshot.audio.playing ? "Pause" : "Afspil"}</span>
        <KbdHint>Space</KbdHint>
      </Button>

      <Button
        variant="outline"
        disabled={!hasActiveAudio}
        onClick={() => {
          onSend({ type: "audio", action: "restart" });
        }}
      >
        <RotateCcw aria-hidden="true" />
        <span>
          {onAnswerClip ? "Start svarklip forfra" : "Start klip forfra"}
        </span>
      </Button>

      {canSwitchClip && (
        <Button
          variant="outline"
          onClick={() => {
            onSend({
              type: "audio",
              action: "restart",
              source: onAnswerClip ? "clue" : "answer",
            });
          }}
        >
          <Play aria-hidden="true" />
          <span>
            {onAnswerClip ? "Afspil spørgsmålsklip" : "Afspil svarklip"}
          </span>
        </Button>
      )}

      {!answerPhase && (
        <BuzzerArmButton armed={snapshot.buzzers_armed} onSend={onSend} />
      )}
    </div>
  );
};

const ClueTransportBar = ({
  snapshot,
  clue,
  answerPhase,
  lockedOut,
  onSend,
}: {
  snapshot: Snapshot;
  clue: PublicClue;
  answerPhase: boolean;
  lockedOut: boolean;
  onSend: (command: HostCommand) => void;
}) => (
  <div className="hidden flex-wrap items-center justify-between gap-2 md:flex">
    <AudioTransportGroup
      snapshot={snapshot}
      clue={clue}
      answerPhase={answerPhase}
      onSend={onSend}
    />
    <div className="flex flex-wrap gap-2">
      {!answerPhase && (
        <Button
          variant={lockedOut ? "default" : "outline"}
          onClick={() => {
            onSend({ type: "reveal" });
          }}
        >
          <Eye aria-hidden="true" />
          <span>Vis svar</span>
          <KbdHint tone={lockedOut ? "light" : "dark"}>R</KbdHint>
        </Button>
      )}
      <Button
        variant={answerPhase ? "default" : "outline"}
        onClick={() => {
          onSend({ type: "back" });
        }}
      >
        <ArrowLeft aria-hidden="true" />
        <span>
          {snapshot.warmup?.id === clue.id
            ? "Tilbage til lobbyen"
            : "Tilbage til tavlen"}
        </span>
        <KbdHint tone={answerPhase ? "light" : "dark"}>Esc</KbdHint>
      </Button>
    </div>
  </div>
);

const SAMPLE_ARROW = " → ";

const HostAnswerText = ({ answer }: { answer: string | undefined }) => {
  if (!hasText(answer)) {
    return (
      <p className="editorial-serif text-foreground min-w-0 text-2xl leading-snug">
        (Intet svar angivet)
      </p>
    );
  }

  const [original, hit] = answer.split(SAMPLE_ARROW);

  if (!(hasText(original) && hasText(hit))) {
    return (
      <p className="editorial-serif text-foreground min-w-0 text-2xl leading-snug text-balance">
        {answer}
      </p>
    );
  }

  return (
    <dl className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-1">
      <dt className="editorial-kicker text-muted-foreground">Spiller</dt>
      <dd className="text-muted-foreground text-base leading-snug">{hit}</dd>
      <dt className="editorial-kicker text-editorial-accent">Svar</dt>
      <dd className="editorial-serif text-foreground text-2xl leading-snug text-balance">
        {original}
      </dd>
    </dl>
  );
};

const HostAnswerKeyBlock = ({ clue }: { clue: PublicClue }) => {
  const answerImage = hasText(clue.answer_image) ? clue.answer_image : "";

  return (
    <div className="flex items-center justify-between gap-4">
      <HostAnswerText answer={clue.answer} />
      {answerImage && (
        <img
          src={`/media/${encodeURIComponent(answerImage)}`}
          alt={clue.answer ?? "Forhåndsvisning af svarbillede"}
          className="bg-card size-16 shrink-0 rounded-xs border object-cover"
        />
      )}
    </div>
  );
};

const ActiveClueCard = ({
  snapshot,
  clue,
  onSend,
}: {
  snapshot: Snapshot;
  clue: PublicClue;
  onSend: (command: HostCommand) => void;
}) => {
  const timer = useServerTimer(snapshot.timer);
  const lockedOut = allTeamsLockedOut(snapshot);
  const status = clueStatus(snapshot, timer, lockedOut);
  const answerPhase = snapshot.phase === "answer";
  const judgeWinner = answerPhase ? undefined : snapshot.winner;
  const inLeadIn = !answerPhase && timer.active && timer.kind === "lead_in";

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <span className="editorial-kicker text-muted-foreground inline-flex flex-wrap items-center gap-2">
            <span>{clue.category}</span>
            <span aria-hidden="true">/</span>
            <span className="text-foreground tabular-nums">
              {clueValueLabel(clue.points)}
            </span>
            {clue.daily_double === true && (
              <Badge variant="warning">
                <span>Daily Double</span>
              </Badge>
            )}
          </span>
        </CardTitle>
        <CardAction>
          <Badge variant={status.variant}>{status.label}</Badge>
        </CardAction>
      </CardHeader>

      <CardContent>
        <div className="space-y-5">
          <HostAnswerKeyBlock clue={clue} />

          {inLeadIn && <LeadInBar ceilSec={timer.ceilSec} onSend={onSend} />}

          {judgeWinner && (
            <WinnerDecisionBar
              snapshot={snapshot}
              clue={clue}
              winner={judgeWinner}
              timer={timer}
              onSend={onSend}
            />
          )}

          <ClueTransportBar
            snapshot={snapshot}
            clue={clue}
            answerPhase={answerPhase}
            lockedOut={lockedOut}
            onSend={onSend}
          />
        </div>
      </CardContent>
    </Card>
  );
};

/** Main live stage for the Host Studio: Lobby, Board, or Active Clue with smooth transitions. */
export const HostLiveStage = ({
  snapshot,
  onSend,
  shortcuts,
}: HostLiveStageProps & {
  shortcuts: Omit<HostShortcutsProps, "snapshot" | "onSend">;
}) => {
  const inClue = snapshot.phase === "clue" || snapshot.phase === "answer";

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {snapshot.phase === "interlude" && snapshot.interlude && (
        <div key="interlude" className="stage-enter">
          <HostInterludeStage interlude={snapshot.interlude} onSend={onSend} />
        </div>
      )}

      {snapshot.phase === "lobby" && (
        <div key="lobby" className="stage-enter">
          <HostLobbyCard snapshot={snapshot} onSend={onSend} />
        </div>
      )}

      {snapshot.phase === "board" && (
        <div key="board" className="stage-enter">
          <Card>
            <CardHeader>
              <CardTitle>Vælg et spørgsmål</CardTitle>
            </CardHeader>
            <CardContent>
              <HostBoardGrid
                categories={snapshot.categories}
                organize={false}
                activeClueId={snapshot.active_clue?.id ?? ""}
                onSelectClue={(_ci, _ri, clue) => {
                  if (clue.id !== undefined) {
                    onSend({ type: "select_clue", clue_id: clue.id });
                  }
                }}
              />
            </CardContent>
          </Card>
        </div>
      )}

      {inClue && snapshot.active_clue && (
        <div key={snapshot.active_clue.id} className="stage-enter">
          <ActiveClueCard
            snapshot={snapshot}
            clue={snapshot.active_clue}
            onSend={onSend}
          />
        </div>
      )}

      {(snapshot.phase === "lobby" || snapshot.phase === "board") && (
        <HostShortcutsCard snapshot={snapshot} onSend={onSend} {...shortcuts} />
      )}
    </div>
  );
};
