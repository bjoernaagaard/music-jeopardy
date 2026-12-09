import { Volume2, VolumeX } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  BoardClueView,
  BoardGridView,
  BoardInterludeView,
  BoardLobbyView,
  BoardScoreboard,
} from "@/components/board/board-views";
import { StatusPill } from "@/components/status-pill";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useQuizSocket } from "@/hooks/use-quiz-socket";
import { useServerTimer } from "@/hooks/use-server-timer";
import type { LiveTimerState } from "@/hooks/use-server-timer";
import { hasText } from "@/lib/format";
import type { AudioCommand, Snapshot } from "@/quiz-wire.gen";
import type { BoardServerMessage } from "@/server-wire";

const playTonePair = (
  context: AudioContext | null,
  freqs: [number, number],
  gapSec: number,
  tailSec: number
) => {
  if (!context) {
    return;
  }

  const now = context.currentTime;

  for (const [idx, freq] of freqs.entries()) {
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = "triangle";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.001, now + idx * gapSec);
    gain.gain.exponentialRampToValueAtTime(0.24, now + idx * gapSec + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + idx * gapSec + tailSec);
    osc.connect(gain);
    gain.connect(context.destination);
    osc.start(now + idx * gapSec);
    osc.stop(now + idx * gapSec + tailSec + 0.03);
  }
};

const playBuzzChime = (context: AudioContext | null) => {
  playTonePair(context, [587.33, 880], 0.08, 0.42);
};

const playTimeUpChime = (context: AudioContext | null) => {
  playTonePair(context, [329.63, 220], 0.14, 0.5);
};

interface ClipClockState {
  progress: number;
  remainingSec: number | null;
}

const useAudioClockLoop = (
  audioRef: React.RefObject<HTMLAudioElement | null>,
  setClock: (next: ClipClockState) => void
) => {
  useEffect(() => {
    const player = audioRef.current;
    let frameId = 0;

    const readPlayerClock = () => {
      if (!player) {
        return;
      }

      const { duration, currentTime } = player;

      if (Number.isFinite(duration) && duration > 0) {
        setClock({
          progress: Math.max(0, Math.min(1, currentTime / duration)),
          remainingSec: Math.max(0, duration - currentTime),
        });
      }
    };

    const tick = () => {
      readPlayerClock();

      if (player && !player.paused && !player.ended) {
        frameId = requestAnimationFrame(tick);
      }
    };

    const startLoop = () => {
      cancelAnimationFrame(frameId);
      frameId = requestAnimationFrame(tick);
    };

    const stopLoop = () => {
      cancelAnimationFrame(frameId);
      readPlayerClock();
    };

    player?.addEventListener("play", startLoop);
    player?.addEventListener("loadedmetadata", readPlayerClock);
    player?.addEventListener("pause", stopLoop);
    player?.addEventListener("ended", stopLoop);
    player?.addEventListener("seeked", readPlayerClock);

    return () => {
      cancelAnimationFrame(frameId);
      player?.removeEventListener("play", startLoop);
      player?.removeEventListener("loadedmetadata", readPlayerClock);
      player?.removeEventListener("pause", stopLoop);
      player?.removeEventListener("ended", stopLoop);
      player?.removeEventListener("seeked", readPlayerClock);
    };
  }, [audioRef, setClock]);
};

const useBoardClipPlayer = (onAutoplayBlocked: () => void) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const lastAudioSeqRef = useRef(-1);
  const lastAudioRef = useRef<AudioCommand | null>(null);
  const currentClipRef = useRef("");

  const [clock, setClock] = useState<ClipClockState>({
    progress: 0,
    remainingSec: null,
  });

  useAudioClockLoop(audioRef, setClock);

  const attemptPlay = useCallback(
    async (player: HTMLAudioElement) => {
      try {
        await player.play();
      } catch (error) {
        if (error instanceof DOMException && error.name === "NotAllowedError") {
          onAutoplayBlocked();
        }
      }
    },
    [onAutoplayBlocked]
  );

  const syncClip = useCallback(
    (audio: AudioCommand) => {
      const player = audioRef.current;
      lastAudioRef.current = audio;

      if (!player || audio.seq === lastAudioSeqRef.current) {
        return;
      }

      lastAudioSeqRef.current = audio.seq;

      if (!hasText(audio.clip)) {
        player.pause();
        player.removeAttribute("src");
        player.load();
        currentClipRef.current = "";
        setClock({ progress: 0, remainingSec: null });

        return;
      }

      if (currentClipRef.current !== audio.clip) {
        currentClipRef.current = audio.clip;
        player.src = `/media/${encodeURIComponent(audio.clip)}`;
        player.load();
        setClock({ progress: 0, remainingSec: null });
      }

      if (audio.action === "restart") {
        player.currentTime = 0;
        void attemptPlay(player);
      } else if (audio.action === "play") {
        void attemptPlay(player);
      } else {
        player.pause();
      }
    },
    [attemptPlay]
  );

  const primeAndResume = useCallback(() => {
    const player = audioRef.current;

    if (!player) {
      return;
    }

    if (lastAudioRef.current?.playing === true && hasText(player.src)) {
      void attemptPlay(player);
    } else {
      player.load();
    }
  }, [attemptPlay]);

  return { audioRef, clock, syncClip, primeAndResume };
};

