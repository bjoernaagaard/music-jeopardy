import { cn } from "cn";
import { useCallback, useEffect, useRef, useState } from "react";

import { HostClueSheet } from "@/components/host/host-clue-sheet";
import type { EditingClueTarget } from "@/components/host/host-clue-sheet";
import type { HostShortcutsProps } from "@/components/host/host-interludes";
import { HostLiveStage } from "@/components/host/host-live-stage";
import {
  hasMobileDock,
  HostMobileDock,
} from "@/components/host/host-mobile-dock";
import { HostOrganizeView } from "@/components/host/host-organize-view";
import { HostSidebar } from "@/components/host/host-sidebar";
import { HostToastStack } from "@/components/host/host-toast-stack";
import type { HostToastItem } from "@/components/host/host-toast-stack";
import { HostTopbar } from "@/components/host/host-topbar";
import type { HostMode, HostTopbarProps } from "@/components/host/host-topbar";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useQuizSocket } from "@/hooks/use-quiz-socket";
import { useWakeLock } from "@/hooks/use-wake-lock";
import { fetchQuizBoard, saveQuizBoard } from "@/host-quiz-api";
import { hasText } from "@/lib/format";
import type { Board, Clue, Snapshot } from "@/quiz-wire.gen";
import type { HostCommand, HostServerMessage, MediaFile } from "@/server-wire";

const TYPING_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

const shortcutCommandForKey = (event: KeyboardEvent, snapshot: Snapshot) => {
  const inClue = snapshot.phase === "clue";
  const key = event.key.toLowerCase();

  if (event.key === "Escape") {
    return { type: "back" } satisfies HostCommand;
  }

  if (event.code === "Space" && inClue && snapshot.timer?.kind === "lead_in") {
    event.preventDefault();

    return { type: "start_clue" } satisfies HostCommand;
  }

  if (event.code === "Space" && hasText(snapshot.audio.clip)) {
    event.preventDefault();

    return {
      type: "audio",
      action: snapshot.audio.playing ? "pause" : "play",
    } satisfies HostCommand;
  }

  if (key === "a" && inClue) {
    return {
      type: snapshot.buzzers_armed ? "lock" : "arm",
    } satisfies HostCommand;
  }

  if (key === "r" && inClue) {
    return { type: "reveal" } satisfies HostCommand;
  }

  if (key === "c" && inClue && snapshot.winner) {
    return { type: "correct" } satisfies HostCommand;
  }

  if (key === "w" && inClue && snapshot.winner) {
    return { type: "wrong" } satisfies HostCommand;
  }

  return null;
};

const useHostShortcuts = ({
  active,
  snapshot,
  onSend,
}: {
  active: boolean;
  snapshot: Snapshot | undefined;
  onSend: (command: HostCommand) => void;
}) => {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const blocked =
        !active ||
        !snapshot ||
        TYPING_TAGS.has(document.activeElement?.tagName ?? "") ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey;

      if (
        blocked ||
        (snapshot.phase !== "clue" && snapshot.phase !== "answer")
      ) {
        return;
      }

      const command = shortcutCommandForKey(event, snapshot);

      if (command !== null) {
        onSend(command);
      }
    };

    document.addEventListener("keydown", onKeyDown);

    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [active, onSend, snapshot]);
};

interface PushToastOptions {
  persistent?: boolean;
  action?: { label: string; run: () => void };
}

const useHostToasts = () => {
  const [toasts, setToasts] = useState<HostToastItem[]>([]);
  const nextIdRef = useRef(0);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback(
    (message: string, options?: PushToastOptions) => {
      nextIdRef.current += 1;
      const id = nextIdRef.current;

      const persistent =
        options?.persistent === true || options?.action !== undefined;

      const item: HostToastItem = { id, message, persistent };

      if (options?.action) {
        item.action = options.action;
      }

      setToasts((prev) => [...prev, item]);

      if (!persistent) {
        setTimeout(() => {
          dismissToast(id);
        }, 3200);
      }
    },
    [dismissToast]
  );

  return { toasts, pushToast, dismissToast };
};

const replaceBoardClue = (
  board: Board,
  ci: number,
  ri: number,
  updated: Clue
) =>
  ({
    ...board,
    categories: board.categories.map((cat, cIdx) =>
      cIdx === ci
        ? {
            ...cat,
            clues: cat.clues.map((clue, rIdx) =>
              rIdx === ri ? updated : clue
            ),
          }
        : cat
    ),
  }) satisfies Board;

const renameBoardCategory = (board: Board, ci: number, name: string) =>
  ({
    ...board,
    categories: board.categories.map((cat, cIdx) =>
      cIdx === ci ? { ...cat, name } : cat
    ),
  }) satisfies Board;

