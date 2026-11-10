import { useCallback, useEffect, useRef } from "react";
import { AppState } from "react-native";
import { useFocusEffect } from "expo-router";

const DEFAULT_REFRESH_INTERVAL_MS = 15_000;

export function useAutoRefresh(
  refresh: () => void | Promise<void>,
  intervalMs = DEFAULT_REFRESH_INTERVAL_MS,
): void {
  const refreshRef = useRef(refresh);
  const refreshingRef = useRef(false);

  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);

  useFocusEffect(
    useCallback(() => {
      let isFocused = true;

      const runRefresh = () => {
        if (!isFocused || refreshingRef.current) return;
        refreshingRef.current = true;
        void Promise.resolve(refreshRef.current())
          .catch((error: unknown) => {
            console.error("Automatic screen refresh failed:", error);
          })
          .finally(() => {
            refreshingRef.current = false;
          });
      };

      const interval = setInterval(runRefresh, intervalMs);
      const subscription = AppState.addEventListener("change", (state) => {
        if (state === "active") runRefresh();
      });

      return () => {
        isFocused = false;
        clearInterval(interval);
        subscription.remove();
      };
    }, [intervalMs]),
  );
}
