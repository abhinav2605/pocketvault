import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./vault.css";
import App from "./App.tsx";
import { AccountBoundary } from "./Account.tsx";
import { registerSW } from "virtual:pwa-register";

registerSW({ immediate: true });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AccountBoundary>
      {(props) => <App key={props.account?.id ?? "preview"} {...props} />}
    </AccountBoundary>
  </StrictMode>,
);
