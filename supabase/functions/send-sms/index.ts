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

function formatSenegalE164(raw: string): string | null {
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("00221")) digits = digits.slice(5);
  else if (digits.startsWith("221") && digits.length === 12) digits = digits.slice(3);
  if (/^(7[05678]|3[03])\d{7}$/.test(digits)) {
    return `+221${digits}`;
  }
  if (raw.trim().startsWith("+") && digits.length >= 9) {
    return `+${digits}`;
  }
  return null;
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
    .select("display_name, prenom, nom, phone")
    .eq("user_id", targetUserId)
    .maybeSingle();

  const rawPhone = String(targetProfile?.phone || "");
  const toPhone = formatSenegalE164(rawPhone);
  if (!toPhone) {
    return json({ ok: true, sent: false, reason: "Numéro de téléphone absent ou invalide." });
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
    "Responsable";

  const message = cebName
    ? `Bonjour ${fullName}, votre compte Responsable de la CEB ${cebName} sur Pelerinages Digital a ete approuve. Vous pouvez maintenant vous connecter.`
    : `Bonjour ${fullName}, votre compte Responsable de CEB sur Pelerinages Digital a ete approuve. Vous pouvez maintenant vous connecter.`;

  // 1. Twilio (si configuré dans les secrets Supabase)
  const twilioSid = Deno.env.get("TWILIO_ACCOUNT_SID");
  const twilioToken = Deno.env.get("TWILIO_AUTH_TOKEN");
  const twilioFrom = Deno.env.get("TWILIO_FROM_NUMBER");

  // 2. Ou Webhook SMS personnalisé (ex: passerelle Orange SMS / API locale)
  const smsWebhookUrl = Deno.env.get("SMS_WEBHOOK_URL");
  const smsApiKey = Deno.env.get("SMS_API_KEY") || "";

  let sent = false;
  let provider = "none";
  let detail = "Fournisseur SMS non configuré.";

  if (twilioSid && twilioToken && twilioFrom) {
    provider = "twilio";
    const form = new URLSearchParams({
      To: toPhone,
      From: twilioFrom,
      Body: message,
    });
    const resp = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${twilioSid}/Messages.json`,
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${btoa(`${twilioSid}:${twilioToken}`)}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: form.toString(),
      },
    );
    if (resp.ok) {
      sent = true;
      detail = `SMS envoyé à ${toPhone}`;
    } else {
      detail = `Erreur Twilio (${resp.status})`;
    }
  } else if (smsWebhookUrl) {
    provider = "webhook";
    const resp = await fetch(smsWebhookUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(smsApiKey ? { Authorization: `Bearer ${smsApiKey}` } : {}),
      },
      body: JSON.stringify({ to: toPhone, message, user_id: targetUserId, ceb_id: cebId }),
    });
    if (resp.ok) {
      sent = true;
      detail = `SMS envoyé à ${toPhone}`;
    } else {
      detail = `Erreur passerelle SMS (${resp.status})`;
    }
  }

  await serviceClient.from("audit_events").insert({
    actor_id: userData.user.id,
    entity_type: "sms_notification",
    entity_id: targetUserId,
    action: sent ? "sms_sent" : "sms_skipped",
    after_data: { to: toPhone, provider, sent, detail },
  });

  return json({ ok: true, sent, to: toPhone, provider, reason: sent ? undefined : detail });
});