const appendBlankCategory = (board: Board) =>
  ({
    ...board,
    categories: [
      ...board.categories,
      {
        name: `Kategori ${board.categories.length + 1}`,
        clues: [100, 200, 300, 400, 500].map((points) => ({
          points,
          prompt: "Lyt til klippet!",
          answer: "TBD",
        })),
      },
    ],
  }) satisfies Board;

const useHostOrganizer = (
  pushToast: (message: string, options?: PushToastOptions) => void
) => {
  const [quiz, setQuiz] = useState<Board | null>(null);
  const [media, setMedia] = useState<MediaFile[]>([]);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    const loaded = await fetchQuizBoard();

    if (!loaded.ok) {
      setError(`Kunne ikke indlæse quizzen: ${loaded.message}`);

      return;
    }

    setQuiz(loaded.body.board);
    setMedia(loaded.body.media);
  }, []);

  const persist = useCallback(
    async (nextBoard: Board, toastMessage: string) => {
      const saved = await saveQuizBoard(nextBoard);

      if (!saved.ok) {
        pushToast(`Kunne ikke gemme ændringerne: ${saved.message}`, {
          persistent: true,
        });

        return false;
      }

      setQuiz(saved.body.board);
      setMedia(saved.body.media);
      pushToast(toastMessage);

      return true;
    },
    [pushToast]
  );

  const handleSaveClue = useCallback(
    async (ci: number, ri: number, updated: Clue) =>
      quiz
        ? await persist(
            replaceBoardClue(quiz, ci, ri, updated),
            "Spørgsmål gemt"
          )
        : false,
    [persist, quiz]
  );

  const handleRenameCategory = useCallback(
    (ci: number, name: string) => {
      if (quiz) {
        void persist(
          renameBoardCategory(quiz, ci, name),
          `Kategori omdøbt til ${name}`
        );
      }
    },
    [persist, quiz]
  );

  const handleAddCategory = useCallback(() => {
    if (quiz) {
      void persist(appendBlankCategory(quiz), "Kategori tilføjet");
    }
  }, [persist, quiz]);

  return {
    quiz,
    media,
    handleMediaUpdated: setMedia,
    error,
    load,
    handleSaveClue,
    handleRenameCategory,
    handleAddCategory,
  };
};

const ResetGameDialog = ({
  open,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}) => (
  <AlertDialog open={open} onOpenChange={onOpenChange}>
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>Nulstil spil?</AlertDialogTitle>
        <AlertDialogDescription>
          Alle holds point sættes tilbage til 0, og alle spørgsmål på tavlen
          åbnes igen. Tilsluttede hold og dine gemte quizspørgsmål bevares.
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel>Annuller</AlertDialogCancel>
        <AlertDialogAction variant="danger" onClick={onConfirm}>
          Nulstil spil
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
);

const HostMainBody = ({
  mode,
  snapshot,
  organizer,
  onSend,
  onSelectTile,
  onGoLive,
  shortcuts,
}: {
  mode: HostMode;
  snapshot: Snapshot | undefined;
  organizer: ReturnType<typeof useHostOrganizer>;
  onSend: (command: HostCommand) => void;
  onSelectTile: (ci: number, ri: number) => void;
  onGoLive: () => void;
  shortcuts: Omit<HostShortcutsProps, "snapshot" | "onSend">;
}) => {
  if (mode === "organize") {
    return (
      <HostOrganizeView
        quiz={organizer.quiz}
        error={organizer.error}
        onSelectTile={onSelectTile}
        onRenameCategory={organizer.handleRenameCategory}
        onAddCategory={organizer.handleAddCategory}
        onGoLive={onGoLive}
      />
    );
  }

  if (!snapshot) {
    return (
      <p className="text-muted-foreground text-sm">Forbinder til studiet…</p>
    );
  }

  return (
    <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-5 xl:grid-cols-[minmax(0,1.45fr)_minmax(410px,450px)]">
      <HostLiveStage
        snapshot={snapshot}
        onSend={onSend}
        shortcuts={shortcuts}
      />
      <HostSidebar
        raceEntries={snapshot.race_entries}
        teams={snapshot.teams}
        onSend={onSend}
      />
    </div>
  );
};

const useHostConnection = (
  pushToast: (message: string, options?: PushToastOptions) => void
) => {
  const [snapshot, setSnapshot] = useState<Snapshot | undefined>();
  const sendRef = useRef<((cmd: HostCommand) => void) | null>(null);

  const handleMessage = useCallback(
    (message: HostServerMessage) => {
      if (message.type === "state") {
        setSnapshot(message.data);
      } else if (message.type === "team_removed") {
        const removed = message.data;
        pushToast(`${removed.name} fjernet`, {
          persistent: true,
          action: {
            label: "Fortryd",
            run: () => {
              sendRef.current?.({ type: "restore_team", team: removed });
            },
          },
        });
      } else {
        pushToast(message.data.message, { persistent: true });
      }
    },
    [pushToast]
  );

  const { status, send } = useQuizSocket({
    kind: "hostMessage",
    path: "/ws/host",
    retryMs: 1200,
    onMessage: handleMessage,
  });

  useEffect(() => {
    sendRef.current = send;
  }, [send]);

  return { snapshot, status, send };
};

