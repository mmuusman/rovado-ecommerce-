import { useSyncExternalStore } from "react";
type Theme = "light" | "dark";
const listeners = new Set<() => void>();
const current = (): Theme => (document.documentElement.dataset.theme === "dark" ? "dark" : "light");
export function setTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem("rovado.theme", theme);
  } catch {
    /* applies to this visit only */
  }
  listeners.forEach((l) => l());
}
export const useTheme = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    current,
    () => "light" as Theme,
  );
