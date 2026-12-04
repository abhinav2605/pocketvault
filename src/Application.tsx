import { useState } from "react";
import { RefreshCw, X } from "lucide-react";
import { useRegisterSW } from "virtual:pwa-register/react";
import { Capacitor } from "@capacitor/core";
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

export default function Application() {
  return Capacitor.isNativePlatform() ? <VaultSession /> : <WebApplication />;
}
