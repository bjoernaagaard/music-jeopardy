import { cn } from "cn";

export interface KbdHintProps {
  children: string;
  tone?: "dark" | "light";
}

/** Keyboard shortcut badge shown only on hover/fine-pointer devices. */
export const KbdHint = ({ children, tone = "dark" }: KbdHintProps) => (
  <kbd
    className={cn(
      "kbd-hint items-center rounded border px-1.5 py-0.5 font-mono text-xs leading-none font-semibold",
      tone === "light" && "kbd-hint-light"
    )}
  >
    {children}
  </kbd>
);
