import type { AuthError, Session, SupabaseClient, User } from "@supabase/supabase-js";
import {
  createContext,
  startTransition,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ApiError, OFFLINE_ERROR, rpc, setTokenProvider } from "@/lib/api";
import { clearQueries } from "@/lib/query";
import { getSupabase, hasStoredSession } from "@/lib/supabase";
import type { Access, Permission } from "@/lib/types";

const MESSAGES: Record<string, string> = {
  invalid_credentials: "That email and password do not match. Check both, or reset your password.",
  email_not_confirmed: "Please confirm your email address first. We sent you a link when you registered.",
  weak_password: "Choose a stronger password: at least 8 characters, and not one that is commonly used.",
  same_password: "Choose a password that is different from your current one.",
  over_request_rate_limit: "Too many attempts. Please wait a few minutes and try again.",
  over_email_send_rate_limit: "Too many emails requested. Please wait a few minutes and try again.",
  mfa_verification_failed: "That code is not correct. Check your authenticator app and try again.",
};
export function authError(e: AuthError): ApiError {
  if (e.name === "AuthRetryableFetchError") return new ApiError(OFFLINE_ERROR, "OFFLINE");
  return new ApiError(
    MESSAGES[e.code ?? ""] ?? "We could not complete that. Please try again.",
    (e.code ?? "AUTH_ERROR").toUpperCase(),
  );
}

interface AuthState {
  status: "loading" | "guest" | "user";
  user: User | null;
  access: Access | null;
}
interface AuthApi extends AuthState {
  can: (p: Permission) => boolean;
  isStaff: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (v: { name: string; email: string; password: string }) => Promise<"signed_in" | "check_email">;
  signOut: (scope?: "local" | "others" | "global") => Promise<void>;
  refreshAccess: () => Promise<void>;
  ensureLoaded: () => Promise<SupabaseClient>;
}
const AuthContext = createContext<AuthApi | null>(null);
export const useAuth = () => {
  const v = useContext(AuthContext);
  if (!v) throw new Error("useAuth needs AuthProvider");
  return v;
};

export function AuthProvider({ children }: { children: ReactNode }) {
  // A transition lets a page that was built ahead of time finish becoming interactive before it updates.
  const [state, setNow] = useState<AuthState>({ status: "loading", user: null, access: null });
  const setState = useCallback((next: AuthState) => startTransition(() => setNow(next)), []);
  const started = useRef<Promise<SupabaseClient> | null>(null);
  const userId = useRef<string | null>(null);

  const apply = useCallback(
    async (session: Session | null) => {
      if (!session) {
        if (userId.current) clearQueries(["storefront"]); // nothing personal stays in memory after signing out
        userId.current = null;
        setState({ status: "guest", user: null, access: null });
        return;
      }
      if (userId.current !== session.user.id) {
        userId.current = session.user.id;
        clearQueries(["storefront"]);
      }
      const access = await rpc<Access>("my_access").catch(() => null);
      if (userId.current === session.user.id) setState({ status: "user", user: session.user, access });
    },
    [setState],
  );

  const ensureLoaded = useCallback(() => {
    started.current ??= getSupabase()
      .then(async (supabase) => {
        setTokenProvider(async () => (await supabase.auth.getSession()).data.session?.access_token ?? null);
        const { data } = await supabase.auth.getSession();
        await apply(data.session);
        // The SDK holds a lock while this callback runs, so the work is deferred.
        supabase.auth.onAuthStateChange((event, session) => {
          if (event !== "INITIAL_SESSION" && event !== "TOKEN_REFRESHED") setTimeout(() => void apply(session), 0);
        });
        return supabase;
      })
      .catch((e: unknown) => {
        started.current = null; // a weak signal must not block signing in until the page is reloaded
        throw e;
      });
    return started.current;
  }, [apply]);

  useEffect(() => {
    if (hasStoredSession()) ensureLoaded().catch(() => setState({ status: "guest", user: null, access: null }));
    else setState({ status: "guest", user: null, access: null });
  }, [ensureLoaded, setState]);

  const value = useMemo<AuthApi>(
    () => ({
      ...state,
      ensureLoaded,
      can: (p) => state.access?.permissions.includes(p) ?? false,
      isStaff: Boolean(state.access && state.access.role !== "customer"),
      async signIn(email, password) {
        const s = await ensureLoaded();
        const { data, error } = await s.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw authError(error);
        await apply(data.session);
      },
      async signUp({ name, email, password }) {
        const s = await ensureLoaded();
        const { data, error } = await s.auth.signUp({
          email: email.trim(),
          password,
          options: { data: { full_name: name.trim() }, emailRedirectTo: `${window.location.origin}/auth/callback` },
        });
        if (error) throw authError(error);
        if (!data.session) return "check_email";
        await apply(data.session);
        return "signed_in";
      },
      async signOut(scope = "local") {
        const s = await ensureLoaded();
        const { error } = await s.auth.signOut({ scope });
        if (error && scope !== "local") throw authError(error);
        if (scope !== "others") await apply(null);
      },
      async refreshAccess() {
        const s = await ensureLoaded();
        await apply((await s.auth.getSession()).data.session);
      },
    }),
    [state, ensureLoaded, apply],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
