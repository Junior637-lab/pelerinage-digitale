import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { Session, User } from "@supabase/supabase-js";
import {
  DEFAULT_META,
  PILGRIMAGES,
  type AccountProfile,
  type LocalMeta,
  type PaymentDeclaration,
  type PaymentNumber,
  type PaymentRecord,
  type PilgrimRecord,
  type PilgrimageCampaign,
  type UserRole,
} from "./domain";
import { readDemoMode, readMeta, readPilgrims, writeDemoMode, writeMeta, writePilgrims } from "./storage";
import { supabaseClient } from "./supabaseClient";

interface ProfileRow {
  user_id: string;
  display_name: string | null;
  nom: string | null;
  prenom: string | null;
  phone: string | null;
  email: string | null;
  role: UserRole;
  parish_id: number | null;
  status: string;
}

export interface StaffProfile {
  user_id: string;
  display_name: string | null;
  nom: string | null;
  prenom: string | null;
  phone: string | null;
  email: string | null;
  role: UserRole;
  parish_id: number | null;
  status: "active" | "pending" | "disabled";
}

interface AppContextValue {
  client: typeof supabaseClient;
  user: AccountProfile | null;
  publishedEdition: { pel: PilgrimRecord["pel"]; ed: number } | null;
  campaigns: PilgrimageCampaign[];
  activeCampaign: PilgrimageCampaign | null;
  reloadCampaigns: () => Promise<void>;
  authLoading: boolean;
  authMessage: string;
  passwordRecoveryMode: boolean;
  publicConfigMessage: string;
  records: PilgrimRecord[];
  meta: LocalMeta;
  demoMode: boolean;
  setRecords: (updater: (current: PilgrimRecord[]) => PilgrimRecord[]) => void;
  setMeta: (updater: (current: LocalMeta) => LocalMeta) => void;
  setAuthMessage: (message: string) => void;
  reloadPublicConfig: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<AccountProfile>;
  requestPasswordReset: (email: string) => Promise<void>;
  updatePassword: (password: string) => Promise<void>;
  startGoogle: (intent?: "login" | "pelerin" | "admin") => Promise<void>;
  signUpPilgrim: (values: {
    prenom: string;
    nom: string;
    email: string;
    phone: string;
    password: string;
  }) => Promise<string>;
  signUpAdmin: (values: {
    prenom: string;
    nom: string;
    email: string;
    phone: string;
    password: string;
  }) => Promise<string>;
  signUpResponsable: (values: {
    prenom: string;
    nom: string;
    email: string;
    phone: string;
    password: string;
    parishId: number | null;
    cebId: number | null;
    cebName?: string;
    motif: string;
  }) => Promise<string>;
  refreshSessionProfile: () => Promise<AccountProfile | null>;
  updateMyProfile: (values: { prenom: string; nom: string; phone: string }) => Promise<void>;
  listStaffProfiles: () => Promise<StaffProfile[]>;
  updateStaffProfile: (userId: string, role: UserRole, parishId: number | null, status: StaffProfile["status"]) => Promise<void>;
  signOut: () => Promise<void>;
  syncMyRecords: () => Promise<number>;
  syncFromSupabase: () => Promise<{ added: number; updated: number; payments: number }>;
  syncToSupabase: () => Promise<{ registrations: number; payments: number }>;
  enableDemoMode: () => void;
  disableDemoMode: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

function authErrorMessage(error: unknown): string {
  const raw =
    error instanceof Error ? error.message : "Une erreur d’authentification est survenue.";
  const message = raw.toLowerCase();
  if (message.includes("invalid login credentials")) return "E-mail ou mot de passe incorrect.";
  if (message.includes("email not confirmed")) return "Confirmez votre adresse e-mail avant de vous connecter.";
  if (message.includes("provider is not enabled")) return "La connexion Google n’est pas activée dans Supabase. Activez le fournisseur Google dans Authentication → Providers.";
  if (message.includes("redirect url not allowed") || message.includes("redirect_to is not allowed")) return "L’adresse de retour après Google n’est pas autorisée dans Supabase. Ajoutez l’URL de connexion indiquée dans AUTH_GOOGLE_SETUP.md.";
  if (message.includes("user already registered")) return "Un compte existe déjà avec cette adresse e-mail.";
  if (message.includes("signups not allowed")) return "La création de comptes e-mail est désactivée dans Supabase.";
  return raw;
}

async function edgeFunctionErrorMessage(error: unknown): Promise<string | null> {
  if (typeof error !== "object" || error === null || !("context" in error)) return null;
  const response = error.context;
  if (!(response instanceof Response)) return null;

  try {
    const body: unknown = await response.clone().json();
    if (
      typeof body === "object" &&
      body !== null &&
      "error" in body &&
      typeof body.error === "string"
    ) {
      return body.error;
    }
  } catch {
    return null;
  }
  return null;
}

function profileAccount(user: User, profile: ProfileRow): AccountProfile {
  return {
    id: user.id,
    nom:
      profile.display_name ||
      [profile.prenom, profile.nom].filter(Boolean).join(" ") ||
      user.email ||
      "Utilisateur",
    role: profile.role,
    status: (profile.status as AccountProfile["status"]) || "active",
    par: profile.parish_id,
    cebIds: [],
    cebNames: [],
    email: user.email || profile.email || "",
    phone: profile.phone || "",
    prenom: profile.prenom || "",
    nomFamille: profile.nom || "",
  };
}

async function getProfile(user: User): Promise<ProfileRow | null> {
  if (!supabaseClient) throw new Error("Supabase n’est pas configuré.");
  const { data, error } = await supabaseClient
    .from("staff_profiles")
    .select("user_id,display_name,nom,prenom,phone,email,role,parish_id,status")
    .eq("user_id", user.id)
    .maybeSingle();
  if (error) throw error;
  return data as ProfileRow | null;
}

async function ensurePilgrimProfile(user: User): Promise<void> {
  if (!supabaseClient) throw new Error("Supabase n’est pas configuré.");
  const metadata = user.user_metadata || {};
  const { error } = await supabaseClient.rpc("ensure_pelerin_profile", {
    p_nom: metadata.nom || null,
    p_prenom: metadata.prenom || null,
    p_phone: metadata.phone || null,
    p_display_name:
      metadata.display_name || metadata.full_name || metadata.name || user.email || null,
  });
  if (error) throw error;
}

function toSupabaseRecord(record: PilgrimRecord) {
  return {
    code: record.code,
    user_id: record.uid || null,
    pel: record.pel,
    ed: record.ed,
    campaign_id: record.campaignId || null,
    nom: record.nom,
    prenom: record.prenom,
    sexe: record.sexe || "",
    dob: record.dob,
    tel: record.tel,
    wa: record.wa || "",
    loc: record.loc || "",
    email: record.email || "",
    parish_id: Number(record.par) || 0,
    ceb: record.ceb || "",
    ceb_id: record.cebId || null,
    groupe: record.groupe || "",
    transport: record.transport,
    heb: Boolean(record.heb),
    repas: Boolean(record.repas),
    mob: Boolean(record.mob),
    enf: Boolean(record.enf),
    allerg: record.allerg || "",
    trait: record.trait || "",
    cu: record.cu || "",
    culien: record.culien || "",
    cutel: record.cutel || "",
    cu2: record.cu2 || "",
    piece: record.piece || "",
    piecen: record.piecen || "",
    geo: record.geo || null,
    tut: record.tut || null,
    photo: record.photo || null,
    paiement: record.paiement || "especes",
    dpay: record.dpay || null,
    statut: record.statut,
    motif: record.motif || "",
    created_at: record.at,
  };
}

export function fromSupabaseRecord(row: Record<string, unknown>): PilgrimRecord | null {
  if (
    typeof row.code !== "string" ||
    typeof row.nom !== "string" ||
    typeof row.prenom !== "string" ||
    typeof row.dob !== "string"
  ) {
    return null;
  }
  const pel = typeof row.pel === "string" && row.pel in PILGRIMAGES
    ? (row.pel as PilgrimRecord["pel"])
    : "POPENGUINE";
  const statuses = [
    "brouillon", "soumis", "a_corriger", "verifie_ceb", "valide",
    "refuse", "annule", "en_attente", "validee", "annulee",
  ] as const;
  const status = statuses.includes(row.statut as typeof statuses[number])
    ? row.statut as typeof statuses[number]
    : "en_attente";
  const rawDeclaration = row.dpay && typeof row.dpay === "object"
    ? row.dpay as Record<string, unknown>
    : null;
  const declarationStatus = rawDeclaration?.status || rawDeclaration?.st;
  const declaration: PaymentDeclaration | undefined = rawDeclaration
    ? {
        mode: rawDeclaration.mode === "wave" ? "wave" : "orange_money",
        ref: typeof rawDeclaration.ref === "string" ? rawDeclaration.ref : "",
        payer: typeof rawDeclaration.payer === "string" ? rawDeclaration.payer : "",
        amount: Number(rawDeclaration.amount ?? rawDeclaration.montant) || 0,
        numberId: Number(rawDeclaration.numberId ?? rawDeclaration.nid) || 0,
        number: typeof rawDeclaration.number === "string"
          ? rawDeclaration.number
          : typeof rawDeclaration.num === "string" ? rawDeclaration.num : "",
        date: typeof rawDeclaration.date === "string" ? rawDeclaration.date : "",
        status: declarationStatus === "ok" || declarationStatus === "rej" || declarationStatus === "auto" || declarationStatus === "verifie_ceb"
          ? declarationStatus
          : "pend",
        reason: typeof rawDeclaration.reason === "string"
          ? rawDeclaration.reason
          : typeof rawDeclaration.motif === "string" ? rawDeclaration.motif : undefined,
      }
    : undefined;
  return {
    code: row.code,
    nom: row.nom,
    prenom: row.prenom,
    dob: row.dob,
    tel: typeof row.tel === "string" ? row.tel : "",
    pel,
    ed: Number(row.ed) || 2026,
    campaignId: Number(row.campaign_id) || undefined,
    par: Number(row.parish_id) || 0,
    cebId: Number(row.ceb_id) || undefined,
    statut: status,
    transport: row.transport === "bateau" ? "bateau" : "bus",
    paiement: typeof row.paiement === "string" ? row.paiement : "especes",
    at: typeof row.created_at === "string" ? row.created_at : new Date().toISOString(),
    uid: typeof row.user_id === "string" ? row.user_id : undefined,
    ceb: typeof row.ceb === "string" ? row.ceb : "",
    sexe: row.sexe === "M" || row.sexe === "F" ? row.sexe : "",
    wa: typeof row.wa === "string" ? row.wa : "",
    loc: typeof row.loc === "string" ? row.loc : "",
    email: typeof row.email === "string" ? row.email : "",
    groupe: typeof row.groupe === "string" ? row.groupe : "",
    heb: Boolean(row.heb),
    repas: Boolean(row.repas),
    mob: Boolean(row.mob),
    enf: Boolean(row.enf),
    allerg: typeof row.allerg === "string" ? row.allerg : "",
    trait: typeof row.trait === "string" ? row.trait : "",
    cu: typeof row.cu === "string" ? row.cu : "",
    culien: typeof row.culien === "string" ? row.culien : "",
    cutel: typeof row.cutel === "string" ? row.cutel : "",
    cu2: typeof row.cu2 === "string" ? row.cu2 : "",
    piece: typeof row.piece === "string" ? row.piece : "",
    piecen: typeof row.piecen === "string" ? row.piecen : "",
    photo: typeof row.photo === "string" ? row.photo : undefined,
    dpay: declaration,
    motif: typeof row.motif === "string" ? row.motif : "",
  };
}

export function toPaymentRecord(row: Record<string, unknown>, id: number): PaymentRecord | null {
  if (
    typeof row.code !== "string" ||
    typeof row.paid_at !== "string" ||
    !Number.isFinite(Number(row.montant))
  ) {
    return null;
  }
  return {
    id,
    dbId: Number(row.id) || undefined,
    code: row.code,
    date: row.paid_at,
    type: typeof row.type === "string" ? row.type : "inscription",
    montant: Number(row.montant),
    mode: typeof row.mode === "string" ? row.mode : "autre",
    ref: typeof row.ref === "string" ? row.ref : "",
    note: typeof row.note === "string" ? row.note : "",
    by: typeof row.by_user === "string" ? row.by_user : "",
    nid: Number(row.nid) || 0,
    vby: typeof row.vby === "string" ? row.vby : "",
    auto: Boolean(row.auto),
    verif: Boolean(row.verif),
    ann: Boolean(row.ann),
    rev: Number(row.rev_id) || undefined,
  };
}

const DEMO_RECORDS: PilgrimRecord[] = [];

export function AppProvider({ children }: { children: ReactNode }) {
  const [records, setRecordsState] = useState(readPilgrims);
  const [meta, setMetaState] = useState(readMeta);
  const [user, setUser] = useState<AccountProfile | null>(null);
  const [publishedEdition, setPublishedEdition] = useState<{ pel: PilgrimRecord["pel"]; ed: number } | null>(null);
  const [campaigns, setCampaigns] = useState<PilgrimageCampaign[]>([]);
  const [demoMode, setDemoMode] = useState<boolean>(() => readDemoMode());
  const [authLoading, setAuthLoading] = useState(true);
  const [authMessage, setAuthMessage] = useState("");
  const [publicConfigMessage, setPublicConfigMessage] = useState("");
  const [passwordRecoveryMode, setPasswordRecoveryMode] = useState(false);
  const signupInProgressRef = useRef(false);
  const activatingRef = useRef<{ token: string; promise: Promise<AccountProfile | null> } | null>(null);
  const recordsRef = useRef<PilgrimRecord[]>(records);
  recordsRef.current = records;
  const userRef = useRef<AccountProfile | null>(user);
  userRef.current = user;

  const setRecords = useCallback(
    (updater: (current: PilgrimRecord[]) => PilgrimRecord[]) => {
      setRecordsState((current) => {
        const next = updater(current);
        writePilgrims(next);
        return next;
      });
    },
    [],
  );

  const setMeta = useCallback((updater: (current: LocalMeta) => LocalMeta) => {
    setMetaState((current) => {
      const next = updater(current);
      writeMeta(next);
      return next;
    });
  }, []);

  const applySharedConfig = useCallback((): boolean => {
    const token = window.location.hash.replace(/^#/, "");
    if (!token.startsWith("c")) return false;
    try {
      if (!/^c[A-Za-z0-9_-]{20,4000}$/.test(token)) {
        throw new Error("Le lien partagé est invalide.");
      }
      const base64 = token.slice(1).replace(/-/g, "+").replace(/_/g, "/");
      const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
      const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
      const config = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
      const pel = config.p;
      const year = Number(config.e);
      if (
        config.v !== 1 ||
        typeof pel !== "string" ||
        !(pel in PILGRIMAGES) ||
        !Number.isInteger(year) ||
        year < 2000 ||
        year > 2099
      ) {
        throw new Error("Le lien partagé est invalide.");
      }
      const key = `${pel}:${year}`;
      const windowValues = Array.isArray(config.w) ? config.w : [];
      const tariffValues = Array.isArray(config.t) ? config.t : [];
      const numberValues = Array.isArray(config.n) ? config.n : [];
      const paymentNumbers = numberValues.slice(0, 4).map((value, index) => {
        const row = Array.isArray(value) ? value : [];
        const id = Number(row[0]) || index + 1;
        const op: PaymentNumber["op"] = row[1] === "w" || row[1] === "wave" ? "wave" : "orange_money";
        const defaultNumber = DEFAULT_META.pn.find((number) => number.id === id);
        return {
          id,
          slot: defaultNumber?.slot || index + 1,
          op,
          num: typeof row[2] === "string" ? row[2] : "",
          label: typeof row[3] === "string" ? row[3].slice(0, 60) : "",
          cap: Math.max(0, Number(row[4]) || 0),
          manual: Boolean(row[5]),
        };
      });
      setMeta((current) => ({
        ...current,
        pub: { pel, ed: year },
        openP: { ...current.openP, [pel]: config.o !== 0 },
        win: {
          ...current.win,
          [key]: {
            on: Boolean(windowValues[0]),
            start: typeof windowValues[1] === "string" ? windowValues[1] : "",
            end: typeof windowValues[2] === "string" ? windowValues[2] : "",
          },
        },
        tarP: {
          ...current.tarP,
          [pel]: {
            badge: Number(tariffValues[0]) || 0,
            transport: Number(tariffValues[1]) || 0,
            hebergement: Number(tariffValues[2]) || 0,
            repas: Number(tariffValues[3]) || 0,
          },
        },
        vmode: "manual",
        photoReq: config.pr !== 0,
        pn: paymentNumbers.length ? paymentNumbers : current.pn,
        dn: Number(config.d) || 0,
        ed: {
          ...current.ed,
          [pel === "POPENGUINE" ? String(year) : key]: {
            dates: Array.isArray(config.ed) && typeof config.ed[0] === "string" ? config.ed[0] : "",
            theme: Array.isArray(config.ed) && typeof config.ed[1] === "string" ? config.ed[1] : "",
          },
        },
      }));
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      setPublicConfigMessage("");
      return true;
    } catch (error) {
      setPublicConfigMessage(error instanceof Error ? error.message : "Le lien partagé est invalide.");
      return true;
    }
  }, [setMeta]);

  const activateSession = useCallback((session: Session | null): Promise<AccountProfile | null> => {
    if (!session?.user || !supabaseClient) {
      activatingRef.current = null;
      setUser(null);
      setAuthLoading(false);
      return Promise.resolve(null);
    }

    const sessionKey = `${session.user.id}:${session.access_token}`;
    if (activatingRef.current?.token === sessionKey) {
      return activatingRef.current.promise;
    }

    const promise = (async (): Promise<AccountProfile | null> => {
      try {
        const user = session.user;
        let profile = await getProfile(user);
        let pendingIntent = "";
        try {
          pendingIntent = sessionStorage.getItem("pop_google_signup") || "";
          sessionStorage.removeItem("pop_google_signup");
        } catch {
          pendingIntent = "";
        }

        if (!profile && pendingIntent === "admin") {
          const { error } = await supabaseClient.functions.invoke("admin-invite-redeem", {
            body: {
              bootstrap_google: true,
              display_name:
                user.user_metadata?.display_name ||
                user.user_metadata?.full_name ||
                user.email ||
                "Administrateur",
            },
          });
          if (error) {
            throw new Error((await edgeFunctionErrorMessage(error)) || authErrorMessage(error));
          }
          profile = await getProfile(user);
        } else if (!profile) {
          if (user.user_metadata?.role === "responsable_ceb") {
            const metaData = user.user_metadata;
            const { error: reqErr } = await supabaseClient.rpc("register_responsable_request", {
              p_nom: metaData.nom || "",
              p_prenom: metaData.prenom || "",
              p_phone: metaData.phone || "",
              p_parish_id: metaData.parish_id ? Number(metaData.parish_id) : null,
              p_ceb_id: metaData.ceb_id ? Number(metaData.ceb_id) : null,
              p_motif: metaData.motif || "",
              p_ceb_name: metaData.ceb_name || null,
            });
            if (reqErr) throw reqErr;
          } else if (user.user_metadata?.role === "admin") {
            const metaData = user.user_metadata;
            const { error: adminErr } = await supabaseClient.rpc("register_owner_admin", {
              p_nom: metaData.nom || "",
              p_prenom: metaData.prenom || "",
              p_phone: metaData.phone || "",
            });
            if (adminErr) throw adminErr;
          } else {
            await ensurePilgrimProfile(user);
          }
          profile = await getProfile(user);
        }

        if (
          !profile ||
          profile.status === "disabled" ||
          !["admin", "paroisse", "responsable_ceb", "pelerin"].includes(profile.role) ||
          (profile.role === "paroisse" && !profile.parish_id) ||
          (profile.status === "pending" && profile.role !== "responsable_ceb")
        ) {
          setUser(null);
          setAuthMessage(
            profile?.status === "disabled"
              ? "Ce compte a été désactivé par l’administrateur."
              : "Compte connecté, mais aucun profil actif autorisé n’a été trouvé. Vérifiez votre accès auprès d’un administrateur.",
          );
          setAuthLoading(false);
          return null;
        }

        const account = profileAccount(user, profile);
        if (profile.role === "responsable_ceb" && profile.status === "active") {
          const { data: assignments, error: assignmentError } = await supabaseClient
            .from("ceb_responsables")
            .select("ceb_id, ceb(nom)")
            .eq("user_id", user.id)
            .eq("status", "active");
          if (assignmentError) throw assignmentError;
          const cebIds = (assignments || []).map((assignment) => Number(assignment.ceb_id)).filter(Number.isInteger);
          const cebNames = (assignments || [])
            .map((assignment) => {
              const rel = assignment.ceb as { nom?: string } | Array<{ nom?: string }> | null;
              if (Array.isArray(rel)) return rel[0]?.nom || "";
              return rel?.nom || "";
            })
            .filter(Boolean);
          if (!cebIds.length) {
            account.status = "pending";
            account.cebIds = [];
            account.cebNames = [];
          } else {
            account.cebIds = cebIds;
            account.cebNames = cebNames;
          }
        }
        setUser(account);
        setAuthMessage("");
        return account;
      } catch (error) {
        setUser(null);
        setAuthMessage(authErrorMessage(error));
        return null;
      } finally {
        if (activatingRef.current?.token === sessionKey) {
          activatingRef.current = null;
        }
        setAuthLoading(false);
      }
    })();

    activatingRef.current = { token: sessionKey, promise };
    return promise;
  }, []);

  const refreshSessionProfile = useCallback(async () => {
    if (!supabaseClient) return null;
    const { data, error } = await supabaseClient.auth.getSession();
    if (error) throw error;
    return activateSession(data.session);
  }, [activateSession]);

  useEffect(() => {
    const searchParams = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const callbackError =
      searchParams.get("error_description") ||
      hashParams.get("error_description") ||
      searchParams.get("error") ||
      hashParams.get("error");
    if (callbackError) {
      setAuthMessage(authErrorMessage(new Error(callbackError.replace(/\+/g, " "))));
    }
    if (!supabaseClient) {
      setAuthLoading(false);
      return;
    }
    let active = true;
    const subscription = supabaseClient.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") setPasswordRecoveryMode(true);
      if (event === "SIGNED_OUT") {
        activatingRef.current = null;
        if (active) {
          setUser(null);
          setAuthLoading(false);
        }
        return;
      }
      if (event === "SIGNED_IN" && session && userRef.current?.id !== session.user.id) {
        setAuthLoading(true);
      }
      // Defer to a macrotask so Supabase queries never deadlock the internal auth lock.
      window.setTimeout(() => {
        if (active && !signupInProgressRef.current) void activateSession(session);
      }, 0);
    }).data.subscription;

    void supabaseClient.auth.getSession().then(({ data, error }) => {
      if (!active || signupInProgressRef.current) return;
      if (error) {
        setUser(null);
        setAuthMessage(authErrorMessage(error));
        setAuthLoading(false);
        return;
      }
      // activateSession handles both authenticated and anonymous states.
      void activateSession(data.session);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [activateSession]);

  const signIn = useCallback(async (email: string, password: string) => {
    if (!supabaseClient) throw new Error("Supabase n’est pas configuré.");
    setAuthMessage("");
    const { data, error } = await supabaseClient.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });
    if (error) throw new Error(authErrorMessage(error));
    const account = await activateSession(data.session);
    if (!account) throw new Error("Connexion réussie, mais le profil n’est pas actif ou autorisé.");
    return account;
  }, [activateSession]);

  const requestPasswordReset = useCallback(async (email: string) => {
    if (!supabaseClient) throw new Error("Supabase n’est pas configuré.");
    const address = email.trim().toLowerCase();
    if (!address) throw new Error("Saisissez votre adresse e-mail.");
    const redirectTo = window.PELERINAGE_SUPABASE_CONFIG?.appUrl?.trim() || window.location.href.split("#")[0];
    const { error } = await supabaseClient.auth.resetPasswordForEmail(address, { redirectTo });
    if (error) throw error;
  }, []);

  const updatePassword = useCallback(async (password: string) => {
    if (!supabaseClient) throw new Error("Supabase n’est pas configuré.");
    if (password.length < 8) throw new Error("Le mot de passe doit contenir au moins 8 caractères.");
    const { error } = await supabaseClient.auth.updateUser({ password });
    if (error) throw error;
    const { error: signOutError } = await supabaseClient.auth.signOut();
    if (signOutError) throw signOutError;
    setUser(null);
    setPasswordRecoveryMode(false);
    setAuthMessage("");
  }, []);

  const startGoogle = useCallback(async (intent: "login" | "pelerin" | "admin" = "login") => {
    if (!supabaseClient) throw new Error("Supabase n’est pas configuré.");
    // Clear any previous local session (e.g. admin session) before switching Google accounts.
    await supabaseClient.auth.signOut({ scope: "local" }).catch(() => undefined);
    setUser(null);
    try {
      if (intent === "admin" || intent === "pelerin") {
        sessionStorage.setItem("pop_google_signup", intent);
      } else {
        sessionStorage.removeItem("pop_google_signup");
      }
      if (intent === "pelerin") {
        const savedReturn = sessionStorage.getItem("pop_auth_return_to") || "";
        if (!savedReturn.startsWith("/pelerin")) {
          sessionStorage.removeItem("pop_auth_return_to");
        }
      }
    } catch {
      // ignore storage errors
    }
    const configUrl = window.PELERINAGE_SUPABASE_CONFIG?.appUrl?.trim();
    const redirectTo = configUrl || window.location.href.split("#")[0];
    const { error } = await supabaseClient.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo,
        scopes: "email profile",
        queryParams: { prompt: "select_account" },
      },
    });
    if (error) throw new Error(authErrorMessage(error));
  }, []);

  const signUpPilgrim = useCallback(async (values: {
    prenom: string;
    nom: string;
    email: string;
    phone: string;
    password: string;
  }) => {
    if (!supabaseClient) throw new Error("Supabase n’est pas configuré.");
    signupInProgressRef.current = true;
    try {
      const { data, error } = await supabaseClient.auth.signUp({
        email: values.email.trim().toLowerCase(),
        password: values.password,
        options: {
          data: {
            display_name: `${values.prenom} ${values.nom}`.trim(),
            prenom: values.prenom.trim(),
            nom: values.nom.trim(),
            phone: values.phone.trim(),
            role: "pelerin",
          },
        },
      });
      if (error) throw new Error(authErrorMessage(error));
      if (!data.session || !data.user) {
        return "Compte créé. Confirmez votre adresse e-mail, puis connectez-vous.";
      }
      await ensurePilgrimProfile(data.user);
      const { error: signOutError } = await supabaseClient.auth.signOut();
      if (signOutError) throw signOutError;
      setUser(null);
      setAuthMessage("");
      return "Compte pèlerin créé. Connectez-vous avec votre adresse e-mail et votre mot de passe.";
    } finally {
      signupInProgressRef.current = false;
    }
  }, []);

  const signUpAdmin = useCallback(async (values: {
    prenom: string;
    nom: string;
    email: string;
    phone: string;
    password: string;
  }) => {
    if (!supabaseClient) throw new Error("Supabase n’est pas configuré.");
    signupInProgressRef.current = true;
    try {
      const { data, error } = await supabaseClient.auth.signUp({
        email: values.email.trim().toLowerCase(),
        password: values.password,
        options: {
          data: {
            display_name: `${values.prenom} ${values.nom}`.trim(),
            prenom: values.prenom.trim(),
            nom: values.nom.trim(),
            phone: values.phone.trim(),
            role: "admin",
          },
        },
      });
      if (error) throw new Error(authErrorMessage(error));
      if (!data.session || !data.user) {
        return "Compte administrateur créé. Confirmez votre adresse e-mail, puis connectez-vous (limite de 3 administrateurs).";
      }
      const { error: adminError } = await supabaseClient.rpc("register_owner_admin", {
        p_nom: values.nom.trim(),
        p_prenom: values.prenom.trim(),
        p_phone: values.phone.trim(),
      });
      if (adminError) {
        await supabaseClient.auth.signOut().catch(() => undefined);
        throw adminError;
      }
      const { error: signOutError } = await supabaseClient.auth.signOut();
      if (signOutError) throw signOutError;
      setUser(null);
      setAuthMessage("");
      return "Compte administrateur créé avec succès. Vous pouvez maintenant vous connecter.";
    } finally {
      signupInProgressRef.current = false;
    }
  }, []);

  const signUpResponsable = useCallback(async (values: {
    prenom: string;
    nom: string;
    email: string;
    phone: string;
    password: string;
    parishId: number | null;
    cebId: number | null;
    cebName?: string;
    motif: string;
  }) => {
    if (!supabaseClient) throw new Error("Supabase n’est pas configuré.");
    signupInProgressRef.current = true;
    try {
      const { data, error } = await supabaseClient.auth.signUp({
        email: values.email.trim().toLowerCase(),
        password: values.password,
        options: {
          data: {
            display_name: `${values.prenom} ${values.nom}`.trim(),
            prenom: values.prenom.trim(),
            nom: values.nom.trim(),
            phone: values.phone.trim(),
            role: "responsable_ceb",
            parish_id: values.parishId,
            ceb_id: values.cebId,
            ceb_name: values.cebName?.trim() || null,
            motif: values.motif.trim(),
          },
        },
      });
      if (error) throw new Error(authErrorMessage(error));
      if (!data.session || !data.user) {
        return "Demande enregistrée. Confirmez votre adresse e-mail, puis connectez-vous pour finaliser votre demande auprès de l’administrateur.";
      }
      const { error: reqError } = await supabaseClient.rpc("register_responsable_request", {
        p_nom: values.nom.trim(),
        p_prenom: values.prenom.trim(),
        p_phone: values.phone.trim(),
        p_parish_id: values.parishId,
        p_ceb_id: values.cebId,
        p_motif: values.motif.trim(),
        p_ceb_name: values.cebName?.trim() || null,
      });
      if (reqError) {
        await supabaseClient.auth.signOut().catch(() => undefined);
        throw reqError;
      }
      const { error: signOutError } = await supabaseClient.auth.signOut();
      if (signOutError) throw signOutError;
      setUser(null);
      setAuthMessage("");
      return "Compte créé avec le statut « En attente de validation ». L’administrateur vérifiera votre demande et activera votre compte.";
    } finally {
      signupInProgressRef.current = false;
    }
  }, []);

  const updateMyProfile = useCallback(async (values: {
    prenom: string;
    nom: string;
    phone: string;
  }) => {
    if (!supabaseClient || !user) throw new Error("Connectez-vous pour modifier votre profil.");
    const displayName = `${values.prenom.trim()} ${values.nom.trim()}`.trim();
    const { error } = await supabaseClient.rpc("update_my_profile", {
      p_prenom: values.prenom.trim(),
      p_nom: values.nom.trim(),
      p_phone: values.phone.trim(),
    });
    if (error) throw error;
    setUser({
      ...user,
      nom: displayName,
      prenom: values.prenom.trim(),
      nomFamille: values.nom.trim(),
      phone: values.phone.trim(),
    });
  }, [user]);

  const listStaffProfiles = useCallback(async () => {
    if (!supabaseClient || user?.role !== "admin") {
      throw new Error("Seul un administrateur général peut gérer les profils.");
    }
    const { data, error } = await supabaseClient
      .from("staff_profiles")
      .select("user_id,display_name,nom,prenom,phone,email,role,parish_id,status")
      .order("display_name", { ascending: true });
    if (error) throw error;
    return (data || []) as StaffProfile[];
  }, [user]);

  const updateStaffProfile = useCallback(async (
    userId: string,
    role: UserRole,
    parishId: number | null,
    status: StaffProfile["status"],
  ) => {
    if (!supabaseClient || user?.role !== "admin") {
      throw new Error("Seul un administrateur général peut modifier les profils.");
    }
    if (!userId || !["admin", "paroisse", "responsable_ceb", "pelerin"].includes(role) ||
      !["active", "pending", "disabled"].includes(status)) {
      throw new Error("Les informations du profil sont invalides.");
    }
    if (role === "paroisse" && (!parishId || !Number.isInteger(parishId))) {
      throw new Error("Un responsable paroissial doit être affecté à une paroisse valide.");
    }
    if (userId === user.id && (role !== "admin" || status !== "active")) {
      throw new Error("Vous ne pouvez pas retirer votre propre accès administrateur.");
    }
    const { data: existingProfile, error: profileError } = await supabaseClient
      .from("staff_profiles")
      .select("role")
      .eq("user_id", userId)
      .maybeSingle();
    if (profileError) throw profileError;
    if (role === "responsable_ceb" && existingProfile?.role !== "responsable_ceb") {
      throw new Error("Le rôle responsable CEB ne peut être attribué que par une invitation.");
    }
    const { data, error } = await supabaseClient
      .from("staff_profiles")
      .update({
        role,
        parish_id: role === "paroisse" ? parishId : null,
        status,
        updated_at: new Date().toISOString(),
      })
      .eq("user_id", userId)
      .select("user_id")
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new Error("Profil introuvable ou modification refusée par Supabase.");
  }, [user]);

  const signOut = useCallback(async () => {
    try {
      if (supabaseClient) {
        const { error } = await supabaseClient.auth.signOut();
        if (error) {
          await supabaseClient.auth.signOut({ scope: "local" }).catch(() => undefined);
        }
      }
    } finally {
      activatingRef.current = null;
      try {
        sessionStorage.removeItem("pop_google_signup");
        sessionStorage.removeItem("pop_auth_return_to");
      } catch {
        // ignore storage errors
      }
      setUser(null);
      setAuthMessage("");
      setAuthLoading(false);
    }
  }, []);

  const reloadPublicConfig = useCallback(async () => {
    setPublishedEdition(null);
    if (!supabaseClient) {
      setPublicConfigMessage("La configuration Supabase est absente; les paramètres distants ne sont pas disponibles.");
      return;
    }
    try {
      const { data, error } = await supabaseClient
        .from("pelerinages_config")
        .select("pub_pel,pub_ed,vmode,photo_req,site_url,open_p")
        .eq("id", 1)
        .maybeSingle();
      if (error) throw error;
      if (!data) {
        setPublicConfigMessage("");
        return;
      }
      if (
        typeof data.pub_pel !== "string" ||
        !Object.prototype.hasOwnProperty.call(PILGRIMAGES, data.pub_pel) ||
        !Number.isInteger(Number(data.pub_ed)) ||
        Number(data.pub_ed) < 2000 ||
        Number(data.pub_ed) > 2099
      ) {
        throw new Error("Le pèlerinage publié par l’administration est invalide.");
      }
      const pel = data.pub_pel as PilgrimRecord["pel"];
      const ed = Number(data.pub_ed);
      const { data: editionData, error: editionError } = await supabaseClient
        .from("edition_settings")
        .select("dates,theme,win_on,win_start,win_end,tar_badge,tar_transport,tar_hebergement,tar_repas")
        .eq("pel", pel)
        .eq("ed", ed)
        .maybeSingle();
      if (editionError) throw editionError;
      if (editionData) setPublishedEdition({ pel, ed });
      const tariffs = {
        badge: Number(editionData?.tar_badge) || 0,
        transport: Number(editionData?.tar_transport) || 0,
        hebergement: Number(editionData?.tar_hebergement) || 0,
        repas: Number(editionData?.tar_repas) || 0,
      };
      setMeta((current) => ({
        ...current,
        pub: { pel, ed },
        vmode: "manual",
        photoReq: data.photo_req !== false,
        site: typeof data.site_url === "string" ? data.site_url : "",
        openP: data.open_p && typeof data.open_p === "object"
          ? data.open_p as Record<string, boolean>
          : current.openP,
        tarP: {
          ...current.tarP,
          [pel]: editionData ? tariffs : current.tarP[pel] || current.tar,
        },
        win: {
          ...current.win,
          [`${pel}:${ed}`]: {
            on: Boolean(editionData?.win_on),
            start: typeof editionData?.win_start === "string" ? editionData.win_start : "",
            end: typeof editionData?.win_end === "string" ? editionData.win_end : "",
          },
        },
        ed: {
          ...current.ed,
          [pel === "POPENGUINE" ? String(ed) : `${pel}:${ed}`]: {
            dates: typeof editionData?.dates === "string" ? editionData.dates : "",
            theme: typeof editionData?.theme === "string" ? editionData.theme : "",
          },
        },
      }));
      setPublicConfigMessage("");
    } catch (error) {
      setPublicConfigMessage(
        error instanceof Error
          ? `Les réglages publics n’ont pas pu être chargés depuis Supabase : ${error.message}`
          : "Les réglages publics n’ont pas pu être chargés depuis Supabase.",
      );
    }
  }, [setMeta]);

  const reloadCampaigns = useCallback(async () => {
    if (!supabaseClient) return;
    try {
      const { data, error } = await supabaseClient
        .from("pilgrimage_campaigns")
        .select("*")
        .order("edition_year", { ascending: false })
        .order("created_at", { ascending: false });
      if (error) return;
      setCampaigns((data || []) as PilgrimageCampaign[]);
    } catch {
      // Table may not be migrated yet in legacy mode.
    }
  }, []);

  useEffect(() => {
    applySharedConfig();
    void reloadPublicConfig();
    void reloadCampaigns();
  }, [applySharedConfig, reloadPublicConfig, reloadCampaigns]);

  const syncMyRecords = useCallback(async () => {
    if (!supabaseClient || !user) throw new Error("Connectez-vous pour charger vos inscriptions.");
    const { data, error } = await supabaseClient
      .from("pilgrims")
      .select("*")
      .eq("user_id", user.id);
    if (error) throw error;
    const remoteRecords = ((data || []) as Array<Record<string, unknown>>)
      .map(fromSupabaseRecord)
      .filter((record): record is PilgrimRecord => record !== null);
    const remotePayments: Array<Record<string, unknown>> = [];
    if (remoteRecords.length) {
      const { data: paymentRows, error: paymentError } = await supabaseClient
        .from("payments")
        .select("*")
        .in("code", remoteRecords.map((record) => record.code));
      if (paymentError) throw paymentError;
      remotePayments.push(...((paymentRows || []) as Array<Record<string, unknown>>));
    }
    setRecords((current) => [
      ...current.filter((record) => record.uid !== user.id),
      ...remoteRecords,
    ]);
    setMeta((current) => {
      const payments = [...current.pay];
      let nextId = current.seq;
      remotePayments.forEach((row, index) => {
        const payment = toPaymentRecord(row, current.seq + index + 1);
        if (!payment || payments.some((item) =>
          item.code === payment.code &&
          item.date === payment.date &&
          item.montant === payment.montant &&
          item.mode === payment.mode &&
          item.ref === payment.ref
        )) return;
        nextId += 1;
        payments.push({ ...payment, id: nextId });
      });
      return { ...current, pay: payments, seq: nextId };
    });
    return remoteRecords.length;
  }, [setMeta, setRecords, user]);

  const syncToSupabase = useCallback(async () => {
    if (!supabaseClient || user?.role !== "admin") {
      throw new Error("Seul un administrateur général peut publier les données et les réglages.");
    }
    const publication = (meta.pub || {}) as { pel?: string; ed?: number };
    const pel = publication.pel || "POPENGUINE";
    const ed = Number(publication.ed) || 2026;
    const tariffs = meta.tarP[pel] || meta.tar;
    const win = meta.win?.[`${pel}:${ed}`] || {};
    const editionKey = pel === "POPENGUINE" ? String(ed) : `${pel}:${ed}`;
    const edition = meta.ed?.[editionKey] || {};
    const { error: configError } = await supabaseClient.from("pelerinages_config").upsert(
      [{
        id: 1,
        pub_pel: pel,
        pub_ed: ed,
        vmode: "manual",
        photo_req: meta.photoReq !== false,
        site_url: meta.site || "",
        open_p: meta.openP || {},
        updated_by: user.nom,
      }],
      { onConflict: "id" },
    );
    if (configError) throw configError;
    const { error: editionError } = await supabaseClient.from("edition_settings").upsert(
      [{
        pel,
        ed,
        dates: edition.dates || "",
        theme: edition.theme || "",
        win_on: Boolean(win.on),
        win_start: win.start || null,
        win_end: win.end || null,
        tar_badge: Number(tariffs.badge) || 0,
        tar_transport: Number(tariffs.transport) || 0,
        tar_hebergement: Number(tariffs.hebergement) || 0,
        tar_repas: Number(tariffs.repas) || 0,
      }],
      { onConflict: "pel,ed" },
    );
    if (editionError) throw editionError;
    for (let index = 0; index < records.length; index += 100) {
      const { error } = await supabaseClient
        .from("pilgrims")
        .upsert(records.slice(index, index + 100).map(toSupabaseRecord), { onConflict: "code" });
      if (error) throw error;
    }
    const payments = meta.pay.filter((payment) => records.some((record) => record.code === payment.code));
    for (let index = 0; index < payments.length; index += 100) {
      const { error } = await supabaseClient.from("payments").upsert(
        payments.slice(index, index + 100).map((payment) => ({
          code: payment.code,
          paid_at: payment.date,
          type: payment.type || "inscription",
          montant: payment.montant,
          mode: payment.mode,
          ref: payment.ref || "",
          note: payment.note || "",
          by_user: payment.by || "",
          nid: Number(payment.nid) || 0,
          vby: payment.vby || "",
          auto: Boolean(payment.auto),
          verif: Boolean(payment.verif),
          ann: Boolean(payment.ann),
          rev_id: payment.rev || null,
        })),
        { onConflict: "code,paid_at,montant,mode,ref" },
      );
      if (error) throw error;
    }
    return { registrations: records.length, payments: payments.length };
  }, [meta, records, user]);

  const syncFromSupabase = useCallback(async () => {
    if (!supabaseClient || !user || user.role === "pelerin") {
      throw new Error("Connexion autorisée requise pour récupérer les données.");
    }
    const client = supabaseClient;
    const loadAll = async (table: "pilgrims" | "payments") => {
      const all: Array<Record<string, unknown>> = [];
      for (let offset = 0; ; offset += 1000) {
        const { data, error } = await client
          .from(table)
          .select("*")
          .range(offset, offset + 999);
        if (error) throw error;
        const page = (data || []) as Array<Record<string, unknown>>;
        all.push(...page);
        if (page.length < 1000) return all;
      }
    };
    const [remoteRecords, remotePayments] = await Promise.all([
      loadAll("pilgrims"),
      loadAll("payments"),
    ]);
    let added = 0;
    let updated = 0;
    const prevByCode = new Map(recordsRef.current.map((r) => [r.code, r]));
    const nextRecords: PilgrimRecord[] = [];
    remoteRecords.forEach((row) => {
      const record = fromSupabaseRecord(row);
      if (!record) return;
      if (prevByCode.has(record.code)) updated += 1;
      else added += 1;
      nextRecords.push(record);
    });
    const nextPayments: PaymentRecord[] = [];
    remotePayments.forEach((row, index) => {
      const payment = toPaymentRecord(row, index + 1);
      if (payment) nextPayments.push(payment);
    });
    setRecords(() => nextRecords);
    setMeta((current) => ({
      ...current,
      pay: nextPayments,
      seq: nextPayments.length,
    }));
    return { added, updated, payments: nextPayments.length };
  }, [setMeta, setRecords, user]);

  const enableDemoMode = useCallback(() => {
    setDemoMode(true);
    writeDemoMode(true);
    setRecordsState((current) => current.length ? current : DEMO_RECORDS);
    setRecords((current) => current.length ? current : DEMO_RECORDS);
  }, [setRecords]);
  const disableDemoMode = useCallback(() => {
    setDemoMode(false);
    writeDemoMode(false);
  }, []);

  const activeCampaign = useMemo(() => {
    const now = Date.now();
    return campaigns.find((c) => {
      if (c.status !== "ouvert") return false;
      if (c.registration_start && new Date(c.registration_start).getTime() > now) return false;
      if (c.registration_end && new Date(c.registration_end).getTime() < now) return false;
      return true;
    }) || null;
  }, [campaigns]);

  const effectiveRecords = demoMode && records.length === 0 ? DEMO_RECORDS : records;
  const value = useMemo<AppContextValue>(() => ({
    client: supabaseClient,
    user,
    publishedEdition,
    campaigns,
    activeCampaign,
    reloadCampaigns,
    authLoading,
    authMessage,
    passwordRecoveryMode,
    publicConfigMessage,
    records: effectiveRecords,
    meta,
    demoMode,
    setRecords,
    setMeta,
    setAuthMessage,
    reloadPublicConfig,
    signIn,
    requestPasswordReset,
    updatePassword,
    startGoogle,
    signUpPilgrim,
    signUpAdmin,
    signUpResponsable,
    refreshSessionProfile,
    updateMyProfile,
    listStaffProfiles,
    updateStaffProfile,
    signOut,
    syncMyRecords,
    syncFromSupabase,
    syncToSupabase,
    enableDemoMode,
    disableDemoMode,
  }), [
    authLoading, authMessage, passwordRecoveryMode, publicConfigMessage, meta, effectiveRecords, demoMode, publishedEdition, campaigns, activeCampaign, reloadCampaigns, setMeta, setRecords, signIn, signOut,
    signUpPilgrim, signUpAdmin, signUpResponsable, startGoogle, syncFromSupabase, syncMyRecords, syncToSupabase, updateMyProfile, listStaffProfiles,
    updateStaffProfile, refreshSessionProfile, user,
    requestPasswordReset, updatePassword,
    reloadPublicConfig, enableDemoMode, disableDemoMode,
  ]);

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const context = useContext(AppContext);
  if (!context) throw new Error("useApp doit être utilisé dans AppProvider.");
  return context;
}
