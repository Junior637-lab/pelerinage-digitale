(function () {
  "use strict";

  window.PELERINAGE_SUPABASE_CONFIG = Object.freeze({
    url: "https://ahlucuqusclmvizncdkn.supabase.co",
    publishableKey: "sb_publishable_S776xfaqXl8QGHzAofLrOQ_xLIKSg-n",
    // Optionnel : forcer l'URL de redirection après connexion Google/reset.
    // Laisse vide pour utiliser automatiquement l'URL ouverte (recommandé avec VS Code Live Server).
    // En production, tu peux mettre l'URL publique exacte, ex: "https://ton-site.fr/pop/".
    appUrl: window.location.hostname.toLowerCase() === "pelerinage"
      ? `${window.location.protocol}//localhost${window.location.port ? `:${window.location.port}` : ""}${window.location.pathname}`
      : ""
  });
})();
