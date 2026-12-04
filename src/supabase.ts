import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL?.trim() ?? "";
const publishableKey =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ?? "";

function configurationError(): string | null {
  if (
    !url ||
    !publishableKey ||
    url.includes("YOUR_PROJECT") ||
    publishableKey.includes("YOUR_PUBLISHABLE_KEY")
  ) {
    return "Cloud storage is not configured. Complete the Supabase steps in CLOUD_SETUP.md and rebuild the app.";
  }
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url)) {
    return "Use your project's HTTPS supabase.co URL. Custom domains require a matching content-security policy.";
  }
  if (publishableKey.startsWith("sb_publishable_")) return null;
  try {
    const payload = JSON.parse(
      atob(publishableKey.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")),
    );
    if (payload.role === "anon") return null;
  } catch {
    return "Use a valid Supabase publishable key or legacy anon key, never a secret or service-role key.";
  }
  return "Use only a Supabase publishable key or legacy anon key, never a secret or service-role key.";
}

export const cloudConfigurationError = configurationError();
export const supabaseProjectUrl = url;
export const supabase = cloudConfigurationError
  ? null
  : createClient(url, publishableKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
      global: {
        fetch: (input, options) => {
          const deadline = AbortSignal.timeout(15_000);
          return fetch(input, {
            ...options,
            signal: options?.signal
              ? AbortSignal.any([options.signal, deadline])
              : deadline,
          });
        },
      },
    });
