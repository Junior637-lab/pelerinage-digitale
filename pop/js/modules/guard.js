(function (global) {
  "use strict";
  async function currentRole() {
    try {
      if (!global.PelerAuth || !global.PelerAuth.isAvailable()) return null;
      const sessionRes = await global.PelerAuth.getSession();
      const session = sessionRes && sessionRes.session ? sessionRes.session : sessionRes;
      const user = session && session.user ? session.user : (sessionRes && sessionRes.user ? sessionRes.user : null);
      if (!user) return null;
      const rows = await global.PelerDatabase.read("staff_profiles", {
        columns: "user_id,display_name,nom,prenom,phone,email,role,parish_id,status",
        filters: { user_id: user.id },
        limit: 1
      });
      const profile = rows && rows[0] ? rows[0] : null;
      if (!profile || profile.status !== "active") return { user, profile: null, role: null };
      return { user, profile, role: profile.role };
    } catch (_) {
      return null;
    }
  }
  async function requireAuth(options) {
    const info = await currentRole();
    if (!info || !info.user || !info.profile) {
      if (options && typeof options.onUnauthorized === "function") options.onUnauthorized();
      return false;
    }
    return info;
  }
  async function requireRole(role, options) {
    const info = await requireAuth(options);
    if (!info) return false;
    if (info.role !== role) {
      if (options && typeof options.onForbidden === "function") options.onForbidden(info);
      return false;
    }
    return info;
  }
  global.PelerGuard = Object.freeze({ currentRole, requireAuth, requireRole });
})(window);
