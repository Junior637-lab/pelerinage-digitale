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

function friendlyDatabaseError(rawMessage: string, code: string, details: string): string | null {
  const combined = `${code} ${rawMessage} ${details}`.toLowerCase();

  if (code === "23505" || combined.includes("duplicate key value") || combined.includes("unique constraint")) {
    if (combined.includes("ceb_parish_id_nom_key") || combined.includes("ceb_")) {
      return "Une CEB portant ce nom existe déjà dans cette paroisse.";
    }
    if (combined.includes("pilgrimage_campaigns") || combined.includes("campaign")) {
      return "Une campagne existe déjà pour ce pèlerinage et cette édition.";
    }
    if (combined.includes("payment") || combined.includes("ref")) {
      return "Cette référence de paiement est déjà enregistrée.";
    }
    if (combined.includes("email") || combined.includes("users")) {
      return "Un compte utilise déjà cette adresse e-mail.";
    }
    if (combined.includes("pilgrim") || combined.includes("_code_")) {
      return "Ce code d’inscription est déjà utilisé.";
    }
    return "Cet enregistrement existe déjà.";
  }

  if (code === "23503" || combined.includes("foreign key constraint")) {
    return "Cette opération est impossible car cet élément est lié à d’autres données.";
  }

  if (code === "23502" || combined.includes("not-null constraint")) {
    return "Certains champs obligatoires sont manquants.";
  }

  if (code === "23514" || combined.includes("check constraint")) {
    return "Une ou plusieurs valeurs saisies ne respectent pas les règles attendues.";
  }

  if (code === "42501" || combined.includes("row-level security") || combined.includes("permission denied")) {
    return "Vous n’avez pas les droits nécessaires pour effectuer cette action.";
  }

  if (code === "22p02" || combined.includes("invalid input syntax")) {
    return "Le format d’une des valeurs saisies est invalide.";
  }

  if (code === "pgrst116") {
    return "L’élément demandé est introuvable.";
  }

  if (
    code === "pgrst202" ||
    code === "pgrst205" ||
    combined.includes("could not find the function") ||
    combined.includes("could not find the table")
  ) {
    return "Cette action est momentanément indisponible. Veuillez contacter l’administrateur.";
  }

  if (combined.includes("failed to fetch") || combined.includes("networkerror") || combined.includes("fetch failed")) {
    return "Connexion au serveur impossible. Vérifiez votre connexion Internet et réessayez.";
  }

  if (combined.includes("jwt expired") || combined.includes("invalid refresh token") || combined.includes("not authenticated")) {
    return "Votre session a expiré. Veuillez vous reconnecter.";
  }

  return null;
}

function looksTechnicalMessage(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes("constraint") ||
    lower.includes("duplicate key") ||
    lower.includes("violates ") ||
    lower.includes("relation \"") ||
    lower.includes("column \"") ||
    lower.includes("syntax error") ||
    lower.includes("pgrst") ||
    lower.includes("postgres") ||
    lower.includes("unexpected token") ||
    lower.includes("null value in column")
  );
}

export function getSupabaseErrorMessage(err: unknown, fallback: string): string {
  const code =
    typeof err === "object" && err !== null && "code" in err && typeof (err as { code?: unknown }).code === "string"
      ? (err as { code: string }).code
      : "";
  const message =
    err instanceof Error && err.message
      ? err.message
      : typeof err === "object" && err !== null && "message" in err && typeof (err as { message?: unknown }).message === "string"
        ? (err as { message: string }).message
        : "";
  const details =
    typeof err === "object" && err !== null && "details" in err && typeof (err as { details?: unknown }).details === "string"
      ? (err as { details: string }).details
      : "";

  const friendly = friendlyDatabaseError(message, code, details);
  if (friendly) return friendly;

  if (message && !looksTechnicalMessage(message)) return message;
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
