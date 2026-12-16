import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function hashCode(code: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code));
  return hex(new Uint8Array(digest));
}

function generateCode(): string {
  const random = crypto.getRandomValues(new Uint8Array(24));
  return `CEB-${hex(random).toUpperCase()}`;
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return json({ error: "Configuration serveur incomplète." }, 500);
  }

  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return json({ error: "Connexion requise." }, 401);

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: userData, error: userError } = await userClient.auth.getUser();
  const user = userData.user;
  if (userError || !user) return json({ error: "Session invalide ou expirée." }, 401);

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return json({ error: "Corps JSON invalide." }, 400);
  }
  if (!isObject(payload) || typeof payload.action !== "string") {
    return json({ error: "Action invalide." }, 400);
  }

  if (payload.action === "create" || payload.action === "renew") {
    const cebId = Number(payload.ceb_id);
    const maxUses = Number(payload.max_uses ?? 1);
    const expiresInDays = Number(payload.expires_in_days ?? 7);
    const assignmentRole = payload.assignment_role === "adjoint" ? "adjoint" : "principal";
    const targetEmail = typeof payload.target_email === "string"
      ? payload.target_email.trim().toLowerCase()
      : "";
    const targetUserId = typeof payload.target_user_id === "string" && /^[0-9a-f-]{36}$/i.test(payload.target_user_id)
      ? payload.target_user_id
      : null;
    const requestId = payload.request_id !== undefined && payload.request_id !== null
      ? Number(payload.request_id)
      : null;
    const renewedFromId = payload.action === "renew" && typeof payload.invitation_id === "string" && /^[0-9a-f-]{36}$/i.test(payload.invitation_id)
      ? payload.invitation_id
      : null;

    if (
      !Number.isInteger(cebId) || cebId <= 0 ||
      !Number.isInteger(maxUses) || maxUses < 1 || maxUses > 25 ||
      !Number.isInteger(expiresInDays) || expiresInDays < 1 || expiresInDays > 90 ||
      (targetUserId && maxUses !== 1) ||
      (targetEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) ||
      (payload.action === "renew" && !renewedFromId)
    ) {
      return json({ error: "Les paramètres de la clé d’accès sont invalides." }, 400);
    }

    const { data: profile, error: profileError } = await serviceClient
      .from("staff_profiles")
      .select("role,status")
      .eq("user_id", user.id)
      .maybeSingle();
    if (profileError) return json({ error: "Vérification du profil impossible." }, 500);
    if (profile?.role !== "admin" || profile.status !== "active") {
      return json({ error: "Seul un administrateur actif peut générer une clé d’accès." }, 403);
    }

    const code = generateCode();
    const codeHash = await hashCode(code);
    const expiresAt = new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000).toISOString();
    const { data: invitationId, error: inviteError } = await serviceClient.rpc("create_ceb_invitation", {
      p_ceb_id: cebId,
      p_code_hash: codeHash,
      p_target_email: targetEmail || null,
      p_assignment_role: assignmentRole,
      p_max_uses: maxUses,
      p_expires_at: expiresAt,
      p_created_by: user.id,
      p_target_user_id: targetUserId,
      p_request_id: requestId && Number.isInteger(requestId) ? requestId : null,
      p_renewed_from_id: renewedFromId,
    });
    if (inviteError) {
      return json({ error: inviteError.message || "Génération de la clé d’accès impossible." }, 400);
    }
    return json({ ok: true, invitation_id: invitationId, code, expires_at: expiresAt });
  }

  if (payload.action === "redeem") {
    if (!user.email) {
      return json({ error: "Adresse e-mail requise sur le compte." }, 403);
    }
    const since = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    const { count, error: rateLimitError } = await serviceClient
      .from("ceb_invitation_attempts")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .eq("succeeded", false)
      .gte("attempted_at", since);
    if (rateLimitError) return json({ error: "Vérification du code indisponible." }, 500);
    if ((count || 0) >= 5) {
      return json({ error: "Trop de tentatives. Réessayez dans quelques minutes." }, 429);
    }

    const code = typeof payload.code === "string" ? payload.code.trim().toUpperCase() : "";
    if (!/^CEB-[A-F0-9]{48}$/.test(code)) {
      const { error: attemptError } = await serviceClient
        .from("ceb_invitation_attempts")
        .insert({ user_id: user.id, succeeded: false });
      if (attemptError) return json({ error: "Enregistrement de la tentative impossible." }, 500);
      return json({ error: "Code d’invitation invalide, expiré ou déjà utilisé." }, 400);
    }

    const { data: cebId, error: redeemError } = await serviceClient.rpc("redeem_ceb_invitation", {
      p_code_hash: await hashCode(code),
      p_user_id: user.id,
      p_email: user.email,
    });
    if (redeemError) {
      const { error: attemptError } = await serviceClient
        .from("ceb_invitation_attempts")
        .insert({ user_id: user.id, succeeded: false });
      if (attemptError) return json({ error: "Enregistrement de la tentative impossible." }, 500);
      if (redeemError.code !== "P0001") {
        console.error("CEB invitation redemption failed", redeemError.code);
        return json({ error: "Une erreur serveur a empêché l’utilisation de l’invitation." }, 500);
      }
      return json({ error: "Code d’invitation invalide, expiré, réservé à un autre compte ou déjà utilisé." }, 400);
    }
    return json({ ok: true, ceb_id: cebId });
  }

  return json({ error: "Action non prise en charge." }, 400);
});
