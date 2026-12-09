import { cn } from "cn";
import {
  ExternalLink,
  MoreHorizontal,
  RefreshCw,
  RotateCcw,
} from "lucide-react";

import { StatusPill } from "@/components/status-pill";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { ConnectionStatus } from "@/hooks/use-quiz-socket";
import type { Snapshot } from "@/quiz-wire.gen";
import type { HostCommand } from "@/server-wire";

export type HostMode = "live" | "organize";

export interface HostTopbarProps {
  mode: HostMode;
  onModeChange: (mode: HostMode) => void;
  status: ConnectionStatus;
  snapshot: Snapshot | undefined;
  onSend: (command: HostCommand) => void;
  onReloadQuiz: () => void;
  onRequestReset: () => void;
}

const ShowToggleItems = ({
  snapshot,
  onSend,
}: Pick<HostTopbarProps, "snapshot" | "onSend">) => (
  <DropdownMenuGroup>
    <DropdownMenuLabel>Showindstillinger</DropdownMenuLabel>
    <DropdownMenuCheckboxItem
      checked={snapshot?.auto_arm ?? true}
      onCheckedChange={(checked) => {
        onSend({ type: "auto_arm", value: checked });
      }}
    >
      Åbn buzzere automatisk
    </DropdownMenuCheckboxItem>
    <DropdownMenuCheckboxItem
      checked={snapshot?.deduct_on_wrong ?? false}
      onCheckedChange={(checked) => {
        onSend({ type: "deduct_on_wrong", value: checked });
      }}
    >
      Træk point fra ved forkert svar
    </DropdownMenuCheckboxItem>
    <DropdownMenuCheckboxItem
      checked={snapshot?.lobby_locked ?? false}
      onCheckedChange={(checked) => {
        onSend({ type: "lobby_lock", value: checked });
      }}
    >
      Lås lobbyen
    </DropdownMenuCheckboxItem>
  </DropdownMenuGroup>
);

const SettingsMenu = ({
  snapshot,
  onSend,
  onReloadQuiz,
  onRequestReset,
}: Pick<
  HostTopbarProps,
  "snapshot" | "onSend" | "onReloadQuiz" | "onRequestReset"
>) => (
  <DropdownMenu>
    <DropdownMenuTrigger
      render={
        <Button
          variant="outline"
          size="icon-sm"
          aria-label="Showindstillinger og handlinger"
        />
      }
    >
      <MoreHorizontal className="size-4" aria-hidden="true" />
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end">
      <ShowToggleItems snapshot={snapshot} onSend={onSend} />
      <DropdownMenuSeparator />
      <DropdownMenuGroup>
        <DropdownMenuItem
          onClick={() => {
            window.open("/board", "_blank", "noopener,noreferrer");
          }}
        >
          <ExternalLink aria-hidden="true" />
          <span>Åbn projektor</span>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={onReloadQuiz}>
          <RefreshCw aria-hidden="true" />
          <span>Genindlæs quiz</span>
        </DropdownMenuItem>
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <DropdownMenuItem variant="destructive" onClick={onRequestReset}>
        <RotateCcw aria-hidden="true" />
        <span>Nulstil spil…</span>
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
);

const PhaseSwitchButtons = ({
  phase,
  onSend,
}: {
  phase: Snapshot["phase"];
  onSend: (command: HostCommand) => void;
}) => (
  <div className="flex items-center gap-0.5 border-l pl-1.5 sm:gap-1 sm:pl-3">
    <Button
      size="xs"
      variant={phase === "lobby" ? "secondary" : "ghost"}
      onClick={() => {
        onSend({ type: "set_phase", phase: "lobby" });
      }}
    >
      Lobby
    </Button>
    <Button
      size="xs"
      variant={phase === "lobby" ? "ghost" : "secondary"}
      onClick={() => {
        onSend({ type: "set_phase", phase: "board" });
      }}
    >
      Board
    </Button>
  </div>
);

const MobileLiveDot = ({ status }: { status: ConnectionStatus }) => (
  <span
    className="inline-flex items-center sm:hidden"
    title={status === "live" ? "Live" : "Forbinder igen"}
  >
    <span
      className={cn(
        "size-2 rounded-full",
        status === "live" ? "bg-studio-live" : "bg-editorial-accent"
      )}
      aria-hidden="true"
    />
    <span className="sr-only">
      {status === "live" ? "Live" : "Forbinder igen"}
    </span>
  </span>
);

/** Single-row sticky top bar for the Host Studio with zero redundant brand text. */
export const HostTopbar = ({
  mode,
  onModeChange,
  status,
  snapshot,
  onSend,
  onReloadQuiz,
  onRequestReset,
}: HostTopbarProps) => (
  <header className="bg-background/95 safe-top sticky top-0 z-30 hidden border-b backdrop-blur-sm md:block">
    <div className="mx-auto flex h-13 max-w-7xl items-center justify-between gap-2 px-3 sm:px-5">
      <div className="flex min-w-0 items-center gap-2 sm:gap-3">
        <Tabs
          value={mode}
          onValueChange={(value) => {
            if (value === "live") {
              onModeChange("live");
            } else if (value === "organize") {
              onModeChange("organize");
            }
          }}
        >
          <TabsList variant="line">
            <TabsTrigger value="live">Live</TabsTrigger>
            <TabsTrigger value="organize">Rediger</TabsTrigger>
          </TabsList>
        </Tabs>

        {mode === "live" && snapshot && (
          <PhaseSwitchButtons phase={snapshot.phase} onSend={onSend} />
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2 sm:gap-3">
        <MobileLiveDot status={status} />

        <div className="hidden sm:block">
          <StatusPill status={status} />
        </div>

        <a
          href="/board"
          target="_blank"
          rel="noopener noreferrer"
          className="border-border text-muted-foreground hover:text-foreground hover:border-foreground/30 hidden h-8 items-center gap-1.5 rounded-sm border px-2.5 text-xs font-medium transition-colors md:inline-flex"
        >
          <span>Projektor</span>
          <ExternalLink className="size-3.5" aria-hidden="true" />
        </a>

        <SettingsMenu
          snapshot={snapshot}
          onSend={onSend}
          onReloadQuiz={onReloadQuiz}
          onRequestReset={onRequestReset}
        />
      </div>
    </div>
  </header>
);
