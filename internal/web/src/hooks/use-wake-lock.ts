import { useCallback, useEffect, useRef } from "react";

/**
 * Keeps a mobile screen awake while hosting or buzzing, re-acquiring automatically when the tab
 * returns to the foreground or after the first touch gesture on browsers that require activation.
 */
export const useWakeLock = (activeRef: React.RefObject<boolean>) => {
  const sentinelRef = useRef<WakeLockSentinel | null>(null);

  const request = useCallback(async () => {
    if (!("wakeLock" in navigator) || sentinelRef.current) {
      return;
    }

    try {
      const sentinel = await navigator.wakeLock.request("screen");
      sentinel.addEventListener("release", () => {
        sentinelRef.current = null;
      });
      sentinelRef.current = sentinel;
    } catch {
      sentinelRef.current = null;
    }
  }, []);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "visible" && activeRef.current) {
        void request();
      }
    };

    const onPointerDown = () => {
      if (activeRef.current && !sentinelRef.current) {
        void request();
      }
    };

    if (activeRef.current) {
      void request();
    }

    document.addEventListener("visibilitychange", onVisibility);
    document.addEventListener("pointerdown", onPointerDown, { passive: true });

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      document.removeEventListener("pointerdown", onPointerDown);
      void sentinelRef.current?.release();
      sentinelRef.current = null;
    };
  }, [activeRef, request]);

  return request;
};
