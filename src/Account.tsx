import { useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import type { User } from "@supabase/supabase-js";
import { Capacitor } from "@capacitor/core";
import {
  ArrowLeft,
  ArrowRight,
  Cloud,
  LockKeyhole,
  Wallet,
} from "lucide-react";
import { cloudConfigurationError, supabase } from "./supabase";

export type AccountProps = {
  account: User | null;
  onSignIn: () => void;
  onSignOut: () => void;
};

type View = "login" | "signup" | "forgot" | "password" | null;

export function AccountBoundary({
  children,
}: {
  children: (props: AccountProps) => ReactNode;
}) {
  const [account, setAccount] = useState<User | null>(null);
  const [loading, setLoading] = useState(!!supabase);
  const [view, setView] = useState<View>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    supabase.auth
      .getSession()
      .then(({ data, error: sessionError }) => {
        if (!active) return;
        if (sessionError)
          setError("Your sign-in could not be restored. Please sign in again.");
        setAccount(data.session?.user ?? null);
        setLoading(false);
      })
      .catch(() => {
        if (active) {
          setError("Unable to restore sign-in. Please check your connection.");
          setLoading(false);
        }
      });
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      setAccount(session?.user ?? null);
      setLoading(false);
      if (event === "PASSWORD_RECOVERY") {
        setView("password");
        setPassword("");
        setConfirmation("");
      } else if (event === "SIGNED_OUT") {
        setView(null);
        setPassword("");
        setConfirmation("");
      }
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  function navigate(next: View) {
    setView(next);
    setError("");
    setMessage("");
    setPassword("");
    setConfirmation("");
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setMessage("");
    if (!supabase) {
      setError(cloudConfigurationError ?? "Cloud is not configured.");
      return;
    }
    if (
      (view === "signup" || view === "password") &&
      password !== confirmation
    ) {
      setError("The account passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      const redirectTo = Capacitor.isNativePlatform()
        ? new URL(
            import.meta.env.VITE_PUBLIC_APP_URL?.trim() ||
              "https://pocketvault-tan.vercel.app",
          ).origin
        : window.location.origin;
      if (view === "forgot") {
        const { error: authError } = await supabase.auth.resetPasswordForEmail(
          email.trim(),
          { redirectTo },
        );
        if (authError) throw authError;
        setMessage(
          "If this account exists, a reset link will be sent. Check your email.",
        );
      } else if (view === "password") {
        const { error: authError } = await supabase.auth.updateUser({
          password,
        });
        if (authError) throw authError;
        navigate(null);
      } else if (view === "signup") {
        const { data, error: authError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { emailRedirectTo: redirectTo },
        });
        if (authError) throw authError;
        if (data.session) {
          setAccount(data.session.user);
          navigate(null);
        } else {
          setPassword("");
          setConfirmation("");
          setMessage(
            "Check your email to confirm your account, then sign in. Existing accounts can use Sign in or password reset.",
          );
        }
      } else {
        const { data, error: authError } =
          await supabase.auth.signInWithPassword({
            email: email.trim(),
            password,
          });
        if (authError) throw authError;
        setAccount(data.user);
        navigate(null);
      }
    } catch {
      setError(
        "Unable to complete sign-in. Check your details, connection, and confirmation email, then retry. Requests may be rate-limited.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    if (!supabase) return;
    const { error: signOutError } = await supabase.auth.signOut({
      scope: "local",
    });
    if (signOutError) {
      setError("Sign-out was not confirmed. Lock your vault and retry.");
      setView("login");
    } else {
      setAccount(null);
      navigate(null);
    }
  }

  if (loading)
    return (
      <main className="account-screen">
        <div className="account-content" role="status">
          <Cloud size={30} />
          <h1>Checking sign-in...</h1>
        </div>
      </main>
    );
  if (!view)
    return children({
      account,
      onSignIn: () => navigate("login"),
      onSignOut: () => void signOut(),
    });

  const title =
    view === "signup"
      ? "Your cards. Everywhere."
      : view === "forgot"
        ? "Reset account password"
        : view === "password"
          ? "A fresh account password"
          : "Welcome to your vault.";
  return (
    <main className="account-screen">
      <div className="brand">
        <span className="brand-icon">
          <Wallet size={23} />
        </span>
        <span>
          pocket<span className="brand-light">vault</span>.
        </span>
      </div>
      <section className="account-content">
        <div className="dialog-symbol">
          <Cloud size={26} />
        </div>
        <h1>{title}</h1>
        <p className="muted">
          {view === "forgot" || view === "password"
            ? "Account recovery does not reset or recover your vault master password."
            : "Sign in to your encrypted cloud vault. Your separate master password unlocks card details only on your device."}
        </p>
        {cloudConfigurationError ? (
          <div className="form-error" role="alert">
            {cloudConfigurationError}
          </div>
        ) : (
          <>
            {(view === "login" || view === "signup") && (
              <div className="account-tabs">
                <button
                  type="button"
                  aria-pressed={view === "login"}
                  disabled={busy}
                  onClick={() => navigate("login")}
                >
                  Sign in
                </button>
                <button
                  type="button"
                  aria-pressed={view === "signup"}
                  disabled={busy}
                  onClick={() => navigate("signup")}
                >
                  Create account
                </button>
              </div>
            )}
            <form className="form-stack" onSubmit={submit}>
              {view !== "password" && (
                <label>
                  Email address
                  <input
                    type="email"
                    autoComplete="email"
                    required
                    maxLength={254}
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    disabled={busy}
                  />
                </label>
              )}
              {view !== "forgot" && (
                <label>
                  {view === "login"
                    ? "Account password"
                    : "New account password"}
                  <input
                    type="password"
                    autoComplete={
                      view === "login" ? "current-password" : "new-password"
                    }
                    required
                    minLength={view === "login" ? 1 : 12}
                    maxLength={256}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    disabled={busy}
                  />
                </label>
              )}
              {(view === "signup" || view === "password") && (
                <label>
                  Confirm account password
                  <input
                    type="password"
                    autoComplete="new-password"
                    required
                    value={confirmation}
                    onChange={(event) => setConfirmation(event.target.value)}
                    disabled={busy}
                  />
                </label>
              )}
              {error && (
                <p className="form-error" role="alert">
                  {error}
                </p>
              )}
              {message && (
                <p className="account-message" role="status">
                  {message}
                </p>
              )}
              <button className="button primary full" disabled={busy}>
                {busy
                  ? "Please wait..."
                  : view === "signup"
                    ? "Create account"
                    : view === "forgot"
                      ? "Send reset link"
                      : view === "password"
                        ? "Update account password"
                        : "Sign in"}
                <ArrowRight size={16} />
              </button>
            </form>
            {view === "login" && (
              <button
                className="text-button account-link"
                disabled={busy}
                onClick={() => navigate("forgot")}
              >
                Forgot account password?
              </button>
            )}
          </>
        )}
        {view === "password" ? (
          <button
            className="text-button account-link"
            disabled={busy}
            onClick={() => void signOut()}
          >
            Cancel reset and sign out
          </button>
        ) : (
          <button
            className="text-button account-link"
            disabled={busy}
            onClick={() => navigate(null)}
          >
            <ArrowLeft size={15} />
            {account ? "Back to vault" : "Back to preview"}
          </button>
        )}
        <p className="account-security">
          <LockKeyhole size={13} />
          Never reuse your account password as your vault master password.
        </p>
      </section>
    </main>
  );
}