const HostOverlays = ({
  editing,
  organizer,
  resetOpen,
  toasts,
  onCloseEditing,
  onResetOpenChange,
  onConfirmReset,
  onDismissToast,
}: {
  editing: EditingClueTarget | null;
  organizer: ReturnType<typeof useHostOrganizer>;
  resetOpen: boolean;
  toasts: HostToastItem[];
  onCloseEditing: () => void;
  onResetOpenChange: (open: boolean) => void;
  onConfirmReset: () => void;
  onDismissToast: (id: number) => void;
}) => (
  <>
    <HostClueSheet
      target={editing}
      media={organizer.media}
      onClose={onCloseEditing}
      onMediaUpdated={organizer.handleMediaUpdated}
      onSave={organizer.handleSaveClue}
    />
    <ResetGameDialog
      open={resetOpen}
      onOpenChange={onResetOpenChange}
      onConfirm={onConfirmReset}
    />
    <HostToastStack toasts={toasts} onDismiss={onDismissToast} />
  </>
);

const useHostStudioState = () => {
  const [mode, setMode] = useState<HostMode>("live");
  const [editing, setEditing] = useState<EditingClueTarget | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const hostWakeRef = useRef(true);

  useWakeLock(hostWakeRef);

  const { toasts, pushToast, dismissToast } = useHostToasts();
  const organizer = useHostOrganizer(pushToast);
  const { snapshot, status, send } = useHostConnection(pushToast);

  useHostShortcuts({
    active: mode === "live" && editing === null && !resetOpen,
    snapshot,
    onSend: send,
  });

  const handleModeChange = (nextMode: HostMode) => {
    setMode(nextMode);

    if (nextMode === "organize") {
      void organizer.load();
    }
  };

  const handleSelectTile = (ci: number, ri: number) => {
    const cat = organizer.quiz?.categories[ci];
    const clue = cat?.clues[ri];

    if (cat && clue) {
      setEditing({ ci, ri, categoryName: cat.name, clue });
    }
  };

  return {
    mode,
    editing,
    setEditing,
    resetOpen,
    handleResetOpenChange: setResetOpen,
    toasts,
    pushToast,
    handleDismissToast: dismissToast,
    organizer,
    snapshot,
    status,
    handleSend: send,
    handleModeChange,
    handleSelectTile,
  };
};

/** Host Studio root view combining Live control, Organize editor, keyboard shortcuts, and alerts. */
export const HostApp = () => {
  const s = useHostStudioState();

  const controls = {
    mode: s.mode,
    onModeChange: s.handleModeChange,
    status: s.status,
    snapshot: s.snapshot,
    onSend: s.handleSend,
    onReloadQuiz: () => {
      s.handleSend({ type: "reload_quiz" });
      s.pushToast("Quiz genindlæst");
    },
    onRequestReset: () => {
      s.handleResetOpenChange(true);
    },
  } satisfies HostTopbarProps;

  return (
    <div className="bg-background text-foreground min-h-dvh">
      <HostTopbar {...controls} />
      <div className="safe-top md:hidden" />
      <main
        className={cn(
          "mx-auto max-w-7xl px-3 py-4 sm:px-5 sm:py-6",
          hasMobileDock(s.snapshot) && "host-dock-pad md:pb-6"
        )}
      >
        <HostMainBody
          mode={s.mode}
          snapshot={s.snapshot}
          organizer={s.organizer}
          onSend={s.handleSend}
          onSelectTile={s.handleSelectTile}
          onGoLive={() => {
            s.handleModeChange("live");
          }}
          shortcuts={{
            onReloadQuiz: controls.onReloadQuiz,
            onRequestReset: controls.onRequestReset,
            onEditQuiz: () => {
              s.handleModeChange("organize");
            },
          }}
        />
      </main>
      <HostMobileDock {...controls} />
      <HostOverlays
        editing={s.editing}
        organizer={s.organizer}
        resetOpen={s.resetOpen}
        toasts={s.toasts}
        onCloseEditing={() => {
          s.setEditing(null);
        }}
        onResetOpenChange={s.handleResetOpenChange}
        onConfirmReset={() => {
          s.handleSend({ type: "reset_game" });
          s.handleResetOpenChange(false);
          s.pushToast("Spil nulstillet");
        }}
        onDismissToast={s.handleDismissToast}
      />
    </div>
  );
};
