import { cn } from "cn";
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

import { DockInterludeActions } from "@/components/host/host-interludes";
import type { HostTopbarProps } from "@/components/host/host-topbar";
import { Button } from "@/components/ui/button";
import { useServerTimer } from "@/hooks/use-server-timer";
import { allTeamsLockedOut, hasEligibleTeam } from "@/lib/clue-eligibility";
import { awardLabel, hasText } from "@/lib/format";
import type { BuzzEntry, PublicClue, Snapshot } from "@/quiz-wire.gen";
import type { HostCommand } from "@/server-wire";

/** Reports whether the phone bottom bar is shown; it carries every host control on phones. */
export const hasMobileDock = (snapshot: Snapshot | undefined) =>
  snapshot !== undefined;

const DockWinnerActions = ({
  snapshot,
  clue,
  winner,
  onSend,
}: {
  snapshot: Snapshot;
  clue: PublicClue;
  winner: BuzzEntry;
  onSend: (command: HostCommand) => void;
}) => {
  const othersLeft = hasEligibleTeam(snapshot, winner.team_id);

  return (
    <div className="flex items-center gap-2">
      <Button
        variant="default"
        size="touch"
        className="min-w-0 flex-1"
        onClick={() => {
          onSend({ type: "correct" });
        }}
      >
        <Check aria-hidden="true" />
        <span>{awardLabel(clue.points)}</span>
      </Button>
      <Button
        variant="danger"
        size="touch"
        className="min-w-0 flex-1"
        onClick={() => {
          onSend({ type: "wrong" });
        }}
      >
        <X aria-hidden="true" />
        <span>{othersLeft ? "Forkert" : "Forkert · lås"}</span>
      </Button>
    </div>
  );
};

const DockAnswerActions = ({
  snapshot,
  clue,
  onSend,
}: {
  snapshot: Snapshot;
  clue: PublicClue;
  onSend: (command: HostCommand) => void;
}) => {
  const hasActiveAudio = hasText(snapshot.audio.clip);
  const hasBothClips = hasText(clue.clip) && hasText(clue.answer_clip);

  const onAnswerClip =
    hasText(clue.answer_clip) && snapshot.audio.clip === clue.answer_clip;

  return (
    <div className="flex items-center gap-1.5">
      {hasActiveAudio && (
        <Button
          variant="secondary"
          size="touch"
          className="min-w-0 flex-1"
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
        </Button>
      )}
      {hasBothClips && (
        <Button
          variant="outline"
          size="touch"
          onClick={() => {
            onSend({
              type: "audio",
              action: "restart",
              source: onAnswerClip ? "clue" : "answer",
            });
          }}
        >
          <span>{onAnswerClip ? "Spørgsmål" : "Original"}</span>
        </Button>
      )}
      <Button
        variant="default"
        size="touch"
        className="min-w-0 flex-1"
        onClick={() => {
          onSend({ type: "back" });
        }}
      >
        <ArrowLeft aria-hidden="true" />
        <span>{snapshot.warmup?.id === clue.id ? "Lobby" : "Board"}</span>
      </Button>
    </div>
  );
};

const DockBackIconButton = ({
  onSend,
}: {
  onSend: (command: HostCommand) => void;
}) => (
  <Button
    variant="outline"
    size="icon-touch"
    aria-label="Tilbage til tavlen"
    onClick={() => {
      onSend({ type: "back" });
    }}
  >
    <ArrowLeft aria-hidden="true" />
  </Button>
);

const DockLockedOutActions = ({
  onSend,
}: {
  onSend: (command: HostCommand) => void;
}) => (
  <div className="flex items-center gap-2">
    <Button
      variant="default"
      size="touch"
      className="min-w-0 flex-1"
      onClick={() => {
        onSend({ type: "reveal" });
      }}
    >
      <Eye aria-hidden="true" />
      <span>Vis svar</span>
    </Button>
    <DockBackIconButton onSend={onSend} />
  </div>
);

const DockPlayingClueActions = ({
  snapshot,
  onSend,
}: {
  snapshot: Snapshot;
  onSend: (command: HostCommand) => void;
}) => {
  const hasActiveAudio = hasText(snapshot.audio.clip);

  return (
    <div className="flex items-center gap-1.5">
      <Button
        variant="secondary"
        size="touch"
        disabled={!hasActiveAudio}
        className="min-w-0 flex-1"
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
      </Button>
      <Button
        variant="outline"
        size="icon-touch"
        disabled={!hasActiveAudio}
        aria-label="Start klip forfra"
        onClick={() => {
          onSend({ type: "audio", action: "restart" });
        }}
      >
        <RotateCcw aria-hidden="true" />
      </Button>
      <Button
        variant="outline"
        size="icon-touch"
        aria-label={snapshot.buzzers_armed ? "Lås buzzere" : "Åbn buzzere"}
        onClick={() => {
          onSend({ type: snapshot.buzzers_armed ? "lock" : "arm" });
        }}
      >
        {snapshot.buzzers_armed ? (
          <Lock aria-hidden="true" />
        ) : (
          <Unlock aria-hidden="true" />
        )}
      </Button>
      <Button
        variant="outline"
        size="touch"
        onClick={() => {
          onSend({ type: "reveal" });
        }}
      >
        <Eye className="hidden min-[360px]:inline" aria-hidden="true" />
        <span>Vis</span>
      </Button>
      <DockBackIconButton onSend={onSend} />
    </div>
  );
};

