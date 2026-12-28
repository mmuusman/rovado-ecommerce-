import { lazy, type ComponentType } from "react";

/**
 * Firefox stops unfinished downloads the moment someone leaves for another page. That is not a broken release, and
 * reacting to it (by reloading) would cancel the page they are going to, which may be the payment page.
 */
export const whileStaying =
  <T>(load: () => Promise<T>) =>
  async (): Promise<T> => {
    if (typeof window === "undefined") return load();
    let leaving = false;
    const leave = () => (leaving = true);
    // Only while loading: a permanent listener would turn off the instant Back button in some browsers.
    window.addEventListener("beforeunload", leave);
    try {
      return await load();
    } catch (e) {
      if (leaving) await new Promise((r) => setTimeout(r, 5_000));
      throw e;
    } finally {
      window.removeEventListener("beforeunload", leave);
    }
  };

/** A page or panel that is downloaded when it is first needed. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the props are checked where the part is used
export const part = <T extends ComponentType<any>>(load: () => Promise<{ default: T }>) => lazy(whileStaying(load));
