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
  if (!authorization?.startsWith("Bearer ")) {
    return json({ error: "Connexion requise." }, 401);
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData?.user) {
    return json({ error: "Session invalide ou expirée." }, 401);
  }

  const { data: adminProfile } = await serviceClient
    .from("staff_profiles")
    .select("role, status")
    .eq("user_id", userData.user.id)
    .maybeSingle();

  if (adminProfile?.role !== "admin" || adminProfile?.status !== "active") {
    return json({ error: "Accès administrateur requis." }, 403);
  }

  let payload: Record<string, unknown>;
  try {
    payload = (await request.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "Corps JSON invalide." }, 400);
  }

  const targetUserId = typeof payload.user_id === "string" ? payload.user_id : "";
  const cebId = Number(payload.ceb_id || 0);
  if (!targetUserId) {
    return json({ error: "Identifiant du responsable requis." }, 400);
  }

  const { data: targetProfile } = await serviceClient
    .from("staff_profiles")
    .select("display_name, prenom, nom, email")
    .eq("user_id", targetUserId)
    .maybeSingle();

  const toEmail = String(targetProfile?.email || "").trim().toLowerCase();
  if (!toEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(toEmail)) {
    return json({ ok: true, sent: false, reason: "Adresse e-mail absente ou invalide." });
  }

  let cebName = "";
  if (cebId > 0) {
    const { data: cebRow } = await serviceClient
      .from("ceb")
      .select("nom")
      .eq("id", cebId)
      .maybeSingle();
    if (cebRow?.nom) cebName = String(cebRow.nom);
  }

  const fullName =
    targetProfile?.display_name ||
    [targetProfile?.prenom, targetProfile?.nom].filter(Boolean).join(" ") ||
    "Responsable de CEB";

  const subject = "Compte Responsable de CEB approuvé — Pèlerinages Digital";
  const textBody = cebName
    ? `Bonjour ${fullName},\n\nVotre demande de compte Responsable de la CEB "${cebName}" sur la plateforme Pèlerinages Digital a été approuvée par l'administrateur.\n\nVous pouvez dès maintenant vous connecter avec votre adresse e-mail et votre mot de passe pour gérer les pèlerins et paiements de votre CEB.\n\nFraternellement,\nL'équipe Pèlerinages Digital`
    : `Bonjour ${fullName},\n\nVotre compte Responsable de CEB sur la plateforme Pèlerinages Digital a été approuvé par l'administrateur.\n\nVous pouvez dès maintenant vous connecter pour accéder à votre tableau de bord.\n\nFraternellement,\nL'équipe Pèlerinages Digital`;

  const resendApiKey = Deno.env.get("RESEND_API_KEY");
  const emailFrom = Deno.env.get("EMAIL_FROM") || "Pèlerinages Digital <onboarding@resend.dev>";

  let sent = false;
  let detail = "Clé d’envoi e-mail (RESEND_API_KEY) non configurée.";

  if (resendApiKey) {
    const resp = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: emailFrom,
        to: [toEmail],
        subject,
        text: textBody,
      }),
    });
    if (resp.ok) {
      sent = true;
      detail = `E-mail envoyé à ${toEmail}`;
    } else {
      detail = `Erreur service e-mail (${resp.status})`;
    }
  }

  await serviceClient.from("audit_events").insert({
    actor_id: userData.user.id,
    entity_type: "email_notification",
    entity_id: targetUserId,
    action: sent ? "email_sent" : "email_skipped",
    after_data: { to: toEmail, sent, detail },
  });

  return json({ ok: true, sent, to: toEmail, subject, body: textBody, reason: sent ? undefined : detail });
});
