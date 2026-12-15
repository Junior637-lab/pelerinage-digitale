import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Élément #root introuvable.");
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

const isAppEntry = location.pathname.endsWith("/") || location.pathname.endsWith("/index.html");
if (import.meta.env.PROD && "serviceWorker" in navigator && /^https?:$/.test(location.protocol) && isAppEntry) {
  navigator.serviceWorker.register(new URL("./sw.js", location.href)).catch((error: unknown) => {
    console.error("Impossible d’enregistrer le service worker.", error);
  });
}