const AudioGateDialog = ({
  open,
  onOpenChange,
  onUnlock,
  onSilent,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUnlock: () => void;
  onSilent: () => void;
}) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent showCloseButton={false}>
      <DialogHeader>
        <DialogTitle>Slå lyd til på projektoren</DialogTitle>
        <DialogDescription>
          Klik én gang, så skærmen kan afspille musikklip og buzzerlyde
          automatisk.
        </DialogDescription>
      </DialogHeader>
      <DialogFooter>
        <Button size="lg" variant="outline" onClick={onSilent}>
          <VolumeX aria-hidden="true" />
          <span>Kun skærm (uden lyd)</span>
        </Button>
        <Button size="lg" onClick={onUnlock}>
          <Volume2 aria-hidden="true" />
          <span>Slå lyd til</span>
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
);

const BoardStageBody = ({
  snapshot,
  clipClock,
  timer,
  silent,
  onAutoplayBlocked,
}: {
  snapshot: Snapshot | undefined;
  clipClock: ClipClockState;
  timer: LiveTimerState;
  silent: boolean;
  onAutoplayBlocked: () => void;
}) => {
  if (!snapshot) {
    return (
      <div className="text-muted-foreground flex flex-1 items-center justify-center">
        Connecting…
      </div>
    );
  }

  const clueKey = snapshot.active_clue?.id ?? "clue";

  return (
    <>
      {snapshot.phase === "lobby" && (
        <BoardLobbyView key="lobby" snapshot={snapshot} />
      )}
      {snapshot.phase === "board" && (
        <BoardGridView key="board" categories={snapshot.categories} />
      )}
      {(snapshot.phase === "clue" || snapshot.phase === "answer") && (
        <BoardClueView
          key={clueKey}
          snapshot={snapshot}
          clipProgress={clipClock.progress}
          clipRemainingSec={clipClock.remainingSec}
          timer={timer}
        />
      )}
      {snapshot.phase === "interlude" && snapshot.interlude && (
        <BoardInterludeView
          key={snapshot.interlude.id}
          interlude={snapshot.interlude}
          muted={silent}
          onAutoplayBlocked={onAutoplayBlocked}
        />
      )}
      {snapshot.phase !== "interlude" && snapshot.phase !== "lobby" && (
        <BoardScoreboard teams={snapshot.teams} />
      )}
    </>
  );
};

const useBoardChimes = () => {
  const chimeCtxRef = useRef<AudioContext | null>(null);
  const lastWinnerKeyRef = useRef("");
  const lastExpiredSeqRef = useRef(-1);

  const playForSnapshot = useCallback((next: Snapshot) => {
    const winnerKey =
      next.active_clue && next.winner
        ? `${next.race_id}:${next.winner.team_id}`
        : "";

    if (winnerKey && winnerKey !== lastWinnerKeyRef.current) {
      playBuzzChime(chimeCtxRef.current);
    }

    lastWinnerKeyRef.current = winnerKey;

    const expiredAnswerSeq =
      next.timer?.kind === "answer" && next.timer.expired === true
        ? next.timer.seq
        : -1;

    if (
      expiredAnswerSeq > 0 &&
      expiredAnswerSeq !== lastExpiredSeqRef.current
    ) {
      playTimeUpChime(chimeCtxRef.current);
      lastExpiredSeqRef.current = expiredAnswerSeq;
    }
  }, []);

  const unlock = useCallback(async () => {
    try {
      const context = new AudioContext();
      await context.resume();
      chimeCtxRef.current = context;
      playBuzzChime(context);
    } catch {
      chimeCtxRef.current = null;
    }
  }, []);

  return { playForSnapshot, unlock };
};

/** Projector Board root view managing WebSocket state, room audio unlock, and clockwise countdown. */
export const BoardApp = () => {
  const [snapshot, setSnapshot] = useState<Snapshot | undefined>();
  const [audioGateOpen, setAudioGateOpen] = useState(true);
  const [silent, setSilent] = useState(false);
  const { playForSnapshot, unlock } = useBoardChimes();

  const openGate = useCallback(() => {
    setAudioGateOpen(true);
  }, []);

  const { audioRef, clock, syncClip, primeAndResume } =
    useBoardClipPlayer(openGate);

  const timer = useServerTimer(snapshot?.timer);

  const handleMessage = useCallback(
    (message: BoardServerMessage) => {
      const next = message.data;
      setSnapshot(next);
      playForSnapshot(next);
      syncClip(next.audio);
    },
    [playForSnapshot, syncClip]
  );

  const { status } = useQuizSocket({
    kind: "boardMessage",
    path: "/ws/board",
    retryMs: 1200,
    onMessage: handleMessage,
  });

  const unlockAudio = useCallback(async () => {
    setAudioGateOpen(false);
    primeAndResume();
    await unlock();
  }, [primeAndResume, unlock]);

  return (
    <div className="bg-background text-foreground relative flex h-dvh flex-col gap-5 overflow-hidden px-7 py-6">
      {status !== "live" && (
        <div className="absolute top-4 right-7 z-20">
          <StatusPill status={status} liveLabel="On air" />
        </div>
      )}

      {audioGateOpen ? (
        <div className="flex-1" />
      ) : (
        <BoardStageBody
          snapshot={snapshot}
          clipClock={clock}
          timer={timer}
          silent={silent}
          onAutoplayBlocked={openGate}
        />
      )}

      <AudioGateDialog
        open={audioGateOpen}
        onOpenChange={setAudioGateOpen}
        onUnlock={() => {
          setSilent(false);
          void unlockAudio();
        }}
        onSilent={() => {
          setSilent(true);
          setAudioGateOpen(false);
        }}
      />

      <audio ref={audioRef} preload="auto" muted={silent}>
        <track kind="captions" />
      </audio>
    </div>
  );
};
