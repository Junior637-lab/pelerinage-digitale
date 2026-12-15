(function (global) {
  "use strict";

  function createClient() {
    const config = global.PELERINAGE_SUPABASE_CONFIG;
    if (!config || !config.url || !config.publishableKey) return null;
    if (!global.supabase || typeof global.supabase.createClient !== "function") return null;
    return global.supabase.createClient(config.url, config.publishableKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
      }
    });
  }

  function normalizeError(error) {
    if (!error) return new Error("Erreur Supabase inconnue.");
    if (error instanceof Error) return error;
    return new Error(error.message || error.error_description || "Erreur Supabase.");
  }

  async function runRequest(operation) {
    try {
      if (!client) {
        throw new Error(global.supabase
          ? "Configuration Supabase manquante."
          : "La bibliothèque @supabase/supabase-js n’est pas chargée. Mode hors ligne disponible.");
      }
      const result = await operation();
      if (result && result.error) throw normalizeError(result.error);
      return result && Object.prototype.hasOwnProperty.call(result, "data")
        ? result.data
        : result;
    } catch (error) {
      throw normalizeError(error);
    }
  }

  const client = createClient();
  global.PelerSupabase = Object.freeze({
    client,
    isAvailable: () => !!client,
    runRequest,
    normalizeError
  });
})(window);
