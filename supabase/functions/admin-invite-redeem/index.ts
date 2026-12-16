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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return json({ error: "Configuration serveur incomplète." }, 500);
  }

  const authHeader = req.headers.get("Authorization") || "";
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const adminClient = createClient(supabaseUrl, serviceRoleKey);

  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData?.user) return json({ error: "Connexion requise." }, 401);
  const user = userData.user;

  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return json({ error: "Corps JSON invalide." }, 400);
  }
  if (!isObject(payload) || payload.bootstrap_google !== true) {
    return json({ error: "Cette fonction accepte uniquement la création initiale par Google." }, 400);
  }

  const nom = typeof payload.nom === "string" ? payload.nom.trim() : "";
  const prenom = typeof payload.prenom === "string" ? payload.prenom.trim() : "";
  const phone = typeof payload.phone === "string" ? payload.phone.trim() : "";
  const displayName = typeof payload.display_name === "string" && payload.display_name.trim()
    ? payload.display_name.trim()
    : `${prenom} ${nom}`.trim() || user.email || "Administrateur";

  const { data: profile, error: profileError } = await adminClient
    .from("staff_profiles")
    .select("user_id, role, status")
    .eq("user_id", user.id)
    .maybeSingle();
  if (profileError) return json({ error: "Vérification du profil impossible." }, 500);
  if (profile?.role === "admin" && profile?.status === "active") {
    return json({ ok: true, role: "admin", message: "Compte déjà administrateur." });
  }

  const allowedEmail = (Deno.env.get("INITIAL_ADMIN_GOOGLE_EMAIL") || "").trim().toLowerCase();
  if (!allowedEmail) return json({ error: "L'adresse Google du premier administrateur n'est pas configurée côté serveur." }, 503);

  const providers = Array.isArray(user.app_metadata?.providers) ? user.app_metadata.providers : [];
  const identities = user.identities || [];
  const hasGoogleIdentity = user.app_metadata?.provider === "google"
    || providers.includes("google")
    || identities.some((identity) => identity.provider === "google");
  if (!hasGoogleIdentity || !user.email_confirmed_at) {
    return json({ error: "Utilisez un compte Google avec une adresse e-mail vérifiée." }, 403);
  }
  if ((user.email || "").trim().toLowerCase() !== allowedEmail) {
    return json({ error: "Cette adresse Google n'est pas autorisée à créer le premier administrateur." }, 403);
  }

  const { error: bootstrapError } = await adminClient.rpc("claim_first_admin", {
    p_user_id: user.id,
    p_display_name: displayName,
    p_nom: nom || null,
    p_prenom: prenom || null,
    p_phone: phone || null,
  });
  if (bootstrapError) {
    const alreadyConfigured = (bootstrapError.message || "").includes("déjà configuré");
    return json({
      error: alreadyConfigured
        ? "Le premier administrateur est déjà configuré."
        : "Configuration du premier administrateur impossible. Vérifiez que la migration sécurisée est appliquée.",
    }, alreadyConfigured ? 409 : 500);
  }
  return json({ ok: true, role: "admin", bootstrap: true });
});
