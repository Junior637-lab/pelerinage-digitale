(function (global) {
  "use strict";

  const getAuth = () => {
    if (!global.PelerSupabase || !global.PelerSupabase.isAvailable()) {
      throw new Error("Supabase Auth est indisponible. Mode hors ligne disponible.");
    }
    return global.PelerSupabase.client.auth;
  };

  const authService = {
    isAvailable() {
      return global.PelerSupabase.isAvailable();
    },

    signUp(email, password, metadata) {
      return global.PelerSupabase.runRequest(() => getAuth().signUp({
        email,
        password,
        options: metadata ? { data: metadata } : undefined
      }));
    },

    signIn(email, password) {
      return global.PelerSupabase.runRequest(() => getAuth().signInWithPassword({ email, password }));
    },

    signInWithGoogle(redirectTo) {
      const options = { scopes: "email profile", queryParams: { prompt: "select_account" } };
      if (redirectTo) options.redirectTo = redirectTo;
      return global.PelerSupabase.runRequest(() => getAuth().signInWithOAuth({
        provider: "google",
        options
      }));
    },

    rpc(name, params) {
      if (!name || typeof name !== "string") throw new Error("Nom de fonction RPC requis.");
      return global.PelerSupabase.runRequest(() => global.PelerSupabase.client.rpc(name, params || {}));
    },

    signOut() {
      return global.PelerSupabase.runRequest(() => getAuth().signOut());
    },

    resetPassword(email, redirectTo) {
      return global.PelerSupabase.runRequest(() => getAuth().resetPasswordForEmail(email, redirectTo ? { redirectTo } : undefined));
    },

    updatePassword(password) {
      return global.PelerSupabase.runRequest(() => getAuth().updateUser({ password }));
    },

    getSession() {
      return global.PelerSupabase.runRequest(() => getAuth().getSession());
    },

    getUser() {
      return global.PelerSupabase.runRequest(() => getAuth().getUser());
    },

    onAuthStateChange(callback) {
      if (!this.isAvailable()) return null;
      return getAuth().onAuthStateChange(callback);
    },

    async requireSession() {
      const result = await this.getSession();
      if (!result || !result.session) throw new Error("Connexion requise.");
      return result.session;
    }
  };

  global.PelerAuth = Object.freeze(authService);
})(window);
