import { cn } from "cn";
import {
  Clapperboard,
  ExternalLink,
  Pencil,
  Power,
  RefreshCw,
  RotateCcw,
  Square,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { Interlude, Snapshot } from "@/quiz-wire.gen";
import type { HostCommand } from "@/server-wire";

export interface HostShortcutsProps {
  snapshot: Snapshot;
  onSend: (command: HostCommand) => void;
  onReloadQuiz: () => void;
  onRequestReset: () => void;
  onEditQuiz: () => void;
}

const ShortcutTile = ({
  icon: Icon,
  label,
  state,
  tone = "plain",
  pressed,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  state?: string;
  tone?: "plain" | "accent" | "danger";
  pressed?: boolean;
  onClick: () => void;
}) => (
  <button
    type="button"
    aria-pressed={pressed}
    onClick={onClick}
    className={cn(
      "editorial-press focus-visible:ring-ring/50 flex min-h-18 min-w-0 flex-col items-start justify-between gap-2 rounded-sm border p-3 text-start text-sm leading-tight font-medium outline-none focus-visible:ring-2",
      tone === "accent" &&
        "bg-primary text-primary-foreground border-transparent",
      tone === "danger" && "text-destructive border-destructive/40",
      tone === "plain" &&
        pressed === true &&
        "bg-secondary border-foreground/30",
      tone === "plain" && pressed !== true && "border-border"
    )}
  >
    <span className="flex w-full items-center justify-between gap-2">
      <Icon className="size-4 shrink-0" aria-hidden="true" />
      {state !== undefined && (
        <span
          className={cn(
            "text-xs",
            pressed === true ? "text-studio-live" : "text-muted-foreground"
          )}
        >
          {state}
        </span>
      )}
    </span>
    <span className="break-words">{label}</span>
  </button>
);

/** Soundboard of one-tap host shortcuts: break videos, show toggles, and quiz actions. */
export const HostShortcutsCard = ({
  snapshot,
  onSend,
  onReloadQuiz,
  onRequestReset,
  onEditQuiz,
}: HostShortcutsProps) => {
  const toggles = [
    { type: "auto_arm", label: "Auto-buzzere", on: snapshot.auto_arm },
    {
      type: "deduct_on_wrong",
      label: "Minuspoint",
      on: snapshot.deduct_on_wrong,
    },
    { type: "lobby_lock", label: "Lås lobby", on: snapshot.lobby_locked },
  ] as const;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Genveje</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {snapshot.interludes.map((item) => (
            <ShortcutTile
              key={item.id}
              icon={Clapperboard}
              label={item.label}
              tone="accent"
              onClick={() => {
                onSend({ type: "show_interlude", interlude_id: item.id });
              }}
            />
          ))}
          {toggles.map((toggle) => (
            <ShortcutTile
              key={toggle.type}
              icon={Power}
              label={toggle.label}
              state={toggle.on ? "Til" : "Fra"}
              pressed={toggle.on}
              onClick={() => {
                onSend({ type: toggle.type, value: !toggle.on });
              }}
            />
          ))}
          <ShortcutTile
            icon={ExternalLink}
            label="Åbn projektor"
            onClick={() => {
              window.open("/board", "_blank", "noopener,noreferrer");
            }}
          />
          <ShortcutTile
            icon={RefreshCw}
            label="Genindlæs quiz"
            onClick={onReloadQuiz}
          />
          <ShortcutTile
            icon={Pencil}
            label="Rediger quiz"
            onClick={onEditQuiz}
          />
          <ShortcutTile
            icon={RotateCcw}
            label="Nulstil spil"
            tone="danger"
            onClick={onRequestReset}
          />
        </div>
      </CardContent>
    </Card>
  );
};

/** Live stage card while a break video is on the projector. */
export const HostInterludeStage = ({
  interlude,
  onSend,
}: {
  interlude: Interlude;
  onSend: (command: HostCommand) => void;
}) => (
  <Card>
    <CardHeader>
      <CardTitle>På projektoren</CardTitle>
      <CardDescription>
        <bdi>{interlude.label}</bdi>
      </CardDescription>
    </CardHeader>
    <CardContent>
      <Button
        size="lg"
        className="hidden md:inline-flex"
        onClick={() => {
          onSend({ type: "hide_interlude" });
        }}
      >
        <Square aria-hidden="true" />
        <span>Luk video</span>
      </Button>
    </CardContent>
  </Card>
);

/** Thumb-zone dock action while a break video is on the projector. */
export const DockInterludeActions = ({
  onSend,
}: {
  onSend: (command: HostCommand) => void;
}) => (
  <Button
    variant="default"
    size="touch"
    className="w-full"
    onClick={() => {
      onSend({ type: "hide_interlude" });
    }}
  >
    <Square aria-hidden="true" />
    <span>Luk video</span>
  </Button>
);
