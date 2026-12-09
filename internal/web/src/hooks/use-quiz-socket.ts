import { useCallback, useEffect, useRef, useState } from "react";

import type { HostCommand, PlayerMessage } from "@/server-wire";
import { decodeTrustedJson } from "@/trusted-json";
import type { TrustedJsonKinds } from "@/trusted-json";

/** Envelope kinds a quiz WebSocket receives, one per app entry. */
export type QuizSocketKind = "boardMessage" | "hostMessage" | "playerMessage";

/** Outbound message union sent over each quiz WebSocket kind. */
export interface QuizOutboundByKind {
  boardMessage: never;
  hostMessage: HostCommand;
  playerMessage: PlayerMessage;
}

/** Live connection state for the quiz WebSocket. */
export type ConnectionStatus = "connecting" | "live" | "reconnecting";

export interface UseQuizSocketOptions<TKind extends QuizSocketKind> {
  kind: TKind;
  path: string;
  retryMs: number;
  onOpen?: (socket: WebSocket) => void;
  onMessage: (message: TrustedJsonKinds[TKind]) => void;
  onClose?: () => void;
}

/**
 * Maintains a reconnecting WebSocket for a quiz page, returning connection status
 * and a stable typed JSON sender.
 */
export const useQuizSocket = <TKind extends QuizSocketKind>(
  options: UseQuizSocketOptions<TKind>
) => {
  const { kind, path, retryMs } = options;
  const [status, setStatus] = useState<ConnectionStatus>("connecting");
  const socketRef = useRef<WebSocket | null>(null);
  const callbacksRef = useRef(options);

  useEffect(() => {
    callbacksRef.current = options;
  });

  useEffect(() => {
    let active = true;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;

    const connect = () => {
      if (!active) {
        return;
      }

      const proto = location.protocol === "https:" ? "wss:" : "ws:";
      const socket = new WebSocket(`${proto}//${location.host}${path}`);
      socketRef.current = socket;

      socket.addEventListener("open", () => {
        if (!active) {
          return;
        }

        setStatus("live");
        callbacksRef.current.onOpen?.(socket);
      });

      socket.addEventListener("message", (event: MessageEvent<string>) => {
        if (!active) {
          return;
        }

        const decoded = decodeTrustedJson(kind, event.data);

        if (decoded !== null) {
          callbacksRef.current.onMessage(decoded);
        }
      });

      socket.addEventListener("close", () => {
        if (!active) {
          return;
        }

        setStatus("reconnecting");
        callbacksRef.current.onClose?.();
        retryTimer = setTimeout(connect, retryMs);
      });
    };

    connect();

    return () => {
      active = false;
      clearTimeout(retryTimer);
      socketRef.current?.close();
      socketRef.current = null;
    };
  }, [kind, path, retryMs]);

  const send = useCallback((payload: QuizOutboundByKind[TKind]) => {
    const socket = socketRef.current;

    if (socket?.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(payload));
    }
  }, []);

  return { status, send };
};
