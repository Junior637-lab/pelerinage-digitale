(function (global) {
  "use strict";

  async function requireSessionOrRedirect() {
    try {
      if (!global.PelerAuth || !global.PelerAuth.isAvailable()) return false;
      const res = await global.PelerAuth.getSession();
      const session = res && res.session ? res.session : (res && res.user ? res : null);
      if (session && (session.user || session.access_token)) return true;
    } catch (_) {}
    if (typeof global.nav_ === "function") global.nav_("login");
    return false;
  }

  global.PelerAuthPage = Object.freeze({
    protectPage: async function protectPage(options) {
      const ok = await requireSessionOrRedirect();
      if (!ok && options && typeof options.onUnauthorized === "function") options.onUnauthorized();
      return ok;
    }
  });
})(window);