const DockClueBody = ({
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

  if (snapshot.phase === "answer") {
    return (
      <DockAnswerActions snapshot={snapshot} clue={clue} onSend={onSend} />
    );
  }

  if (timer.active && timer.kind === "lead_in") {
    return (
      <div className="flex items-center gap-2">
        <Button
          variant="default"
          size="touch"
          className="min-w-0 flex-1"
          onClick={() => {
            onSend({ type: "start_clue" });
          }}
        >
          <Play aria-hidden="true" />
          <span className="tabular-nums">Start nu ({timer.ceilSec} s)</span>
        </Button>
        <Button
          variant="outline"
          size="icon-touch"
          aria-label="Tilbage til tavlen"
          onClick={() => {
            onSend({ type: "back" });
          }}
        >
          <ArrowLeft aria-hidden="true" />
        </Button>
      </div>
    );
  }

  if (snapshot.winner) {
    return (
      <DockWinnerActions
        snapshot={snapshot}
        clue={clue}
        winner={snapshot.winner}
        onSend={onSend}
      />
    );
  }

  if (lockedOut) {
    return <DockLockedOutActions onSend={onSend} />;
  }

  return <DockPlayingClueActions snapshot={snapshot} onSend={onSend} />;
};

const DockLobbyActions = ({
  snapshot,
  onSend,
}: {
  snapshot: Snapshot;
  onSend: (command: HostCommand) => void;
}) => (
  <div className="flex items-center gap-2">
    {snapshot.warmup && (
      <Button
        variant="secondary"
        size="touch"
        className="min-w-0 flex-1"
        onClick={() => {
          if (snapshot.warmup) {
            onSend({ type: "select_clue", clue_id: snapshot.warmup.id });
          }
        }}
      >
        <Play aria-hidden="true" />
        <span>Prøve</span>
      </Button>
    )}
    <Button
      variant="default"
      size="touch"
      className="min-w-0 flex-1"
      onClick={() => {
        onSend({ type: "set_phase", phase: "board" });
      }}
    >
      Start showet
    </Button>
  </div>
);

const DockContextActions = ({
  snapshot,
  onSend,
}: {
  snapshot: Snapshot;
  onSend: (command: HostCommand) => void;
}) => {
  if (snapshot.phase === "lobby") {
    return <DockLobbyActions snapshot={snapshot} onSend={onSend} />;
  }

  if (snapshot.phase === "interlude") {
    return <DockInterludeActions onSend={onSend} />;
  }

  if (
    (snapshot.phase === "clue" || snapshot.phase === "answer") &&
    snapshot.active_clue
  ) {
    return (
      <DockClueBody
        snapshot={snapshot}
        clue={snapshot.active_clue}
        onSend={onSend}
      />
    );
  }

  return null;
};

const DockNavRow = (props: HostTopbarProps & { snapshot: Snapshot }) => {
  const { snapshot, status, onSend } = props;
  const onLobby = snapshot.phase === "lobby";

  return (
    <div className="flex items-center gap-2">
      <Button
        variant={onLobby ? "secondary" : "ghost"}
        size="touch"
        className="min-w-0 flex-1"
        onClick={() => {
          onSend({ type: "set_phase", phase: "lobby" });
        }}
      >
        Lobby
      </Button>
      <Button
        variant={onLobby ? "ghost" : "secondary"}
        size="touch"
        className="min-w-0 flex-1"
        onClick={() => {
          onSend({ type: "set_phase", phase: "board" });
        }}
      >
        Board
      </Button>
      <span
        className={cn(
          "size-2 shrink-0 rounded-full",
          status === "live" ? "bg-studio-live" : "bg-editorial-accent"
        )}
        title={status === "live" ? "Live" : "Forbinder igen"}
      >
        <span className="sr-only">
          {status === "live" ? "Live" : "Forbinder igen"}
        </span>
      </span>
    </div>
  );
};

/** Fixed bottom thumb-zone bar holding every host control on a phone. */
export const HostMobileDock = (props: HostTopbarProps) => {
  const { mode, snapshot, onSend } = props;

  if (snapshot === undefined) {
    return null;
  }

  return (
    <nav
      aria-label="Værtens hurtigknapper"
      className="bg-background/95 safe-bottom fixed inset-x-0 bottom-0 z-30 flex flex-col gap-2 border-t px-3 pt-2.5 backdrop-blur-sm md:hidden"
    >
      {mode === "live" && (
        <DockContextActions snapshot={snapshot} onSend={onSend} />
      )}
      <DockNavRow {...props} snapshot={snapshot} />
    </nav>
  );
};
