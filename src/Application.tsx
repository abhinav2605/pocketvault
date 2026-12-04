import { useEffect, useState } from "react";
import { RefreshCw, X } from "lucide-react";
import { useRegisterSW } from "virtual:pwa-register/react";
import { Capacitor } from "@capacitor/core";
import type { PluginListenerHandle } from "@capacitor/core";
import App from "./App.tsx";
import { AccountBoundary } from "./Account.tsx";

function VaultSession() {
  return (
    <AccountBoundary>
      {(props) => <App key={props.account?.id ?? "preview"} {...props} />}
    </AccountBoundary>
  );
}

function WebApplication() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({ immediate: true });
  const [reloadError, setReloadError] = useState(false);

  return (
    <>
      <VaultSession />
      {needRefresh && (
        <section className="app-update" aria-label="Application update">
          <div className="app-update-copy" role="status">
            <strong>Update available</strong>
            <p>
              {reloadError
                ? "The update could not be applied. Check your connection and retry."
                : "Reload to apply it. Unsaved changes will be discarded."}
            </p>
          </div>
          <button
            className="button primary"
            onClick={() => {
              setReloadError(false);
              void updateServiceWorker(true).catch(() => setReloadError(true));
            }}
          >
            <RefreshCw size={15} />
            Reload app
          </button>
          <button
            className="icon-button"
            aria-label="Dismiss update notice"
            onClick={() => setNeedRefresh(false)}
          >
            <X size={17} />
          </button>
        </section>
      )}
    </>
  );
}

function NativeApplication() {
  const [cleanupFailed, setCleanupFailed] = useState(false);
  useEffect(() => {
    let active = true;
    let listener: PluginListenerHandle | undefined;
    async function registerCleanup() {
      const [{ App: Lifecycle }, { Filesystem }] = await Promise.all([
        import("@capacitor/app"),
        import("@capacitor/filesystem"),
      ]);
      if (!active) return;
      const registered = await Lifecycle.addListener(
        "appRestoredResult",
        (result) => {
          if (result.pluginId !== "Camera" || result.methodName !== "takePhoto")
            return;
          const uri: unknown = result.data?.uri;
          if (typeof uri !== "string") return;
          void Filesystem.deleteFile({ path: uri }).catch(() => {
            if (active) setCleanupFailed(true);
          });
        },
      );
      if (!active) {
        await registered.remove();
        return;
      }
      listener = registered;
    }
    void registerCleanup().catch(() => {
      if (active) setCleanupFailed(true);
    });
    return () => {
      active = false;
      void listener?.remove();
    };
  }, []);
  return (
    <>
      <VaultSession />
      {cleanupFailed && (
        <p className="cloud-warning native-camera-warning" role="alert">
          Camera recovery cleanup is unavailable. Clear the app cache and
          restart before scanning real cards. Manual entry remains available.
        </p>
      )}
    </>
  );
}

export default function Application() {
  return Capacitor.isNativePlatform() ? (
    <NativeApplication />
  ) : (
    <WebApplication />
  );
}
