import { cn } from "cn";

import type { ConnectionStatus } from "@/hooks/use-quiz-socket";

export interface StatusPillProps {
  status: ConnectionStatus;
  liveLabel?: string;
}

/** Restrained editorial connection status indicator pairing a subtle dot with tracked uppercase text. */
export const StatusPill = ({ status, liveLabel = "Live" }: StatusPillProps) => {
  const isLive = status === "live";
  let label = "Forbinder";

  if (isLive) {
    label = liveLabel;
  } else if (status === "reconnecting") {
    label = "Genopretter";
  }

  return (
    <output
      aria-live="polite"
      className="editorial-kicker text-muted-foreground inline-flex items-center gap-2"
    >
      <span
        className={cn(
          "size-1.5 shrink-0 rounded-full",
          isLive ? "bg-studio-live" : "bg-editorial-accent"
        )}
        aria-hidden="true"
      />
      <span>{label}</span>
    </output>
  );
};
