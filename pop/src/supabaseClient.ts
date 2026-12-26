import { createClient } from "@supabase/supabase-js";
import "../js/config/supabase-config.js";

const config = window.PELERINAGE_SUPABASE_CONFIG;

export const supabaseClient =
  config?.url && config.publishableKey
    ? createClient(config.url, config.publishableKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      })
    : null;

export function getSupabaseErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  if (
    typeof err === "object" &&
    err !== null &&
    "message" in err &&
    typeof (err as { message?: unknown }).message === "string"
  ) {
    const msg = (err as { message: string }).message;
    const details =
      "details" in err && typeof (err as { details?: unknown }).details === "string"
        ? (err as { details: string }).details
        : "";
    return details ? `${msg} (${details})` : msg;
  }
  return fallback;
}

export async function ensureCebForParish(
  parishId: number,
  rawName: string,
  knownCebs: Array<{ id: number; nom: string }> = [],
): Promise<{ id: number; nom: string }> {
  const nom = rawName.trim().replace(/\s+/g, " ");
  if (nom.length < 2) {
    throw new Error("Saisissez le nom de votre CEB (au moins 2 caractères).");
  }
  const normalized = nom.toLocaleLowerCase("fr-FR");
  const matched = knownCebs.find(
    (c) => c.nom.trim().replace(/\s+/g, " ").toLocaleLowerCase("fr-FR") === normalized,
  );
  if (matched) return { id: matched.id, nom: matched.nom };

  if (!supabaseClient) {
    throw new Error("Supabase n’est pas configuré.");
  }

  const { data: existingRows } = await supabaseClient
    .from("ceb")
    .select("id,nom")
    .eq("parish_id", parishId)
    .eq("is_active", true);
  const remoteMatch = (existingRows || []).find(
    (c) => String(c.nom || "").trim().replace(/\s+/g, " ").toLocaleLowerCase("fr-FR") === normalized,
  );
  if (remoteMatch) return { id: Number(remoteMatch.id), nom: String(remoteMatch.nom) };

  const { data: created, error } = await supabaseClient.rpc("ensure_ceb", {
    p_parish_id: parishId,
    p_nom: nom,
  });
  if (error) {
    const code = (error as { code?: string }).code || "";
    const msg = error.message || "";
    if (code === "PGRST202" || msg.includes("ensure_ceb")) {
      throw new Error(
        `La CEB « ${nom} » n’existe pas encore dans cette paroisse. Exécutez la mise à jour SQL (fonction ensure_ceb) sur Supabase ou demandez à l’administrateur de l’ajouter.`,
      );
    }
    throw error;
  }
  const row = Array.isArray(created) ? created[0] : created;
  if (!row?.id) {
    throw new Error("Impossible d’enregistrer votre CEB. Veuillez réessayer.");
  }
  return { id: Number(row.id), nom: String(row.nom || nom) };
}
