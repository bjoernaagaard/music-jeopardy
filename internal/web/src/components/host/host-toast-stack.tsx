import { X } from "lucide-react";

import { Button } from "@/components/ui/button";

export interface HostToastItem {
  id: number;
  message: string;
  persistent: boolean;
  action?: {
    label: string;
    run: () => void;
  };
}

export interface HostToastStackProps {
  toasts: HostToastItem[];
  onDismiss: (id: number) => void;
}

/** Accessible toast region; toasts carrying an action or error persist until dismissed. */
export const HostToastStack = ({ toasts, onDismiss }: HostToastStackProps) => (
  <output
    aria-live="polite"
    className="pointer-events-none fixed inset-x-3 bottom-20 z-50 flex flex-col items-end gap-2 sm:inset-x-auto sm:right-5 md:bottom-4"
  >
    {toasts.map((toast) => (
      <div
        key={toast.id}
        className="bg-popover text-popover-foreground pointer-events-auto flex w-full max-w-sm items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-sm shadow-lg"
      >
        <span className="min-w-0 flex-1 break-words">{toast.message}</span>
        <div className="flex shrink-0 items-center gap-1.5">
          {toast.action && (
            <Button
              size="xs"
              onClick={() => {
                toast.action?.run();
                onDismiss(toast.id);
              }}
            >
              {toast.action.label}
            </Button>
          )}
          {toast.persistent && (
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Luk besked"
              onClick={() => {
                onDismiss(toast.id);
              }}
            >
              <X aria-hidden="true" />
            </Button>
          )}
        </div>
      </div>
    ))}
  </output>
);
