import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  calculateAge,
  formatMoney,
  formatPhone,
  isValidSenegalPhone,
  normalizePhone,
  PARISHES,
  PILGRIMAGES,
  type AccountProfile,
  type LocalMeta,
  type PaymentRecord,
  type PilgrimRecord,
  type PilgrimageKey,
  type RegistrationStatus,
} from "./domain";
import { fromSupabaseRecord, useApp, type StaffProfile } from "./AppContext";
import { supabaseClient } from "./supabaseClient";

type Notice = { kind: "ok" | "error" | "info"; text: string };
type RegistrationWindow = { open: boolean; message: string };

function registrationWindow(meta: LocalMeta, pilgrimage: PilgrimageKey, year: number): RegistrationWindow {
  const allowed = meta.openP?.[pilgrimage] ?? meta.open !== false;
  if (!allowed) return { open: false, message: "Les inscriptions sont suspendues par les organisateurs." };
  const windowKey = `${pilgrimage}:${year}`;
  const period = meta.win?.[windowKey];
  if (!period?.on) return { open: true, message: "" };
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  if (period.start && today < period.start) {
    return { open: false, message: `Les inscriptions ouvriront le ${period.start}.` };
  }
  if (period.end && today > period.end) {
    return { open: false, message: `La période d’inscription s’est terminée le ${period.end}.` };
  }
  return { open: true, message: "" };
}

function NoticeBox({ notice }: { notice: Notice | null }) {
  if (!notice) return null;
  return <div className={`react-notice ${notice.kind}`} role={notice.kind === "error" ? "alert" : "status"}>{notice.text}</div>;
}

function Card({ children, className = "", onClick }: { children: ReactNode; className?: string; onClick?: () => void }) {
  return <section className={`card ${className}`} onClick={onClick}>{children}</section>;
}

function roleHome(user: AccountProfile | null): string {
  if (user?.role === "admin" || user?.role === "paroisse") return "/admin";
  if (user?.role === "pelerin") return "/espace";
  return "/";
}

function requestedPath(state: unknown): string | null {
  if (!state || typeof state !== "object") return null;
  const from = (state as { from?: { pathname?: unknown } }).from;
  const pathname = from?.pathname;
  return typeof pathname === "string" && pathname.startsWith("/") && !pathname.startsWith("//")
    ? pathname
    : null;
}

function loginDestination(state: unknown, user: AccountProfile): string {
  let destination = requestedPath(state);
  try {
    const saved = sessionStorage.getItem("pop_auth_return_to");
    if (!destination && saved?.startsWith("/") && !saved.startsWith("//")) destination = saved;
    sessionStorage.removeItem("pop_auth_return_to");
  } catch {
    destination = null;
  }
  return destination || roleHome(user);
}

export function HomePage() {
  const navigate = useNavigate();
  const { publishedEdition, user } = useApp();
  const item = publishedEdition ? PILGRIMAGES[publishedEdition.pel] : null;
  return (
    <div className="react-page">
      <section className="react-welcome">
        <div className="react-welcome-copy">
          <span className="react-eyebrow">PLATEFORME DES PÈLERINAGES · CASAMANCE</span>
          <h1>Bienvenue dans la plateforme des pèlerinages</h1>
          <p>Un seul espace pour découvrir les pèlerinages, préparer votre participation et suivre vos démarches.</p>
          <div className="react-actions">
            <button className="btn gold" onClick={() => navigate("/inscription")}>📝 S’inscrire</button>
            <button className="btn ghost" onClick={() => navigate("/pelerinages")}>Découvrir les pèlerinages</button>
            {!user && <button className="btn ghost" onClick={() => navigate("/connexion")}>Connexion</button>}
            {user && <button className="btn ghost" onClick={() => navigate(roleHome(user))}>Mon espace</button>}
          </div>
        </div>
        <div className="react-welcome-mark" aria-hidden="true">✝</div>
      </section>
      <div className="react-content">
        <Card className="react-current-event">
          <div>
            <span className="react-eyebrow">PÈLERINAGE À L’AFFICHE</span>
            <h2>{item ? `${item.icon} ${item.name}` : "Aucun pèlerinage publié"}</h2>
            <p className="mu">{item ? `${item.place} · édition ${publishedEdition?.ed}` : "L’administrateur doit d’abord publier une édition pour ouvrir les inscriptions."}</p>
          </div>
          <button className="btn" onClick={() => navigate("/inscription")}>Préparer mon inscription</button>
        </Card>
        <div className="react-grid">
          {Object.values(PILGRIMAGES).map((pilgrimage) => (
            <Card key={pilgrimage.code}>
              <span className="react-event-icon">{pilgrimage.icon}</span>
              <h3>{pilgrimage.name}</h3>
              <p className="mu">{pilgrimage.place}</p>
              <button className="btn sec" onClick={() => navigate("/pelerinages")}>En savoir plus</button>
            </Card>
          ))}
        </div>
        <Card className="react-next-steps">
          <h2>Votre pèlerinage, simplement</h2>
          <div className="react-steps">
            <div><b>01</b><span>Choisissez le pèlerinage et votre paroisse.</span></div>
            <div><b>02</b><span>Complétez votre dossier et les informations utiles.</span></div>
            <div><b>03</b><span>Gardez votre code pour suivre votre inscription.</span></div>
          </div>
        </Card>
      </div>
    </div>
  );
}

export function PilgrimagesPage() {
  const navigate = useNavigate();
  return (
    <div className="react-page react-content">
      <PageTitle eyebrow="DÉCOUVRIR" title="Les pèlerinages" detail="Plusieurs destinations, un même espace pour vous accompagner." />
      <div className="react-grid">
        {Object.values(PILGRIMAGES).map((pilgrimage) => (
          <Card key={pilgrimage.code} className="react-event-card">
            <span className="react-event-icon">{pilgrimage.icon}</span>
            <h2>{pilgrimage.name}</h2>
            <p><b>Lieu :</b> {pilgrimage.place}</p>
            <p className="mu">Une démarche de foi, de rencontre et de partage, organisée avec les communautés de la région.</p>
            <button className="btn" onClick={() => navigate("/inscription")}>S’inscrire</button>
          </Card>
        ))}
      </div>
      <Card><h2>Besoin d’aide ?</h2><p className="mu">Contactez le responsable de votre paroisse pour les informations propres à votre pèlerinage.</p></Card>
    </div>
  );
}

export function AuthPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const {
    user, signIn, signUpPilgrim, startGoogle, authMessage, setAuthMessage,
    passwordRecoveryMode, requestPasswordReset, updatePassword,
  } = useApp();
  const [tab, setTab] = useState<"login" | "signup">("login");
  const [accountType, setAccountType] = useState<"pelerin" | "admin">("pelerin");
  const [formError, setFormError] = useState("");
  const [success, setSuccess] = useState("");
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [prenom, setPrenom] = useState("");
  const [nom, setNom] = useState("");
  const [phone, setPhone] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [recoveryPassword, setRecoveryPassword] = useState("");
  const [recoveryConfirmation, setRecoveryConfirmation] = useState("");

  useEffect(() => {
    if (user && !passwordRecoveryMode) navigate(loginDestination(location.state, user), { replace: true });
  }, [location.state, navigate, passwordRecoveryMode, user]);

  async function submitLogin(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setFormError("");
    setAuthMessage("");
    try {
      const account = await signIn(email, password);
      navigate(loginDestination(location.state, account), { replace: true });
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Connexion impossible.");
    } finally {
      setBusy(false);
    }
  }

  async function submitSignup(event: FormEvent) {
    event.preventDefault();
    setFormError("");
    setSuccess("");
    if (accountType === "admin") {
      setFormError("Le premier administrateur doit être créé avec Google et autorisé côté Supabase.");
      return;
    }
    if (password.length < 8) {
      setFormError("Le mot de passe doit contenir au moins 8 caractères.");
      return;
    }
    if (password !== confirmPassword) {
      setFormError("Les mots de passe ne correspondent pas.");
      return;
    }
    if (!isValidSenegalPhone(phone)) {
      setFormError("Saisissez un numéro de téléphone sénégalais valide.");
      return;
    }
    if (!acceptedTerms) {
      setFormError("Vous devez accepter les conditions d’utilisation.");
      return;
    }
    setBusy(true);
    try {
      const message = await signUpPilgrim({ prenom, nom, email, phone, password });
      setSuccess(message);
      setTab("login");
      setPassword("");
      setConfirmPassword("");
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Création du compte impossible.");
    } finally {
      setBusy(false);
    }
  }

  async function google(intent: "login" | "pelerin" | "admin") {
    setFormError("");
    setBusy(true);
    try {
      const returnPath = requestedPath(location.state);
      if (returnPath) sessionStorage.setItem("pop_auth_return_to", returnPath);
      else sessionStorage.removeItem("pop_auth_return_to");
      await startGoogle(intent);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Connexion Google indisponible.");
      setBusy(false);
    }
  }

  async function submitPasswordReset(event: FormEvent) {
    event.preventDefault();
    setFormError("");
    setSuccess("");
    if (recoveryPassword.length < 8) {
      setFormError("Le mot de passe doit contenir au moins 8 caractères.");
      return;
    }
    if (recoveryPassword !== recoveryConfirmation) {
      setFormError("Les mots de passe ne correspondent pas.");
      return;
    }
    setBusy(true);
    try {
      await updatePassword(recoveryPassword);
      setRecoveryPassword("");
      setRecoveryConfirmation("");
      setSuccess("Mot de passe mis à jour. Vous pouvez vous connecter.");
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "La mise à jour du mot de passe a échoué.");
    } finally {
      setBusy(false);
    }
  }

  async function sendPasswordReset() {
    setFormError("");
    setSuccess("");
    setBusy(true);
    try {
      await requestPasswordReset(email);
      setSuccess("Si un compte correspond à cette adresse, un e-mail de réinitialisation vient d’être envoyé.");
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "L’envoi de l’e-mail de réinitialisation a échoué.");
    } finally {
      setBusy(false);
    }
  }

  if (passwordRecoveryMode) {
    return (
      <div className="react-page react-auth-layout">
        <div className="react-auth-intro"><span className="react-eyebrow">SÉCURITÉ DU COMPTE</span><h1>Nouveau mot de passe</h1><p>Choisissez un nouveau mot de passe pour votre compte.</p></div>
        <Card className="react-auth-card"><NoticeBox notice={success ? { kind: "ok", text: success } : null} /><NoticeBox notice={formError ? { kind: "error", text: formError } : null} />
          <form className="react-form" onSubmit={(event) => void submitPasswordReset(event)}>
            <label>Nouveau mot de passe<input type="password" autoComplete="new-password" minLength={8} required value={recoveryPassword} onChange={(event) => setRecoveryPassword(event.target.value)} /></label>
            <label>Confirmer le mot de passe<input type="password" autoComplete="new-password" required value={recoveryConfirmation} onChange={(event) => setRecoveryConfirmation(event.target.value)} /></label>
            <button className="btn react-full" disabled={busy}>{busy ? "Mise à jour…" : "Enregistrer le mot de passe"}</button>
          </form>
        </Card>
      </div>
    );
  }

  return (
    <div className="react-page react-auth-layout">
      <div className="react-auth-intro">
        <span className="react-eyebrow">VOTRE ESPACE PERSONNEL</span>
        <h1>Bienvenue sur Pèlerinages Digital</h1>
        <p>Connectez-vous pour retrouver votre dossier ou créer un compte pèlerin.</p>
      </div>
      <Card className="react-auth-card">
        <div className="react-tabs">
          <button className={tab === "login" ? "active" : ""} onClick={() => { setTab("login"); setFormError(""); }}>Connexion</button>
          <button className={tab === "signup" ? "active" : ""} onClick={() => { setTab("signup"); setFormError(""); }}>Créer un compte</button>
        </div>
        <NoticeBox notice={authMessage ? { kind: "error", text: authMessage } : null} />
        <NoticeBox notice={success ? { kind: "ok", text: success } : null} />
        <NoticeBox notice={formError ? { kind: "error", text: formError } : null} />
        {tab === "login" ? (
          <form onSubmit={submitLogin} className="react-form">
            <h2>Connexion</h2>
            <button type="button" className="btn google react-full" onClick={() => void google("login")} disabled={busy}>Continuer avec Google</button>
            <div className="react-divider"><span>ou avec e-mail</span></div>
            <label>Adresse e-mail<input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
            <label>Mot de passe<input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
            <button className="btn react-full" disabled={busy}>{busy ? "Connexion…" : "Se connecter"}</button>
            <button type="button" className="react-text-button" disabled={busy} onClick={() => void sendPasswordReset()}>Mot de passe oublié ?</button>
            <button type="button" className="react-text-button" onClick={() => navigate("/suivi")}>Suivre une inscription avec son code</button>
          </form>
        ) : (
          <form onSubmit={submitSignup} className="react-form">
            <h2>Créer un compte</h2>
            <div className="react-choice-grid">
              <button type="button" className={accountType === "pelerin" ? "selected" : ""} onClick={() => setAccountType("pelerin")}>🕊️ <b>Compte pèlerin</b><small>Inscription et suivi de dossier</small></button>
              <button type="button" className={accountType === "admin" ? "selected" : ""} onClick={() => setAccountType("admin")}>🛡️ <b>Compte administrateur</b><small>Accès protégé au tableau de bord</small></button>
            </div>
            {accountType === "admin" ? (
              <div className="react-admin-signup">
                <p>La création administrateur est protégée par une autorisation définie côté serveur. Un compte Google vérifié et configuré par l’administrateur du projet Supabase est requis.</p>
                <button type="button" className="btn google react-full" onClick={() => void google("admin")} disabled={busy}>Créer le compte administrateur avec Google</button>
              </div>
            ) : (
              <>
                <button type="button" className="btn google react-full" onClick={() => void google("pelerin")} disabled={busy}>Créer un compte pèlerin avec Google</button>
                <div className="react-divider"><span>ou avec e-mail</span></div>
                <div className="react-form-row">
                  <label>Prénom<input autoComplete="given-name" required value={prenom} onChange={(event) => setPrenom(event.target.value)} /></label>
                  <label>Nom<input autoComplete="family-name" required value={nom} onChange={(event) => setNom(event.target.value)} /></label>
                </div>
                <label>Adresse e-mail<input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
                <label>Téléphone<input type="tel" autoComplete="tel" required value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="77 123 45 67" /></label>
                <label>Mot de passe<input type="password" autoComplete="new-password" minLength={8} required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
                <label>Confirmer le mot de passe<input type="password" autoComplete="new-password" required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /></label>
                <label className="react-check"><input type="checkbox" checked={acceptedTerms} onChange={(event) => setAcceptedTerms(event.target.checked)} /> J’accepte les conditions d’utilisation et le traitement des données pour la gestion du pèlerinage.</label>
                <button className="btn react-full" disabled={busy}>{busy ? "Création…" : "Créer mon compte pèlerin"}</button>
              </>
            )}
          </form>
        )}
      </Card>
    </div>
  );
}

function randomCode(pilgrimage: PilgrimageKey, year: number): string {
  const prefix = PILGRIMAGES[pilgrimage].prefix;
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  const suffix = Array.from(bytes, (byte) => (byte % 36).toString(36)).join("").toUpperCase();
  return `${prefix}-${year}-${suffix}`;
}

function recordPayload(record: PilgrimRecord) {
  return {
    code: record.code,
    user_id: record.uid || null,
    pel: record.pel,
    ed: record.ed,
    nom: record.nom,
    prenom: record.prenom,
    sexe: record.sexe || "",
    dob: record.dob,
    tel: record.tel,
    wa: record.wa || "",
    loc: record.loc || "",
    email: record.email || "",
    parish_id: record.par,
    ceb: record.ceb || "",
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
    paiement: record.paiement,
    dpay: record.dpay || null,
    statut: record.statut,
    motif: record.motif || "",
    created_at: record.at,
  };
}

export function RegistrationPage() {
  const navigate = useNavigate();
  const { user, publishedEdition, meta, records, setRecords } = useApp();
  const pilgrimage = publishedEdition?.pel || "POPENGUINE";
  const year = publishedEdition?.ed || new Date().getFullYear();
  const [form, setForm] = useState({
    prenom: "", nom: "", dob: "", sexe: "" as "" | "M" | "F", tel: "", email: user?.email || "",
    parish: "", transport: "bus" as "bus" | "bateau", emergency: "", emergencyPhone: "",
    guardian: "", guardianPhone: "", consent: false, mode: "especes", reference: "",
    guardianRelation: "", guardianSignature: "", accompanying: "", accompanyingPhone: "",
    photo: "", address: "", whatsapp: "", payerNumber: "", numberId: "",
    group: "", deanery: "", ceb: "", hebergement: false, repas: false, mobility: false,
    allergies: "", treatment: "", emergencySecond: "", piece: "", pieceNumber: "",
  });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [created, setCreated] = useState<PilgrimRecord | null>(null);
  const [offlineRecord, setOfflineRecord] = useState<PilgrimRecord | null>(null);
  const [offlineMessage, setOfflineMessage] = useState("");
  const tariff = meta.tarP[pilgrimage] || meta.tar;
  const price = (Number(tariff.badge) || 0) + (Number(tariff.transport) || 0) +
    (Number(tariff.hebergement) || 0) + (Number(tariff.repas) || 0);
  const age = calculateAge(form.dob, year);
  const item = PILGRIMAGES[pilgrimage];
  const hasPublishedEdition = Boolean(publishedEdition && year >= item.firstYear);
  const requiredPhoto = meta.photoReq !== false;
  const admission = registrationWindow(meta, pilgrimage, year);
  const isPaymentNumberAvailable = (number: LocalMeta["pn"][number], mode: string) =>
    number.op === mode &&
    isValidSenegalPhone(number.num) &&
    !number.manual &&
    (!number.cap || records
      .filter((record) => record.dpay?.numberId === number.id && record.dpay.status !== "rej" && record.statut !== "annulee")
      .reduce((sum, record) => sum + (record.dpay?.amount || 0), 0) + price <= number.cap);
  const availablePaymentNumbers = meta.pn.filter((number) => isPaymentNumberAvailable(number, form.mode));
  const update = (key: keyof typeof form, value: string | boolean) => setForm((current) => ({ ...current, [key]: value }));
  const changePaymentMode = (mode: string) => {
    const number = meta.pn.find((item) => isPaymentNumberAvailable(item, mode));
    setForm((current) => ({ ...current, mode, numberId: number ? String(number.id) : "" }));
  };

  async function choosePhoto(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setNotice({ kind: "error", text: "Choisissez un fichier image valide." });
      return;
    }
    const image = new Image();
    const source = URL.createObjectURL(file);
    image.onload = () => {
      const scale = Math.min(1, 600 / Math.max(image.width, image.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(image.width * scale);
      canvas.height = Math.round(image.height * scale);
      const context = canvas.getContext("2d");
      if (!context) {
        URL.revokeObjectURL(source);
        setNotice({ kind: "error", text: "Impossible de traiter cette photo." });
        return;
      }
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      update("photo", canvas.toDataURL("image/jpeg", 0.72));
      URL.revokeObjectURL(source);
    };
    image.onerror = () => {
      URL.revokeObjectURL(source);
      setNotice({ kind: "error", text: "Impossible de lire cette image." });
    };
    image.src = source;
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setNotice(null);
    if (user?.role !== "pelerin") {
      setNotice({ kind: "error", text: "Connectez-vous avec un compte pèlerin avant de vous inscrire." });
      navigate("/connexion", { state: { from: { pathname: "/inscription" } } });
      return;
    }
    if (!hasPublishedEdition || !publishedEdition) {
      setNotice({ kind: "error", text: "Aucune édition n’est publiée par l’administrateur pour le moment." });
      return;
    }
    if (!supabaseClient) {
      setNotice({ kind: "error", text: "Supabase n’est pas configuré. L’inscription n’a pas été enregistrée." });
      return;
    }
    if (!admission.open) {
      setNotice({ kind: "error", text: admission.message });
      return;
    }
    if (!isValidSenegalPhone(form.tel)) {
      setNotice({ kind: "error", text: "Saisissez un numéro de téléphone sénégalais valide." });
      return;
    }
    if (!isValidSenegalPhone(form.emergencyPhone)) {
      setNotice({ kind: "error", text: "Le numéro du contact d’urgence est obligatoire et doit être valide." });
      return;
    }
    if (age !== null && (age < 0 || age > 110 || (pilgrimage === "ENFANTS" && (age < 5 || age > 18)))) {
      setNotice({
        kind: "error",
        text: pilgrimage === "ENFANTS"
          ? "Le pèlerinage des enfants accueille les participants de 5 à 18 ans."
          : "La date de naissance n’est pas valide.",
      });
      return;
    }
    if (!form.parish) {
      setNotice({ kind: "error", text: "Choisissez votre paroisse." });
      return;
    }
    if (age !== null && age < 18) {
      if (!form.guardian.trim() || !isValidSenegalPhone(form.guardianPhone) || !form.guardianRelation || !form.consent || !form.guardianSignature.trim()) {
        setNotice({ kind: "error", text: "Pour un mineur, les coordonnées, le lien et la signature du représentant légal ainsi que son accord sont obligatoires." });
        return;
      }
      if (age < 12 && (!form.accompanying.trim() || !isValidSenegalPhone(form.accompanyingPhone))) {
        setNotice({ kind: "error", text: "Un adulte accompagnateur avec un numéro valide est obligatoire pour un enfant de moins de 12 ans." });
        return;
      }
      const signature = form.guardianSignature.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      const guardian = form.guardian.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      if (!signature.includes(guardian)) {
        setNotice({ kind: "error", text: "La signature électronique doit contenir le nom du représentant légal." });
        return;
      }
    }
    if (requiredPhoto && !form.photo) {
      setNotice({ kind: "error", text: "La photo est requise pour le badge de pèlerin." });
      return;
    }
    if (price > 0 && form.mode !== "especes" && !/^[A-Za-z0-9._-]{6,40}$/.test(form.reference.trim())) {
      setNotice({ kind: "error", text: "Saisissez une référence de paiement valide (6 à 40 caractères)." });
      return;
    }
    const selectedNumber = availablePaymentNumbers.find((number) => number.id === Number(form.numberId));
    if (price > 0 && form.mode !== "especes" && !selectedNumber) {
      setNotice({ kind: "error", text: `Aucun numéro ${form.mode === "wave" ? "Wave" : "Orange Money"} disponible. Contactez votre responsable.` });
      return;
    }
    if (price > 0 && form.mode !== "especes" && !isValidSenegalPhone(form.payerNumber)) {
      setNotice({ kind: "error", text: "Saisissez le numéro de téléphone utilisé pour payer." });
      return;
    }

    const parishId = Number(form.parish);
    const record: PilgrimRecord = {
      code: randomCode(pilgrimage, year),
      pel: pilgrimage,
      ed: year,
      nom: form.nom.trim().toLocaleUpperCase("fr-FR"),
      prenom: form.prenom.trim(),
      dob: form.dob,
      tel: normalizePhone(form.tel),
      par: parishId,
      sexe: form.sexe,
      statut: "en_attente",
      transport: item.transport === "bus" ? "bus" : form.transport,
      paiement: form.mode,
      at: new Date().toISOString(),
      uid: user.id,
      email: form.email.trim().toLowerCase(),
      loc: form.address.trim(),
      wa: form.whatsapp ? normalizePhone(form.whatsapp) : undefined,
      ceb: form.ceb.trim() || undefined,
      groupe: form.group.trim() || undefined,
      heb: form.hebergement,
      repas: form.repas,
      mob: form.mobility,
      allerg: form.allergies.trim() || undefined,
      trait: form.treatment.trim() || undefined,
      cu: form.emergency.trim(),
      cutel: normalizePhone(form.emergencyPhone),
      cu2: form.emergencySecond.trim() || undefined,
      piece: form.piece || undefined,
      piecen: form.pieceNumber.trim() || undefined,
      photo: form.photo || undefined,
      ...(age !== null && age < 18
        ? {
            tut: {
              nom: form.guardian.trim(),
              tel: normalizePhone(form.guardianPhone),
              lien: form.guardianRelation,
              consent: form.consent,
              sign: form.guardianSignature.trim(),
              acc: form.accompanying.trim(),
              accTel: normalizePhone(form.accompanyingPhone),
            },
          }
        : {}),
      ...(price > 0 && form.mode !== "especes"
        ? {
            dpay: {
              mode: form.mode === "orange_money" ? "orange_money" as const : "wave" as const,
              ref: form.reference.trim(),
              payer: normalizePhone(form.payerNumber),
              amount: price,
              numberId: selectedNumber?.id || 0,
              number: selectedNumber?.num || "",
              date: new Date().toISOString(),
              status: "pend" as const,
            },
          }
        : {}),
    };

    setBusy(true);
    try {
      const { error } = await supabaseClient.from("pilgrims").insert(recordPayload(record));
      if (error) throw error;
      setRecords((current) => [...current.filter((saved) => saved.code !== record.code), { ...record, remoteSync: "sent" }]);
      setCreated({ ...record, remoteSync: "sent" });
      setOfflineRecord(null);
      setNotice({ kind: "ok", text: "Inscription transmise à Supabase. Conservez votre code pour le suivi." });
    } catch (error) {
      setOfflineRecord(record);
      setNotice({
        kind: "error",
        text: error instanceof Error
          ? `Supabase n’a pas accepté l’inscription : ${error.message}. Le dossier n’est pas encore sauvegardé.`
          : "Supabase n’a pas accepté l’inscription.",
      });
    } finally {
      setBusy(false);
    }
  }

  function saveOffline() {
    if (!offlineRecord) return;
    const localRecord = { ...offlineRecord, remoteSync: "pending" as const };
    setRecords((current) => [...current.filter((saved) => saved.code !== localRecord.code), localRecord]);
    setCreated(localRecord);
    setOfflineRecord(null);
    setNotice({ kind: "info", text: "Le dossier est conservé sur cet appareil, mais n’a pas été transmis à Supabase." });
  }

  async function prepareOfflineMessage() {
    if (!created) return;
    const bytes = new TextEncoder().encode(JSON.stringify({ v: 1, t: Date.now(), recs: [created] }));
    let binary = "";
    bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
    const message = `POPDIG1:${btoa(binary)}`;
    setOfflineMessage(message);
    try {
      await navigator.clipboard.writeText(message);
      setNotice({ kind: "ok", text: "Message d’échange copié. Envoyez-le à votre responsable paroissial." });
    } catch (error) {
      setNotice({
        kind: "info",
        text: error instanceof Error
          ? `Sélectionnez puis copiez le message ci-dessous : ${error.message}`
          : "Sélectionnez puis copiez le message ci-dessous.",
      });
    }
  }

  if (created) {
    return (
      <div className="react-page react-content">
        <Card className="react-success-card">
          <span className="react-success-icon">✓</span>
          <h1>Inscription enregistrée</h1>
          <p>{created.remoteSync === "sent" ? "Votre dossier a été envoyé au serveur Supabase." : "Dossier conservé uniquement sur cet appareil; il reste à transmettre à Supabase."}</p>
          <div className="react-code">{created.code}</div>
          <p className="mu">Conservez ce code et le téléphone fourni pour consulter votre dossier.</p>
          <div className="react-actions">
            <button className="btn" onClick={() => navigate(`/suivi?code=${encodeURIComponent(created.code)}`)}>Suivre mon inscription</button>
            {created.remoteSync === "pending" && <button className="btn sec" onClick={() => void prepareOfflineMessage()}>Préparer un message pour mon responsable</button>}
            <button className="btn sec" onClick={() => setCreated(null)}>Nouvelle inscription</button>
          </div>
          {offlineMessage && <label className="react-form">Message d’échange<textarea rows={4} readOnly value={offlineMessage} onFocus={(event) => event.target.select()} /></label>}
        </Card>
      </div>
    );
  }

  if (!hasPublishedEdition || !publishedEdition) {
    return (
      <div className="react-page react-content">
        <PageTitle eyebrow="INSCRIPTION" title="Inscription non ouverte" detail="L’accès au formulaire dépend de l’édition publiée par l’administrateur." />
        <Card><h2>Aucun pèlerinage n’est encore défini</h2><p className="mu">Un administrateur doit choisir et publier un pèlerinage et son édition avant que les comptes pèlerins puissent s’inscrire.</p><button className="btn sec" onClick={() => navigate("/")}>Retour à l’accueil</button></Card>
      </div>
    );
  }

  return (
    <div className="react-page react-content">
      <PageTitle eyebrow="FORMULAIRE D’INSCRIPTION" title="Préparer votre pèlerinage" detail="Les champs marqués d’un astérisque sont obligatoires. Votre dossier est envoyé directement à Supabase." />
      <Card className="react-form-card">
        <NoticeBox notice={notice} />
        {!admission.open && <NoticeBox notice={{ kind: "error", text: admission.message }} />}
        <form className="react-form" onSubmit={(event) => void submit(event)}>
          <div className="react-subsection"><h3>Pèlerinage publié par l’administration</h3><p><b>{item.name}</b> · {item.place} · édition {year}</p></div>
          <div className="react-form-row">
            <label>Prénom *<input autoComplete="given-name" required value={form.prenom} onChange={(event) => update("prenom", event.target.value)} /></label>
            <label>Nom *<input autoComplete="family-name" required value={form.nom} onChange={(event) => update("nom", event.target.value)} /></label>
          </div>
          <div className="react-form-row">
            <label>Date de naissance *<input type="date" required value={form.dob} onChange={(event) => update("dob", event.target.value)} /></label>
            <label>Sexe<select value={form.sexe} onChange={(event) => update("sexe", event.target.value)}><option value="">Non précisé</option><option value="F">Féminin</option><option value="M">Masculin</option></select></label>
          </div>
          {age !== null && <p className="mu">Âge à l’édition {year} : {age} ans</p>}
          <div className="react-form-row">
            <label>Téléphone *<input type="tel" autoComplete="tel" required value={form.tel} onChange={(event) => update("tel", event.target.value)} placeholder="77 123 45 67" /></label>
            <label>E-mail<input type="email" autoComplete="email" value={form.email} onChange={(event) => update("email", event.target.value)} /></label>
          </div>
          <label>WhatsApp (facultatif)<input type="tel" value={form.whatsapp} onChange={(event) => update("whatsapp", event.target.value)} /></label>
          <label>Paroisse *<select required value={form.parish} onChange={(event) => update("parish", event.target.value)}><option value="">Choisir une paroisse</option>{PARISHES.map((parish) => <option key={parish.id} value={parish.id}>{parish.name} — {parish.locality}</option>)}</select></label>
          <label>Quartier ou adresse<input value={form.address} onChange={(event) => update("address", event.target.value)} /></label>
          {pilgrimage === "POPENGUINE" && <div className="react-form-row">
            <label>Doyenné
              <select value={form.deanery} onChange={(event) => update("deanery", event.target.value)}>
                <option value="">Choisir</option>{Array.from(new Set(PARISHES.map((parish) => parish.deanery))).map((deanery) => <option key={deanery}>{deanery}</option>)}
              </select>
            </label>
            <label>CEB (facultatif)<input value={form.ceb} onChange={(event) => update("ceb", event.target.value)} /></label>
          </div>}
          <label>Groupe, mouvement ou association (facultatif)<input value={form.group} onChange={(event) => update("group", event.target.value)} /></label>
          <h3>Transport et contact d’urgence</h3>
          {item.transport !== "bus" && <label>Transport<select value={form.transport} onChange={(event) => update("transport", event.target.value)}><option value="bus">Bus</option><option value="bateau">Bateau</option></select></label>}
          <div className="react-check-list">
            <label className="react-check"><input type="checkbox" checked={form.hebergement} onChange={(event) => update("hebergement", event.target.checked)} /> J’ai besoin d’hébergement</label>
            <label className="react-check"><input type="checkbox" checked={form.repas} onChange={(event) => update("repas", event.target.checked)} /> J’ai besoin de repas</label>
            <label className="react-check"><input type="checkbox" checked={form.mobility} onChange={(event) => update("mobility", event.target.checked)} /> Je demande une assistance à la mobilité</label>
          </div>
          <div className="react-form-row">
            <label>Nom du contact d’urgence *<input required value={form.emergency} onChange={(event) => update("emergency", event.target.value)} /></label>
            <label>Téléphone d’urgence *<input type="tel" required value={form.emergencyPhone} onChange={(event) => update("emergencyPhone", event.target.value)} placeholder="77 123 45 67" /></label>
          </div>
          <label>Second contact d’urgence (facultatif)<input value={form.emergencySecond} onChange={(event) => update("emergencySecond", event.target.value)} /></label>
          <div className="react-form-row">
            <label>Allergies (facultatif)<input value={form.allergies} onChange={(event) => update("allergies", event.target.value)} /></label>
            <label>Traitement ou indication utile (facultatif)<input value={form.treatment} onChange={(event) => update("treatment", event.target.value)} /></label>
          </div>
          {age !== null && age < 18 && (
            <div className="react-subsection">
              <h3>Autorisation parentale</h3>
              <label>Nom du parent ou représentant légal *<input required value={form.guardian} onChange={(event) => update("guardian", event.target.value)} /></label>
              <label>Téléphone du représentant légal *<input type="tel" required value={form.guardianPhone} onChange={(event) => update("guardianPhone", event.target.value)} /></label>
              <label>Lien avec le pèlerin<select required value={form.guardianRelation} onChange={(event) => update("guardianRelation", event.target.value)}><option value="">Choisir</option><option value="pere">Père</option><option value="mere">Mère</option><option value="tuteur">Tuteur légal</option><option value="autre">Autre représentant légal</option></select></label>
              {age < 12 && <div className="react-form-row">
                <label>Adulte accompagnateur *<input required value={form.accompanying} onChange={(event) => update("accompanying", event.target.value)} /></label>
                <label>Téléphone de l’accompagnateur *<input required type="tel" value={form.accompanyingPhone} onChange={(event) => update("accompanyingPhone", event.target.value)} /></label>
              </div>}
              <label className="react-check"><input type="checkbox" checked={form.consent} onChange={(event) => update("consent", event.target.checked)} /> J’autorise la participation au pèlerinage.</label>
              <label>Signature électronique (saisissez le nom du représentant légal) *<input required value={form.guardianSignature} onChange={(event) => update("guardianSignature", event.target.value)} /></label>
            </div>
          )}
          {requiredPhoto && <label>Photo pour le badge *<input type="file" accept="image/*" capture="user" required={!form.photo} onChange={(event) => void choosePhoto(event.target.files?.[0])} />{form.photo && <img className="react-photo-preview" src={form.photo} alt="Aperçu de la photo d’inscription" />}</label>}
          <div className="react-form-row">
            <label>Pièce d’identité (facultatif)<select value={form.piece} onChange={(event) => update("piece", event.target.value)}><option value="">Non renseignée</option><option value="cni">Carte nationale d’identité</option><option value="passeport">Passeport</option><option value="autre">Autre</option></select></label>
            <label>Numéro de pièce (facultatif)<input value={form.pieceNumber} onChange={(event) => update("pieceNumber", event.target.value)} /></label>
          </div>
          {price > 0 && (
            <div className="react-subsection">
              <h3>Paiement</h3>
              <p>Montant calculé : <b>{formatMoney(price)}</b></p>
              <label>Moyen de paiement<select value={form.mode} onChange={(event) => changePaymentMode(event.target.value)}><option value="especes">Espèces / auprès de la paroisse</option><option value="wave" disabled={!meta.pn.some((number) => number.op === "wave" && number.num && !number.manual)}>Wave</option><option value="orange_money" disabled={!meta.pn.some((number) => number.op === "orange_money" && number.num && !number.manual)}>Orange Money</option></select></label>
              {form.mode !== "especes" && <>
                <div className="react-payment-number">
                  {availablePaymentNumbers.length > 0 ? <>
                    <label>Numéro bénéficiaire<select value={form.numberId} onChange={(event) => update("numberId", event.target.value)}>{availablePaymentNumbers.map((number) => <option key={number.id} value={number.id}>{formatPhone(number.num)}{number.label ? ` — ${number.label}` : ""}</option>)}</select></label>
                    <p>Envoyez <b>{formatMoney(price)}</b> au numéro sélectionné via {form.mode === "wave" ? "Wave" : "Orange Money"}.</p>
                  </> : <p>Aucun numéro {form.mode === "wave" ? "Wave" : "Orange Money"} n’est actuellement disponible.</p>}
                </div>
                <label>Numéro utilisé pour le paiement *<input type="tel" required value={form.payerNumber} onChange={(event) => update("payerNumber", event.target.value)} /></label>
                <label>Référence de transaction *<input required value={form.reference} onChange={(event) => update("reference", event.target.value)} /></label>
              </>}
              <p className="mu">Le paiement mobile reste en attente de vérification par un responsable.</p>
            </div>
          )}
          <button className="btn react-full" disabled={busy || !admission.open}>{busy ? "Envoi en cours…" : "Confirmer l’inscription"}</button>
          {offlineRecord && <button type="button" className="btn sec react-full" onClick={saveOffline}>Conserver ce dossier uniquement sur cet appareil</button>}
        </form>
      </Card>
    </div>
  );
}

export function TrackingPage() {
  const { client } = useApp();
  const params = new URLSearchParams(window.location.search);
  const [code, setCode] = useState(params.get("code") || "");
  const [phone, setPhone] = useState("");
  const [record, setRecord] = useState<PilgrimRecord | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);

  async function lookup(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setNotice(null);
    setRecord(null);
    if (!client) {
      setNotice({ kind: "error", text: "Supabase n’est pas configuré." });
      setBusy(false);
      return;
    }
    try {
      const { data, error } = await client
        .from("pilgrims")
        .select("*")
        .eq("code", code.trim().toUpperCase())
        .eq("tel", normalizePhone(phone))
        .maybeSingle();
      if (error) throw error;
      const result = data ? fromSupabaseRecord(data as Record<string, unknown>) : null;
      if (!result) {
        setNotice({ kind: "error", text: "Aucune inscription ne correspond à ce code et à ce téléphone." });
      } else {
        setRecord(result);
      }
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? `Recherche impossible : ${error.message}` : "Recherche impossible." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="react-page react-content">
      <PageTitle eyebrow="SUIVI" title="Consulter mon inscription" detail="Le code et le numéro utilisé lors de l’inscription sont nécessaires." />
      <Card className="react-narrow-card">
        <NoticeBox notice={notice} />
        <form className="react-form" onSubmit={(event) => void lookup(event)}>
          <label>Code d’inscription<input required value={code} onChange={(event) => setCode(event.target.value)} placeholder="POP-ZIG-2026-…" /></label>
          <label>Téléphone<input type="tel" required value={phone} onChange={(event) => setPhone(event.target.value)} /></label>
          <button className="btn react-full" disabled={busy}>{busy ? "Recherche…" : "Consulter"}</button>
        </form>
      </Card>
      {record && <Card><h2>{record.prenom} {record.nom}</h2><p>Code : <b>{record.code}</b></p><p>Pèlerinage : {PILGRIMAGES[record.pel].name} · {record.ed}</p><p>Statut : <StatusBadge status={record.statut} /></p><p className="mu">Votre paiement et la validation finale sont confirmés par votre responsable.</p></Card>}
    </div>
  );
}

export function MySpacePage() {
  const navigate = useNavigate();
  const { user, records, meta, syncMyRecords } = useApp();
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const mine = records.filter((record) => record.uid === user?.id);
  const myCodes = new Set(mine.map((record) => record.code));
  const myPayments = meta.pay.filter((payment) => myCodes.has(payment.code) && !payment.ann);

  async function refresh() {
    setBusy(true);
    setNotice(null);
    try {
      const count = await syncMyRecords();
      setNotice({ kind: "ok", text: `${count} inscription(s) personnelle(s) chargée(s) depuis Supabase.` });
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? error.message : "Impossible de charger vos inscriptions." });
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => { void refresh(); }, []);

  return (
    <div className="react-page react-content">
      <PageTitle eyebrow="ESPACE PÈLERIN" title={`Bonjour ${user?.nom || ""}`} detail="Retrouvez ici vos inscriptions et leurs statuts." />
      <NoticeBox notice={notice} />
      <div className="react-actions"><button className="btn sec" onClick={() => navigate("/profil")}>Mon profil</button><button className="btn" onClick={() => navigate("/inscription")}>Nouvelle inscription</button></div>
      <div className="react-actions"><button className="btn sec" disabled={busy} onClick={() => void refresh()}>{busy ? "Actualisation…" : "Actualiser depuis Supabase"}</button></div>
      {mine.length === 0 ? <Card><h2>Aucun dossier pour le moment</h2><p className="mu">Après une inscription, votre dossier apparaîtra dans cet espace.</p></Card> : mine.map((record) => (
        <Card key={record.code} className="react-list-card">
          <div><span className="react-eyebrow">{PILGRIMAGES[record.pel].shortName} · {record.ed}</span><h2>{record.prenom} {record.nom}</h2><p>Code : <b>{record.code}</b></p></div>
          <StatusBadge status={record.statut} />
          <p className="mu">Paiement : {record.paiement || "à confirmer"} · Inscription le {new Date(record.at).toLocaleDateString("fr-FR")}</p>
        </Card>
      ))}
      <Card><h2>Mes paiements</h2>{myPayments.length
        ? myPayments.map((payment) => <div className="react-admin-row" key={payment.id}><div><b>{payment.code}</b><p className="mu">{new Date(payment.date).toLocaleDateString("fr-FR")} · {payment.mode}</p></div><b>{formatMoney(payment.montant)}</b></div>)
        : <p className="mu">Aucun règlement confirmé n’est associé à vos inscriptions chargées.</p>}</Card>
    </div>
  );
}

export function ProfilePage() {
  const { user, updateMyProfile } = useApp();
  const [prenom, setPrenom] = useState(user?.prenom || "");
  const [nom, setNom] = useState(user?.nomFamille || "");
  const [phone, setPhone] = useState(user?.phone || "");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (prenom.trim().length < 2 || nom.trim().length < 2) {
      setNotice({ kind: "error", text: "Le prénom et le nom doivent contenir au moins deux caractères." });
      return;
    }
    if (phone && !isValidSenegalPhone(phone)) {
      setNotice({ kind: "error", text: "Saisissez un numéro de téléphone sénégalais valide ou laissez le champ vide." });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      await updateMyProfile({ prenom, nom, phone });
      setNotice({ kind: "ok", text: "Votre profil a été mis à jour dans Supabase." });
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? error.message : "La mise à jour du profil a échoué." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="react-page react-content">
      <PageTitle eyebrow="MON COMPTE" title="Mon profil" detail="Modifiez uniquement les informations personnelles liées à votre compte." />
      <Card className="react-narrow-card"><NoticeBox notice={notice} /><form className="react-form" onSubmit={(event) => void save(event)}>
        <div className="react-form-row"><label>Prénom<input required value={prenom} onChange={(event) => setPrenom(event.target.value)} /></label><label>Nom<input required value={nom} onChange={(event) => setNom(event.target.value)} /></label></div>
        <label>Téléphone<input type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} /></label>
        <label>Adresse e-mail<input disabled value={user?.email || ""} /></label>
        <button className="btn" disabled={busy}>{busy ? "Enregistrement…" : "Enregistrer les modifications"}</button>
      </form></Card>
    </div>
  );
}

export function HistoryPage() {
  return (
    <div className="react-page react-content">
      <PageTitle eyebrow="À PROPOS" title="Pèlerinages et communautés" detail="Des rendez-vous de prière, de rencontre et de partage à travers la Casamance." />
      <Card><h2>Une plateforme pour plusieurs pèlerinages</h2><p>Cette plateforme accompagne les pèlerins et les équipes organisatrices dans la préparation des inscriptions, le suivi des dossiers et la coordination avec les paroisses.</p><p className="mu">Les dates, thèmes et modalités varient selon le pèlerinage et l’édition. Consultez les informations communiquées par votre paroisse avant de préparer votre dossier.</p></Card>
      <div className="react-grid">{Object.values(PILGRIMAGES).map((pilgrimage) => <Card key={pilgrimage.code}><h3>{pilgrimage.icon} {pilgrimage.shortName}</h3><p>{pilgrimage.name}</p><p className="mu">{pilgrimage.place}</p></Card>)}</div>
    </div>
  );
}

export function AdminHomePage() {
  const { user, records, syncFromSupabase } = useApp();
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const scoped = useScopedRecords(records, user);
  const pending = scoped.filter((record) => record.statut === "en_attente").length;
  const valid = scoped.filter((record) => record.statut === "validee").length;
  const pendingPayment = scoped.filter((record) => record.dpay?.status === "pend").length;

  async function refresh() {
    setBusy(true);
    setNotice(null);
    try {
      const result = await syncFromSupabase();
      setNotice({ kind: "ok", text: `Synchronisation terminée : ${result.added} nouveau(x) dossier(s), ${result.updated} actualisé(s), ${result.payments} paiement(s).` });
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? error.message : "Synchronisation impossible." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="react-page react-content">
      <PageTitle eyebrow={user?.role === "admin" ? "ADMINISTRATION GÉNÉRALE" : "ESPACE PAROISSIAL"} title="Tableau de bord" detail="Vue d’ensemble des inscriptions et des opérations à traiter." />
      <NoticeBox notice={notice} />
      <div className="react-actions"><button className="btn" disabled={busy} onClick={() => void refresh()}>{busy ? "Synchronisation…" : "Synchroniser avec Supabase"}</button></div>
      <div className="react-stat-grid">
        <Stat label="Dossiers visibles" value={scoped.length} />
        <Stat label="En attente" value={pending} />
        <Stat label="Validés" value={valid} />
        <Stat label="Paiements à contrôler" value={pendingPayment} />
      </div>
      <div className="react-grid">
        <AdminShortcut href="/admin/inscriptions" icon="📋" title="Inscriptions" detail="Consulter, rechercher et traiter les dossiers." />
        <AdminShortcut href="/admin/paiements" icon="💳" title="Paiements" detail="Suivre les déclarations et règlements." />
        <AdminShortcut href="/admin/documents" icon="📄" title="Documents" detail="Exporter les listes et imprimer les badges." />
        <AdminShortcut href="/admin/statistiques" icon="📊" title="Statistiques" detail="Suivre la répartition des dossiers." />
        <AdminShortcut href="/admin/structure" icon="⛪" title="Structures" detail="Voir les paroisses, doyennés et CEB." />
        <AdminShortcut href="/admin/transport" icon="🚌" title="Transport" detail="Préparer les listes logistiques." />
        <AdminShortcut href="/admin/echanges" icon="🔄" title="Échanges" detail="Transférer ou importer des inscriptions." />
        {user?.role === "admin" && <AdminShortcut href="/admin/equipe" icon="👥" title="Équipe" detail="Affecter les comptes et gérer leurs accès." />}
        {user?.role === "admin" && <AdminShortcut href="/admin/reglages" icon="⚙️" title="Réglages" detail="Gérer les éditions et les tarifs." />}
      </div>
      <Card><h2>Derniers dossiers reçus</h2>{scoped.slice().sort((a, b) => b.at.localeCompare(a.at)).slice(0, 6).map((record) => <RegistrationRow key={record.code} record={record} />)}{!scoped.length && <p className="mu">Aucune donnée chargée. Utilisez la synchronisation Supabase.</p>}</Card>
    </div>
  );
}

export function AdminRegistrationsPage() {
  const { user, records, meta, setRecords } = useApp();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busyCode, setBusyCode] = useState("");
  const scoped = useScopedRecords(records, user);
  const filtered = scoped.filter((record) => {
    const searchText = `${record.nom} ${record.prenom} ${record.tel} ${record.code}`.toLocaleLowerCase("fr");
    return (!search || searchText.includes(search.toLocaleLowerCase("fr"))) &&
      (!statusFilter || record.statut === statusFilter);
  });

  async function changeStatus(record: PilgrimRecord, status: RegistrationStatus) {
    if (!supabaseClient) return setNotice({ kind: "error", text: "Supabase n’est pas configuré." });
    if (status === "validee") {
      const tariff = meta.tarP[record.pel] || meta.tar;
      const due = (Number(tariff.badge) || 0) + (Number(tariff.transport) || 0) +
        (Number(tariff.hebergement) || 0) + (Number(tariff.repas) || 0);
      let paid = meta.pay
        .filter((payment) => payment.code === record.code && !payment.ann && !payment.rev)
        .reduce((sum, payment) => sum + payment.montant, 0);
      const declared = record.dpay;
      if (declared?.status === "ok" && !meta.pay.some((payment) => payment.code === record.code && payment.ref === declared.ref)) {
        paid += declared.amount;
      }
      if (due > 0 && paid < due) {
        setNotice({ kind: "error", text: `Validation impossible : reste à payer ${formatMoney(due - paid)}.` });
        return;
      }
    }
    setBusyCode(record.code);
    setNotice(null);
    try {
      const { error } = await supabaseClient.from("pilgrims").update({ statut: status }).eq("code", record.code);
      if (error) throw error;
      setRecords((current) => current.map((item) => item.code === record.code ? { ...item, statut: status } : item));
      setNotice({ kind: "ok", text: `Statut de ${record.prenom} ${record.nom} mis à jour.` });
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? `Mise à jour impossible : ${error.message}` : "Mise à jour impossible." });
    } finally {
      setBusyCode("");
    }
  }

  return (
    <div className="react-page react-content">
      <PageTitle eyebrow="GESTION" title="Inscriptions" detail="Les changements de statut sont enregistrés directement dans Supabase." />
      <Card>
        <NoticeBox notice={notice} />
        <div className="react-form-row">
          <label>Recherche<input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Nom, téléphone ou code" /></label>
          <label>Statut<select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="">Tous</option><option value="en_attente">En attente</option><option value="validee">Validée</option><option value="annulee">Annulée</option></select></label>
        </div>
        <p className="mu">{filtered.length} dossier(s)</p>
        {filtered.map((record) => (
          <div className="react-admin-row" key={record.code}>
            <div><span className="react-eyebrow">{PILGRIMAGES[record.pel].shortName} · {record.ed}</span><h3>{record.prenom} {record.nom}</h3><p className="mu">{record.code} · {formatPhone(record.tel)} · {PARISHES.find((parish) => parish.id === record.par)?.name || "Paroisse non renseignée"}</p></div>
            <StatusBadge status={record.statut} />
            <div className="react-actions">
              {record.statut !== "validee" && <button className="btn sm" disabled={busyCode === record.code} onClick={() => void changeStatus(record, "validee")}>Valider</button>}
              {record.statut !== "annulee" && <button className="btn sm sec" disabled={busyCode === record.code} onClick={() => void changeStatus(record, "annulee")}>Annuler</button>}
              {record.statut !== "en_attente" && <button className="btn sm sec" disabled={busyCode === record.code} onClick={() => void changeStatus(record, "en_attente")}>Remettre en attente</button>}
            </div>
          </div>
        ))}
      </Card>
    </div>
  );
}

export function AdminPaymentsPage() {
  const { user, records, meta, setMeta, setRecords } = useApp();
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busyCode, setBusyCode] = useState("");
  const [busyPaymentId, setBusyPaymentId] = useState<number | null>(null);
  const [modeFilter, setModeFilter] = useState("");
  const [closeDate, setCloseDate] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  });
  const scoped = useScopedRecords(records, user);
  const declared = scoped.filter((record) => record.dpay?.status === "pend");
  const verified = scoped.flatMap((record) =>
    meta.pay.filter((payment) => payment.code === record.code).map((payment) => ({ record, payment })),
  );
  const reversedIds = new Set(verified.map(({ payment }) => payment.rev).filter((id): id is number => Boolean(id)));
  const journal = verified.filter(({ payment }) => !modeFilter || payment.mode === modeFilter);
  const closeEntries = verified.filter(({ payment }) => {
    const date = new Date(payment.date);
    if (Number.isNaN(date.getTime())) return payment.date.slice(0, 10) === closeDate;
    const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    return day === closeDate;
  });
  const paymentModes: Array<[string, string]> = [
    ["especes", "Espèces"], ["wave", "Wave"], ["orange_money", "Orange Money"],
    ["virement", "Virement"], ["autre", "Autre"],
  ];

  function paymentReference(payment: PaymentRecord) {
    const year = payment.date.slice(0, 4) || String(new Date().getFullYear());
    return `REC-${year}-${String(payment.dbId || payment.id).padStart(5, "0")}`;
  }

  async function downloadReceipt(record: PilgrimRecord, payment: PaymentRecord) {
    try {
      const { jsPDF } = await import("jspdf");
      const document = new jsPDF({ unit: "mm", format: "a5" });
      const reference = paymentReference(payment);
      const date = new Date(payment.date);
      document.setFont("helvetica", "bold");
      document.setFontSize(18);
      document.text("RECU DE PAIEMENT", 14, 20);
      document.setFontSize(10);
      document.text(reference, 14, 29);
      document.setFont("helvetica", "normal");
      document.text(`Pelerin: ${record.prenom} ${record.nom}`, 14, 43);
      document.text(`Code: ${record.code}`, 14, 51);
      document.text(`Pelerinage: ${PILGRIMAGES[record.pel].shortName} · ${record.ed}`, 14, 59);
      document.text(`Nature: ${payment.type || "inscription"}`, 14, 67);
      document.text(`Moyen: ${payment.mode}${payment.ref ? ` · Ref. ${payment.ref}` : ""}`, 14, 75);
      document.text(`Date: ${Number.isNaN(date.getTime()) ? payment.date : date.toLocaleString("fr-FR")}`, 14, 83);
      document.setFont("helvetica", "bold");
      document.setFontSize(14);
      document.text(`Montant: ${formatMoney(payment.montant)}`, 14, 98);
      document.setFont("helvetica", "normal");
      document.setFontSize(9);
      document.text(payment.rev ? "Contre-passation du recu original." : "Document emis par la plateforme de gestion.", 14, 110);
      document.text(`Enregistre par: ${payment.by || "—"}`, 14, 118);
      document.save(`${payment.rev ? "contrepassation" : "recu"}-${reference}.pdf`);
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? `Création du reçu impossible : ${error.message}` : "Création du reçu impossible." });
    }
  }

  async function reversePayment(record: PilgrimRecord, payment: PaymentRecord) {
    if (!supabaseClient || !user) {
      setNotice({ kind: "error", text: "Connectez-vous pour contre-passer un paiement." });
      return;
    }
    if (!payment.dbId || payment.montant <= 0 || payment.ann || payment.rev || reversedIds.has(payment.dbId)) {
      setNotice({ kind: "error", text: "Cette écriture ne peut pas être contre-passée." });
      return;
    }
    if (!window.confirm(`Créer une contre-passation du reçu ${paymentReference(payment)} ? L’écriture d’origine sera conservée.`)) return;
    setBusyPaymentId(payment.id);
    setNotice(null);
    const date = new Date().toISOString();
    const reversalReference = `ANN-${payment.dbId}-${Date.now()}`;
    try {
      const { data, error } = await supabaseClient.from("payments").insert({
        code: payment.code,
        paid_at: date,
        type: payment.type || "inscription",
        montant: -Math.abs(payment.montant),
        mode: payment.mode,
        ref: reversalReference,
        note: `Contre-passation de ${paymentReference(payment)}`,
        nid: Number(payment.nid) || 0,
        auto: false,
        verif: true,
        ann: false,
        rev_id: payment.dbId,
        by_user: user.nom,
        vby: user.nom,
      }).select("id").single();
      if (error) throw error;

      setMeta((current) => ({
        ...current,
        seq: current.seq + 1,
        pay: [
          ...current.pay.map((item) => item.id === payment.id ? { ...item, ann: true } : item),
          {
            id: current.seq + 1,
            dbId: Number(data.id) || undefined,
            code: payment.code,
            date,
            type: payment.type || "inscription",
            montant: -Math.abs(payment.montant),
            mode: payment.mode,
            ref: reversalReference,
            note: `Contre-passation de ${paymentReference(payment)}`,
            by: user.nom,
            vby: user.nom,
            verif: true,
            rev: payment.dbId,
          },
        ],
      }));

      const { error: markError } = await supabaseClient.from("payments")
        .update({ ann: true })
        .eq("id", payment.dbId)
        .eq("code", record.code);
      if (markError) {
        setNotice({
          kind: "error",
          text: `La contre-passation a été enregistrée, mais le reçu original n’a pas pu être marqué : ${markError.message}. Le lien de contre-passation reste conservé.`,
        });
        return;
      }
      setNotice({ kind: "ok", text: `Contre-passation enregistrée pour ${paymentReference(payment)}. L’écriture d’origine est conservée.` });
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? `Contre-passation non enregistrée : ${error.message}` : "Contre-passation non enregistrée." });
    } finally {
      setBusyPaymentId(null);
    }
  }

  function exportJournal() {
    const quote = (value: string | number) => `"${String(value).replace(/"/g, '""')}"`;
    const rows = [
      ["Reçu", "Date", "Code", "Pèlerin", "Nature", "Moyen", "Référence", "Montant FCFA", "Statut", "Enregistré par"],
      ...journal.map(({ record, payment }) => [
        paymentReference(payment), payment.date, payment.code, `${record.prenom} ${record.nom}`,
        payment.type || "inscription", payment.mode, payment.ref || "", payment.montant,
        payment.rev ? "Contre-passation" : payment.ann || reversedIds.has(payment.dbId || -1) ? "Annulé" : "Enregistré",
        payment.by || "",
      ]),
    ];
    const blob = new Blob(["\uFEFF", rows.map((row) => row.map(quote).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `journal-paiements-${closeDate}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  async function downloadCashClose() {
    try {
      const { jsPDF } = await import("jspdf");
      const document = new jsPDF();
      document.setFont("helvetica", "bold");
      document.setFontSize(16);
      document.text("Cloture de caisse", 14, 18);
      document.setFont("helvetica", "normal");
      document.setFontSize(10);
      document.text(`Date: ${closeDate}`, 14, 27);
      let y = 40;
      let grandTotal = 0;
      paymentModes.forEach(([mode, label]) => {
        const entries = closeEntries.filter(({ payment }) => payment.mode === mode);
        const received = entries.filter(({ payment }) => payment.montant > 0).reduce((sum, { payment }) => sum + payment.montant, 0);
        const reversed = entries.filter(({ payment }) => payment.montant < 0).reduce((sum, { payment }) => sum + payment.montant, 0);
        const net = received + reversed;
        grandTotal += net;
        document.text(`${label}: ${entries.length} operation(s) · Encaisse: ${formatMoney(received)} · Annule: ${formatMoney(Math.abs(reversed))} · Net: ${formatMoney(net)}`, 14, y);
        y += 9;
        if (y > 270) {
          document.addPage();
          y = 20;
        }
      });
      document.setFont("helvetica", "bold");
      document.text(`Total net: ${formatMoney(grandTotal)}`, 14, y + 5);
      document.save(`cloture-caisse-${closeDate}.pdf`);
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? `Création de la clôture impossible : ${error.message}` : "Création de la clôture impossible." });
    }
  }

  async function verify(record: PilgrimRecord, accepted: boolean) {
    if (!supabaseClient) {
      setNotice({ kind: "error", text: "Supabase n’est pas configuré." });
      return;
    }
    if (!record.dpay) return;
    setBusyCode(record.code);
    setNotice(null);
    try {
      const declaration = { ...record.dpay, status: accepted ? "ok" as const : "rej" as const };
      const { error } = await supabaseClient
        .from("pilgrims")
        .update({ dpay: declaration })
        .eq("code", record.code);
      if (error) throw error;
      if (accepted) {
        const paidAt = declaration.date || new Date().toISOString();
        const paymentRow = {
          code: record.code,
          paid_at: paidAt,
          type: "inscription",
          montant: declaration.amount,
          mode: declaration.mode,
          ref: declaration.ref,
          note: `Paiement vérifié · payeur ${declaration.payer}`,
          nid: declaration.numberId,
          auto: false,
          verif: true,
          ann: false,
          by_user: user?.nom || "",
        };
        const { data: savedPayment, error: paymentError } = await supabaseClient
          .from("payments")
          .upsert([paymentRow], { onConflict: "code,paid_at,montant,mode,ref" })
          .select("id")
          .single();
        if (paymentError) throw paymentError;
        const tariff = meta.tarP[record.pel] || meta.tar;
        const due = (Number(tariff.badge) || 0) + (Number(tariff.transport) || 0) +
          (Number(tariff.hebergement) || 0) + (Number(tariff.repas) || 0);
        const newStatus = declaration.amount >= due ? "validee" : "en_attente";
        if (newStatus === "validee") {
          const { error: statusError } = await supabaseClient
            .from("pilgrims")
            .update({ statut: newStatus })
            .eq("code", record.code);
          if (statusError) throw statusError;
        }
        setMeta((current) => {
          const duplicate = current.pay.some((item) =>
            item.code === record.code &&
            item.date === paidAt &&
            item.montant === declaration.amount &&
            item.mode === declaration.mode &&
            item.ref === declaration.ref
          );
          if (duplicate) return current;
          const payment: PaymentRecord = {
            ...paymentRow,
            id: current.seq + 1,
            dbId: Number(savedPayment.id) || undefined,
            date: paidAt,
            by: user?.nom || "",
          };
          return { ...current, pay: [...current.pay, payment], seq: current.seq + 1 };
        });
        setRecords((current) => current.map((item) => item.code === record.code
          ? { ...item, dpay: declaration, statut: newStatus }
          : item));
        setNotice({ kind: "ok", text: newStatus === "validee" ? "Paiement confirmé et dossier validé." : "Paiement confirmé; le solde reste à régler." });
      } else {
        setRecords((current) => current.map((item) => item.code === record.code
          ? { ...item, dpay: declaration }
          : item));
        setNotice({ kind: "ok", text: "Déclaration de paiement rejetée." });
      }
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? error.message : "Mise à jour du paiement impossible." });
    } finally {
      setBusyCode("");
    }
  }

  async function addManualPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!supabaseClient) return setNotice({ kind: "error", text: "Supabase n’est pas configuré." });
    const formData = new FormData(form);
    const code = String(formData.get("code") || "").trim();
    const amount = Number(formData.get("amount"));
    const type = String(formData.get("type") || "inscription");
    const mode = String(formData.get("mode") || "especes");
    const ref = String(formData.get("ref") || "").trim();
    const record = scoped.find((item) => item.code === code);
    if (!record || !Number.isInteger(amount) || amount <= 0) {
      setNotice({ kind: "error", text: "Choisissez un dossier visible et saisissez un montant valide." });
      return;
    }
    if (!["inscription", "badge", "transport", "hebergement", "repas", "autre"].includes(type) ||
      !paymentModes.some(([allowedMode]) => allowedMode === mode)) {
      setNotice({ kind: "error", text: "La nature ou le moyen de paiement sélectionné est invalide." });
      return;
    }
    if ((mode === "wave" || mode === "orange_money") && ref.length < 4) {
      setNotice({ kind: "error", text: "La référence de transaction est obligatoire pour un paiement mobile." });
      return;
    }
    const payment: Omit<PaymentRecord, "id"> = {
      code,
      date: new Date().toISOString(),
      type,
      montant: amount,
      mode,
      ref,
      by: user?.nom || "",
      verif: true,
    };
    setNotice(null);
    try {
      const { data: savedPayment, error } = await supabaseClient.from("payments").insert({
        code: payment.code,
        paid_at: payment.date,
        type: payment.type,
        montant: payment.montant,
        mode: payment.mode,
        ref: payment.ref || "",
        note: payment.note || "",
        by_user: payment.by,
        verif: true,
      }).select("id").single();
      if (error) throw error;
      setMeta((current: LocalMeta) => ({
        ...current,
        seq: current.seq + 1,
        pay: [...current.pay, { ...payment, id: current.seq + 1, dbId: Number(savedPayment.id) || undefined }],
      }));
      setNotice({ kind: "ok", text: "Paiement enregistré dans Supabase." });
      form.reset();
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? `Paiement non enregistré : ${error.message}` : "Paiement non enregistré." });
    }
  }

  return (
    <div className="react-page react-content">
      <PageTitle eyebrow="COMPTABILITÉ" title="Paiements" detail="Vérifiez les déclarations Wave/Orange Money ou enregistrez un règlement manuel." />
      <NoticeBox notice={notice} />
      <Card><h2>Déclarations à contrôler ({declared.length})</h2>
        {declared.map((record) => <div className="react-admin-row" key={record.code}>
          <div><h3>{record.prenom} {record.nom}</h3><p className="mu">{record.code} · {record.dpay?.mode} · Réf. {record.dpay?.ref} · {formatMoney(record.dpay?.amount || 0)}</p></div>
          <div className="react-actions"><button className="btn sm" disabled={busyCode === record.code} onClick={() => void verify(record, true)}>Confirmer</button><button className="btn sm sec" disabled={busyCode === record.code} onClick={() => void verify(record, false)}>Rejeter</button></div>
        </div>)}
        {!declared.length && <p className="mu">Aucune déclaration de paiement en attente dans les dossiers chargés.</p>}
      </Card>
      <Card><h2>Enregistrer un paiement reçu</h2>
        <form className="react-form" onSubmit={(event) => void addManualPayment(event)}>
          <label>Dossier<select required name="code" defaultValue=""><option value="" disabled>Choisir une inscription</option>{scoped.map((record) => <option key={record.code} value={record.code}>{record.code} — {record.prenom} {record.nom}</option>)}</select></label>
          <div className="react-form-row"><label>Montant (FCFA)<input type="number" name="amount" min="1" required /></label><label>Nature<select name="type"><option value="inscription">Inscription</option><option value="badge">Badge</option><option value="transport">Transport</option><option value="hebergement">Hébergement</option><option value="repas">Repas</option><option value="autre">Autre</option></select></label></div>
          <label>Moyen<select name="mode"><option value="especes">Espèces</option><option value="wave">Wave</option><option value="orange_money">Orange Money</option><option value="virement">Virement</option></select></label>
          <label>Référence de transaction (obligatoire pour Wave/Orange Money)<input name="ref" /></label>
          <button className="btn">Enregistrer le paiement</button>
        </form>
      </Card>
      <Card>
        <h2>Soldes par pèlerin</h2>
        {scoped.filter((record) => record.statut !== "annulee").map((record) => {
          const tariff = meta.tarP[record.pel] || meta.tar;
          const due = ["badge", "transport", "hebergement", "repas"].reduce((sum, key) => sum + (Number(tariff[key]) || 0), 0);
          const paid = meta.pay.filter((payment) => payment.code === record.code).reduce((sum, payment) => sum + payment.montant, 0);
          return <div className="react-admin-row" key={record.code}>
            <div><b>{record.prenom} {record.nom}</b><p className="mu">{record.code} · Attendu {formatMoney(due)} · Réglé {formatMoney(paid)}</p></div>
            <b>{due > 0 ? paid >= due ? "Soldé" : `Reste ${formatMoney(due - paid)}` : "Tarif non défini"}</b>
          </div>;
        })}
        {!scoped.some((record) => record.statut !== "annulee") && <p className="mu">Aucun dossier actif dans ce périmètre.</p>}
      </Card>
      <Card>
        <h2>Clôture de caisse</h2>
        <label>Date à clôturer<input type="date" value={closeDate} onChange={(event) => setCloseDate(event.target.value)} /></label>
        {paymentModes.map(([mode, label]) => {
          const entries = closeEntries.filter(({ payment }) => payment.mode === mode);
          const received = entries.filter(({ payment }) => payment.montant > 0).reduce((sum, { payment }) => sum + payment.montant, 0);
          const reversed = entries.filter(({ payment }) => payment.montant < 0).reduce((sum, { payment }) => sum + payment.montant, 0);
          return <div className="react-admin-row" key={mode}>
            <b>{label}</b><span>{entries.length} opération(s)</span><span>Encaissé {formatMoney(received)}</span><span>Annulé {formatMoney(Math.abs(reversed))}</span><b>Net {formatMoney(received + reversed)}</b>
          </div>;
        })}
        <div className="react-actions"><button className="btn" onClick={() => void downloadCashClose()}>Télécharger la clôture PDF</button><button className="btn sec" onClick={exportJournal}>Exporter le journal CSV</button></div>
      </Card>
      <Card>
        <div className="react-admin-row">
          <h2>Journal des paiements ({journal.length})</h2>
          <label>Filtrer par moyen<select value={modeFilter} onChange={(event) => setModeFilter(event.target.value)}><option value="">Tous les moyens</option>{paymentModes.map(([mode, label]) => <option key={mode} value={mode}>{label}</option>)}</select></label>
        </div>
        {journal.slice().reverse().map(({ record, payment }) => {
          const wasReversed = Boolean(payment.dbId && reversedIds.has(payment.dbId));
          const canceled = payment.ann || wasReversed;
          return <div className="react-admin-row" key={`${payment.id}-${payment.code}`}>
            <div><b>{paymentReference(payment)} · {record.prenom} {record.nom}</b><p className="mu">{record.code} · {new Date(payment.date).toLocaleString("fr-FR")} · {payment.type || "inscription"} · {payment.mode}{payment.ref ? ` · Réf. ${payment.ref}` : ""}</p><p className="mu">{payment.rev ? "Contre-passation" : canceled ? "Reçu annulé (écriture conservée)" : payment.by ? `Enregistré par ${payment.by}` : "Enregistré"}</p></div>
            <b>{formatMoney(payment.montant)}</b>
            <div className="react-actions"><button className="btn sm sec" onClick={() => void downloadReceipt(record, payment)}>Télécharger reçu</button>
              {payment.montant > 0 && !payment.rev && !canceled && <button className="btn sm sec" disabled={!payment.dbId || busyPaymentId === payment.id} onClick={() => void reversePayment(record, payment)}>{busyPaymentId === payment.id ? "Contre-passation…" : "Contre-passer"}</button>}
            </div>
          </div>;
        })}
        {!journal.length && <p className="mu">Aucune écriture comptable chargée dans ce périmètre.</p>}
      </Card>
    </div>
  );
}

export function AdminTeamPage() {
  const { user, listStaffProfiles, updateStaffProfile } = useApp();
  const [profiles, setProfiles] = useState<StaffProfile[]>([]);
  const [drafts, setDrafts] = useState<Record<string, {
    role: AccountProfile["role"];
    parishId: number | null;
    status: StaffProfile["status"];
  }>>({});
  const [busyId, setBusyId] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);

  useEffect(() => {
    let active = true;
    void listStaffProfiles().then((rows) => {
      if (active) setProfiles(rows);
    }).catch((error: unknown) => {
      if (active) setNotice({
        kind: "error",
        text: error instanceof Error ? error.message : "Impossible de charger les profils.",
      });
    });
    return () => { active = false; };
  }, [listStaffProfiles]);

  function editProfile(profile: StaffProfile, field: "role" | "parishId" | "status", value: string) {
    const current = drafts[profile.user_id] || {
      role: profile.role,
      parishId: profile.parish_id,
      status: profile.status,
    };
    setDrafts((existing) => ({
      ...existing,
      [profile.user_id]: {
        ...current,
        [field]: field === "parishId" ? (Number(value) || null) : value,
      },
    }));
  }

  async function saveProfile(profile: StaffProfile) {
    const draft = drafts[profile.user_id];
    if (!draft) return;
    setBusyId(profile.user_id);
    setNotice(null);
    try {
      await updateStaffProfile(profile.user_id, draft.role, draft.parishId, draft.status);
      setProfiles((current) => current.map((item) => item.user_id === profile.user_id
        ? { ...item, role: draft.role, parish_id: draft.role === "paroisse" ? draft.parishId : null, status: draft.status }
        : item));
      setDrafts((current) => {
        const next = { ...current };
        delete next[profile.user_id];
        return next;
      });
      setNotice({ kind: "ok", text: `Profil de ${profile.display_name || profile.email || "l’utilisateur"} mis à jour.` });
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? error.message : "La modification du profil a échoué." });
    } finally {
      setBusyId("");
    }
  }

  return (
    <div className="react-page react-content">
      <PageTitle eyebrow="ÉQUIPE" title="Comptes et affectations" detail="Attribuez les accès et périmètres aux comptes déjà créés." />
      <NoticeBox notice={notice} />
      <Card><h2>Avant d’affecter un responsable</h2><p className="mu">La personne doit d’abord créer son propre compte pèlerin avec son adresse e-mail. Sélectionnez ensuite son rôle ici. Les changements sont enregistrés dans Supabase et soumis à ses règles d’accès.</p></Card>
      <Card>
        <h2>Profils enregistrés ({profiles.length})</h2>
        {profiles.map((profile) => {
          const draft = drafts[profile.user_id] || {
            role: profile.role,
            parishId: profile.parish_id,
            status: profile.status,
          };
          const isSelf = profile.user_id === user?.id;
          return (
            <div className="react-team-row" key={profile.user_id}>
              <div className="react-team-identity">
                <b>{profile.display_name || [profile.prenom, profile.nom].filter(Boolean).join(" ") || "Utilisateur"}</b>
                <span>{profile.email || "E-mail non renseigné"}{profile.phone ? ` · ${formatPhone(profile.phone)}` : ""}</span>
              </div>
              <label>Rôle<select disabled={isSelf} value={draft.role} onChange={(event) => editProfile(profile, "role", event.target.value)}>
                <option value="pelerin">Pèlerin</option>
                <option value="paroisse">Responsable paroissial</option>
                <option value="admin">Administrateur général</option>
              </select></label>
              {draft.role === "paroisse" && <label>Paroisse<select value={draft.parishId || ""} onChange={(event) => editProfile(profile, "parishId", event.target.value)}>
                <option value="">Choisir une paroisse</option>
                {PARISHES.map((parish) => <option key={parish.id} value={parish.id}>{parish.name} — {parish.locality}</option>)}
              </select></label>}
              <label>Accès<select disabled={isSelf} value={draft.status} onChange={(event) => editProfile(profile, "status", event.target.value)}>
                <option value="active">Actif</option>
                <option value="pending">En attente</option>
                <option value="disabled">Désactivé</option>
              </select></label>
              <button className="btn sm" disabled={isSelf || busyId === profile.user_id || !drafts[profile.user_id]} onClick={() => void saveProfile(profile)}>
                {busyId === profile.user_id ? "Enregistrement…" : "Enregistrer"}
              </button>
            </div>
          );
        })}
        {!profiles.length && !notice && <p className="mu">Aucun profil chargé.</p>}
      </Card>
    </div>
  );
}

export function AdminSettingsPage() {
  const { user, meta, setMeta, syncToSupabase, syncFromSupabase } = useApp();
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const [pilgrimage, setPilgrimage] = useState<PilgrimageKey>(
    (meta.pub?.pel && meta.pub.pel in PILGRIMAGES ? meta.pub.pel : "POPENGUINE") as PilgrimageKey,
  );
  const [year, setYear] = useState(meta.pub?.ed || new Date().getFullYear());
  const initialTariffs = meta.tarP[pilgrimage] || meta.tar;
  const [tariffs, setTariffs] = useState({
    badge: Number(initialTariffs.badge) || 0,
    transport: Number(initialTariffs.transport) || 0,
    hebergement: Number(initialTariffs.hebergement) || 0,
    repas: Number(initialTariffs.repas) || 0,
  });
  const windowKey = `${pilgrimage}:${year}`;
  const period = meta.win?.[windowKey] || { on: false, start: "", end: "" };
  const isAllowed = meta.openP?.[pilgrimage] ?? meta.open !== false;
  const [windowEnabled, setWindowEnabled] = useState(period.on);
  const [windowStart, setWindowStart] = useState(period.start || "");
  const [windowEnd, setWindowEnd] = useState(period.end || "");
  const [photoRequired, setPhotoRequired] = useState(meta.photoReq !== false);
  const [admissionAllowed, setAdmissionAllowed] = useState(isAllowed);
  const [shareLink, setShareLink] = useState("");
  const setTariff = (key: keyof typeof tariffs, value: string) => setTariffs((current) => ({ ...current, [key]: Number(value) || 0 }));
  const setPaymentNumber = (
    id: number,
    field: "num" | "label" | "cap" | "manual",
    value: string | boolean,
  ) => {
    setMeta((current) => ({
      ...current,
      pn: current.pn.map((number) => number.id !== id
        ? number
        : {
            ...number,
            [field]: field === "cap" ? Math.max(0, Number(value) || 0) : value,
          }),
    }));
  };

  function saveSettings(event: FormEvent) {
    event.preventDefault();
    if (user?.role !== "admin") {
      setNotice({ kind: "error", text: "Seul un administrateur général peut modifier la publication et les tarifs." });
      return;
    }
    if (windowStart && windowEnd && windowEnd < windowStart) {
      setNotice({ kind: "error", text: "La date de fin doit être postérieure ou égale à la date de début." });
      return;
    }
    const invalidNumber = meta.pn.find((number) =>
      number.num &&
      (!isValidSenegalPhone(number.num) ||
        (number.op === "orange_money" && !/^(77|78)/.test(normalizePhone(number.num))) ||
        (number.op === "wave" && !/^7[05678]/.test(normalizePhone(number.num)))),
    );
    if (invalidNumber) {
      setNotice({ kind: "error", text: `Le numéro ${invalidNumber.slot} ${invalidNumber.op === "wave" ? "Wave" : "Orange Money"} n’est pas valide.` });
      return;
    }
    setMeta((current) => ({
      ...current,
      pub: { pel: pilgrimage, ed: year },
      tarP: { ...current.tarP, [pilgrimage]: tariffs },
      openP: { ...current.openP, [pilgrimage]: admissionAllowed },
      win: {
        ...current.win,
        [windowKey]: { on: windowEnabled, start: windowStart, end: windowEnd },
      },
      photoReq: photoRequired,
      vmode: "manual",
    }));
    setNotice({ kind: "ok", text: "Édition, accès, période, photo et tarifs enregistrés. Synchronisez pour les publier sur Supabase." });
  }

  async function sync(direction: "up" | "down") {
    setBusy(true);
    setNotice(null);
    try {
      if (direction === "up") {
        const result = await syncToSupabase();
        setNotice({ kind: "ok", text: `${result.registrations} dossier(s) et ${result.payments} paiement(s) synchronisés vers Supabase.` });
      } else {
        const result = await syncFromSupabase();
        setNotice({ kind: "ok", text: `${result.added} nouveau(x) dossier(s), ${result.updated} actualisé(s), ${result.payments} paiement(s) récupérés.` });
      }
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? error.message : "Synchronisation impossible." });
    } finally {
      setBusy(false);
    }
  }

  function makeShareLink() {
    const editionKey = pilgrimage === "POPENGUINE" ? String(year) : `${pilgrimage}:${year}`;
    const edition = meta.ed?.[editionKey] || {};
    const period = meta.win?.[`${pilgrimage}:${year}`] || { on: false, start: "", end: "" };
    const shareConfig = {
      v: 1,
      p: pilgrimage,
      e: year,
      w: [period.on ? 1 : 0, period.start || "", period.end || ""],
      o: admissionAllowed ? 1 : 0,
      t: [tariffs.badge, tariffs.transport, tariffs.hebergement, tariffs.repas],
      n: meta.pn.map((number) => [
        number.id,
        number.op === "wave" ? "w" : "o",
        number.num,
        number.label,
        number.cap,
        number.manual ? 1 : 0,
      ]),
      d: meta.dn || 0,
      vm: 1,
      pr: photoRequired ? 1 : 0,
      ed: [edition.dates || "", edition.theme || ""],
    };
    const bytes = new TextEncoder().encode(JSON.stringify(shareConfig));
    let binary = "";
    bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
    const token = btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
    setShareLink(`${window.location.href.split("#")[0]}#c${token}`);
  }

  async function copyShareLink() {
    if (!shareLink) return;
    try {
      await navigator.clipboard.writeText(shareLink);
      setNotice({ kind: "ok", text: "Lien de configuration copié. Partagez-le aux pèlerins." });
    } catch (error) {
      setNotice({
        kind: "error",
        text: error instanceof Error ? `Copie impossible : ${error.message}` : "Copie impossible. Sélectionnez le lien manuellement.",
      });
    }
  }

  return (
    <div className="react-page react-content">
      <PageTitle eyebrow="CONFIGURATION" title="Réglages de l’édition" detail="Les paramètres sont publiés et sauvegardés dans Supabase après synchronisation." />
      <NoticeBox notice={notice} />
      <Card>
        <form className="react-form" onSubmit={saveSettings}>
          <label>Pèlerinage publié<select value={pilgrimage} onChange={(event) => {
            const value = event.target.value as PilgrimageKey;
            const nextKey = `${value}:${year}`;
            const nextPeriod = meta.win?.[nextKey] || { on: false, start: "", end: "" };
            setPilgrimage(value);
            setAdmissionAllowed(meta.openP?.[value] ?? meta.open !== false);
            setWindowEnabled(nextPeriod.on);
            setWindowStart(nextPeriod.start || "");
            setWindowEnd(nextPeriod.end || "");
            setPhotoRequired(meta.photoReq !== false);
            const saved = meta.tarP[value] || meta.tar;
            setTariffs({
              badge: Number(saved.badge) || 0,
              transport: Number(saved.transport) || 0,
              hebergement: Number(saved.hebergement) || 0,
              repas: Number(saved.repas) || 0,
            });
          }}>{Object.values(PILGRIMAGES).map((item) => <option key={item.code} value={item.code}>{item.name}</option>)}</select></label>
          <label>Année de l’édition<input type="number" min={new Date().getFullYear()} max={new Date().getFullYear() + 5} value={year} onChange={(event) => {
            const nextYear = Number(event.target.value);
            const nextPeriod = meta.win?.[`${pilgrimage}:${nextYear}`] || { on: false, start: "", end: "" };
            setYear(nextYear);
            setWindowEnabled(nextPeriod.on);
            setWindowStart(nextPeriod.start || "");
            setWindowEnd(nextPeriod.end || "");
          }} /></label>
          <div className="react-subsection">
            <h3>Période d’inscription</h3>
            <label className="react-check"><input type="checkbox" checked={admissionAllowed} onChange={(event) => setAdmissionAllowed(event.target.checked)} /> Les inscriptions sont autorisées pour ce pèlerinage</label>
            <label className="react-check"><input type="checkbox" checked={windowEnabled} onChange={(event) => setWindowEnabled(event.target.checked)} /> Appliquer des dates de début et de fin</label>
            <div className="react-form-row">
              <label>Ouverture<input type="date" disabled={!windowEnabled} value={windowStart} onChange={(event) => setWindowStart(event.target.value)} /></label>
              <label>Clôture<input type="date" disabled={!windowEnabled} value={windowEnd} onChange={(event) => setWindowEnd(event.target.value)} /></label>
            </div>
            <label className="react-check"><input type="checkbox" checked={photoRequired} onChange={(event) => setPhotoRequired(event.target.checked)} /> Rendre la photo obligatoire sur le badge</label>
            <p className="mu">Toute déclaration de paiement reste en attente jusqu’à vérification par un responsable. Une référence saisie par le pèlerin ne valide jamais le dossier automatiquement.</p>
          </div>
          <h3>Tarifs (FCFA)</h3>
          <div className="react-form-row">
            <label>Badge<input type="number" min="0" value={tariffs.badge} onChange={(event) => setTariff("badge", event.target.value)} /></label>
            <label>Transport<input type="number" min="0" value={tariffs.transport} onChange={(event) => setTariff("transport", event.target.value)} /></label>
          </div>
          <div className="react-form-row">
            <label>Hébergement<input type="number" min="0" value={tariffs.hebergement} onChange={(event) => setTariff("hebergement", event.target.value)} /></label>
            <label>Repas<input type="number" min="0" value={tariffs.repas} onChange={(event) => setTariff("repas", event.target.value)} /></label>
          </div>
          <div className="react-subsection">
            <h3>Numéros de paiement</h3>
            <p className="mu">Ces numéros sont inclus dans le lien de configuration à partager aux pèlerins. Les numéros marqués indisponibles ne seront pas proposés.</p>
            {meta.pn.map((number) => <div className="react-payment-number" key={number.id}>
              <b>{number.op === "wave" ? "Wave" : "Orange Money"} · numéro {number.slot}</b>
              <div className="react-form-row">
                <label>Numéro bénéficiaire<input type="tel" value={number.num} onChange={(event) => setPaymentNumber(number.id, "num", event.target.value)} placeholder="77 123 45 67" /></label>
                <label>Plafond (FCFA, facultatif)<input type="number" min="0" value={number.cap || ""} onChange={(event) => setPaymentNumber(number.id, "cap", event.target.value)} /></label>
              </div>
              <label>Bénéficiaire affiché<input maxLength={60} value={number.label} onChange={(event) => setPaymentNumber(number.id, "label", event.target.value)} /></label>
              <label className="react-check"><input type="checkbox" checked={number.manual} onChange={(event) => setPaymentNumber(number.id, "manual", event.target.checked)} /> Suspendre temporairement ce numéro</label>
            </div>)}
          </div>
          <button className="btn">Enregistrer les réglages</button>
        </form>
      </Card>
      <Card><h2>Partager la configuration publique</h2><p className="mu">Le lien transporte le pèlerinage, les dates, les tarifs et les numéros Wave/Orange Money définis. Les modifications doivent être enregistrées avant de générer un nouveau lien.</p><div className="react-actions"><button className="btn" onClick={makeShareLink}>Générer le lien public</button>{shareLink && <button className="btn sec" onClick={() => void copyShareLink()}>Copier le lien</button>}</div>{shareLink && <label className="react-form">Lien à partager<textarea rows={3} readOnly value={shareLink} onFocus={(event) => event.target.select()} /></label>}</Card>
      <Card><h2>Synchronisation Supabase</h2><p className="mu">Les opérations distantes respectent les politiques d’accès définies dans le projet Supabase. Toute erreur est affichée ici.</p><div className="react-actions"><button className="btn" disabled={busy} onClick={() => void sync("up")}>Envoyer les données locales</button><button className="btn sec" disabled={busy} onClick={() => void sync("down")}>Récupérer les données distantes</button></div></Card>
    </div>
  );
}

export function AdminExportsPage() {
  const { user, records } = useApp();
  const visible = useScopedRecords(records, user);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [pilgrimage, setPilgrimage] = useState("");
  const [edition, setEdition] = useState("");
  const editions = Array.from(new Set(visible
    .filter((record) => !pilgrimage || record.pel === pilgrimage)
    .map((record) => record.ed))).sort((a, b) => b - a);
  const filtered = visible.filter((record) =>
    (!pilgrimage || record.pel === pilgrimage) && (!edition || record.ed === Number(edition)),
  );
  function downloadCsv() {
    if (!filtered.length) {
      setNotice({ kind: "info", text: "Aucun dossier chargé à exporter. Synchronisez les données depuis le tableau de bord." });
      return;
    }
    const columns = ["Code", "Pèlerinage", "Édition", "Prénom", "Nom", "Date de naissance", "Téléphone", "Transport", "Doyenné", "Paroisse", "CEB", "Paiement", "Statut"];
    const quote = (value: string | number) => `"${String(value).replace(/"/g, '""')}"`;
    const rows = filtered.map((record) => [
      record.code,
      PILGRIMAGES[record.pel].name,
      record.ed,
      record.prenom,
      record.nom,
      record.dob,
      record.tel,
      record.transport,
      PARISHES.find((parish) => parish.id === record.par)?.deanery || "",
      PARISHES.find((parish) => parish.id === record.par)?.name || "",
      record.ceb || "",
      record.paiement || "",
      record.statut,
    ].map(quote).join(";"));
    const blob = new Blob(["\uFEFF", [columns.map(quote).join(";"), ...rows].join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `inscriptions-pelerinages-${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
    setNotice({ kind: "ok", text: `${filtered.length} dossier(s) exportés en CSV. Le fichier contient des données personnelles : partagez-le uniquement avec les personnes autorisées.` });
  }

  async function downloadRosterPdf() {
    if (!filtered.length) {
      setNotice({ kind: "info", text: "Aucun dossier à inclure dans les listes PDF." });
      return;
    }
    try {
      const { jsPDF } = await import("jspdf");
      const document = new jsPDF();
      const groups = PARISHES.map((parish) => [
        `${parish.name} — ${parish.locality}`,
        filtered.filter((record) => record.par === parish.id).slice().sort((a, b) => a.nom.localeCompare(b.nom, "fr")),
      ] as [string, PilgrimRecord[]]).filter(([, rows]) => rows.length > 0);
      const unassigned = filtered.filter((record) => !PARISHES.some((parish) => parish.id === record.par));
      if (unassigned.length) groups.push(["Paroisse non renseignée", unassigned]);
      let firstPage = true;
      groups.forEach(([parish, rows]) => {
        if (!firstPage) document.addPage();
        firstPage = false;
        let y = 18;
        const heading = () => {
          document.setFont("helvetica", "bold");
          document.setFontSize(14);
          document.text(`Liste des inscrits · ${parish}`, 14, y);
          y += 8;
          document.setFont("helvetica", "normal");
          document.setFontSize(9);
          document.text(`${rows.length} dossier(s) · ${pilgrimage ? PILGRIMAGES[pilgrimage as PilgrimageKey].shortName : "Tous les pèlerinages"} · ${edition || "Toutes éditions"}`, 14, y);
          y += 9;
        };
        heading();
        rows.forEach((record, index) => {
          if (y > 278) {
            document.addPage();
            y = 18;
            heading();
          }
          const line = `${index + 1}. ${record.prenom} ${record.nom} · ${record.code} · ${formatPhone(record.tel)} · ${record.transport} · ${record.statut}`;
          document.text(line.slice(0, 115), 14, y);
          y += 6;
        });
      });
      document.save(`listes-inscriptions-${new Date().toISOString().slice(0, 10)}.pdf`);
      setNotice({ kind: "ok", text: `Listes PDF préparées pour ${filtered.length} dossier(s).` });
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? `Création des listes PDF impossible : ${error.message}` : "Création des listes PDF impossible." });
    }
  }

  async function downloadWord() {
    if (!filtered.length) {
      setNotice({ kind: "info", text: "Aucun dossier à inclure dans le document Word." });
      return;
    }
    try {
      const JSZip = (await import("jszip")).default;
      const escapeXml = (value: string) => value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&apos;");
      const paragraph = (value: string, bold = false) =>
        `<w:p><w:r>${bold ? "<w:rPr><w:b/></w:rPr>" : ""}<w:t xml:space="preserve">${escapeXml(value)}</w:t></w:r></w:p>`;
      const rows = filtered.map((record, index) => paragraph(
        `${index + 1}. ${record.code} · ${record.prenom} ${record.nom} · ${record.dob} · ${formatPhone(record.tel)} · ${PARISHES.find((parish) => parish.id === record.par)?.name || "Paroisse non renseignée"} · ${record.transport} · ${record.statut}`,
      ));
      const zip = new JSZip();
      zip.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`);
      zip.file("_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
      zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraph("Liste des inscriptions aux pèlerinages", true)}${paragraph(`${filtered.length} dossier(s) · ${pilgrimage ? PILGRIMAGES[pilgrimage as PilgrimageKey].shortName : "Tous les pèlerinages"} · ${edition || "Toutes éditions"}`)}${rows.join("")}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="850" w:bottom="1134" w:left="850"/></w:sectPr></w:body></w:document>`);
      const blob = await zip.generateAsync({
        type: "blob",
        mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `inscriptions-pelerinages-${new Date().toISOString().slice(0, 10)}.docx`;
      anchor.click();
      URL.revokeObjectURL(url);
      setNotice({ kind: "ok", text: `Document Word préparé pour ${filtered.length} dossier(s).` });
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? `Création du document Word impossible : ${error.message}` : "Création du document Word impossible." });
    }
  }

  async function downloadBadges() {
    if (!filtered.length) {
      setNotice({ kind: "info", text: "Aucun dossier à inclure dans les badges." });
      return;
    }
    try {
      const { jsPDF } = await import("jspdf");
      const document = new jsPDF();
      filtered.forEach((record, index) => {
        const pageIndex = index % 8;
        if (index > 0 && pageIndex === 0) document.addPage();
        const column = pageIndex % 2;
        const row = Math.floor(pageIndex / 2);
        const x = 10 + column * 96;
        const y = 10 + row * 69;
        document.setFillColor(22, 57, 103);
        document.roundedRect(x, y, 91, 61, 3, 3, "F");
        document.setTextColor(255, 255, 255);
        document.setFont("helvetica", "bold");
        document.setFontSize(9);
        document.text(PILGRIMAGES[record.pel].shortName.toLocaleUpperCase("fr"), x + 5, y + 9);
        document.setFontSize(12);
        document.text(`${record.prenom} ${record.nom}`.slice(0, 32), x + 5, y + 24);
        document.setFontSize(8);
        document.text(`Edition ${record.ed}`, x + 5, y + 33);
        document.text(`Code: ${record.code}`, x + 5, y + 41);
        document.text(`Paroisse: ${PARISHES.find((parish) => parish.id === record.par)?.name || "—"}`.slice(0, 48), x + 5, y + 49);
        document.text(PARISHES.find((parish) => parish.id === record.par)?.locality || "", x + 5, y + 56);
      });
      document.save(`badges-pelerinage-${new Date().toISOString().slice(0, 10)}.pdf`);
      setNotice({ kind: "ok", text: `${filtered.length} badge(s) préparés dans un PDF.` });
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? `Génération des badges impossible : ${error.message}` : "Génération des badges impossible." });
    }
  }
  return (
    <div className="react-page react-content">
      <PageTitle eyebrow="DOCUMENTS" title="Exports et documents" detail="Préparez les listes de suivi des pèlerins." />
      <Card><NoticeBox notice={notice} /><h2>Liste des inscriptions</h2>
        <div className="react-form-row">
          <label>Pèlerinage<select value={pilgrimage} onChange={(event) => { setPilgrimage(event.target.value); setEdition(""); }}><option value="">Tous les pèlerinages</option>{Object.values(PILGRIMAGES).map((item) => <option key={item.code} value={item.code}>{item.shortName}</option>)}</select></label>
          <label>Édition<select value={edition} onChange={(event) => setEdition(event.target.value)}><option value="">Toutes les éditions</option>{editions.map((year) => <option key={year} value={year}>{year}</option>)}</select></label>
        </div>
        <p>{filtered.length} dossier(s) disponibles pour votre périmètre et ces filtres.</p>
        <div className="react-actions"><button className="btn" onClick={downloadCsv}>Télécharger la liste CSV</button><button className="btn sec" onClick={() => void downloadRosterPdf()}>Listes PDF par paroisse</button><button className="btn sec" onClick={() => void downloadWord()}>Télécharger Word</button><button className="btn sec" onClick={() => void downloadBadges()}>Générer tous les badges PDF</button></div>
        <p className="mu">Les exports contiennent des données personnelles. Ne les transmettez qu’aux responsables autorisés.</p>
      </Card>
      {filtered.slice(0, 10).map((record) => <BadgeCard key={record.code} record={record} />)}
    </div>
  );
}

export function AdminAnalyticsPage() {
  const { user, records } = useApp();
  const scoped = useScopedRecords(records, user);
  const active = scoped.filter((record) => record.statut !== "annulee");
  const rows = (counts: Array<[string, number]>) => counts.map(([label, count]) => (
    <div className="react-meter-row" key={label}>
      <span>{label}</span>
      <div><i style={{ width: `${active.length ? Math.max(2, count / active.length * 100) : 0}%` }} /></div>
      <b>{count}</b>
    </div>
  ));
  const statusCounts: Array<[string, number]> = [
    ["En attente", scoped.filter((record) => record.statut === "en_attente").length],
    ["Validées", scoped.filter((record) => record.statut === "validee").length],
    ["Annulées", scoped.filter((record) => record.statut === "annulee").length],
  ];
  const pilgrimageCounts = Object.values(PILGRIMAGES).map((pilgrimage) => [
    pilgrimage.shortName,
    scoped.filter((record) => record.pel === pilgrimage.code).length,
  ] as [string, number]);
  const parishCounts = PARISHES.map((parish) => [
    `${parish.name} — ${parish.locality}`,
    active.filter((record) => record.par === parish.id).length,
  ] as [string, number]).filter(([, count]) => count > 0).sort((a, b) => b[1] - a[1]).slice(0, 12);
  const genderCounts: Array<[string, number]> = [
    ["Femmes", active.filter((record) => record.sexe === "F").length],
    ["Hommes", active.filter((record) => record.sexe === "M").length],
    ["Non renseigné", active.filter((record) => !record.sexe).length],
  ];
  const ageGroups: Array<[string, number]> = [
    ["Moins de 13 ans", 0], ["13–17 ans", 0], ["18–25 ans", 0],
    ["26–39 ans", 0], ["40–59 ans", 0], ["60 ans et plus", 0], ["Âge inconnu", 0],
  ];
  active.forEach((record) => {
    const age = calculateAge(record.dob, record.ed);
    const group = age === null ? 6 : age < 13 ? 0 : age < 18 ? 1 : age < 26 ? 2 : age < 40 ? 3 : age < 60 ? 4 : 5;
    ageGroups[group][1] += 1;
  });
  const transportCounts: Array<[string, number]> = [
    ["Bus", active.filter((record) => record.transport === "bus").length],
    ["Bateau", active.filter((record) => record.transport === "bateau").length],
  ];

  return (
    <div className="react-page react-content">
      <PageTitle eyebrow="ANALYSES" title="Statistiques" detail="Indicateurs calculés sur les dossiers présents dans le périmètre autorisé." />
      <div className="react-stat-grid"><Stat label="Dossiers" value={scoped.length} /><Stat label="Dossiers actifs" value={active.length} /><Stat label="Validés" value={statusCounts[1][1]} /><Stat label="En attente" value={statusCounts[0][1]} /></div>
      <div className="react-grid">
        <Card><h2>Par statut</h2>{rows(statusCounts)}</Card>
        <Card><h2>Par pèlerinage</h2>{rows(pilgrimageCounts)}</Card>
      </div>
      <div className="react-grid">
        <Card><h2>Par genre</h2>{rows(genderCounts)}</Card>
        <Card><h2>Par tranche d’âge à l’édition</h2>{rows(ageGroups)}</Card>
        <Card><h2>Par transport</h2>{rows(transportCounts)}</Card>
      </div>
      <Card><h2>Paroisses les plus représentées</h2>{parishCounts.length ? rows(parishCounts) : <p className="mu">Aucune inscription paroissiale chargée.</p>}</Card>
    </div>
  );
}

export function AdminStructurePage() {
  const { user, records, meta, setMeta } = useApp();
  const [parishId, setParishId] = useState("");
  const [cebName, setCebName] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);
  const scoped = useScopedRecords(records, user);
  const active = scoped.filter((record) => record.statut !== "annulee");
  const deaneries = Array.from(new Set(PARISHES.map((parish) => parish.deanery)));

  function addCeb(event: FormEvent) {
    event.preventDefault();
    const name = cebName.trim();
    if (!parishId || name.length < 2) {
      setNotice({ kind: "error", text: "Choisissez une paroisse et saisissez un nom de CEB valide." });
      return;
    }
    const parish = Number(parishId);
    if (meta.ceb.some((ceb) => ceb.par === parish && ceb.nom.toLocaleLowerCase("fr") === name.toLocaleLowerCase("fr"))) {
      setNotice({ kind: "error", text: "Cette CEB est déjà enregistrée pour cette paroisse." });
      return;
    }
    setMeta((current) => ({ ...current, ceb: [...current.ceb, { par: parish, nom: name }] }));
    setCebName("");
    setNotice({ kind: "ok", text: "CEB ajoutée à la liste locale." });
  }

  return (
    <div className="react-page react-content">
      <PageTitle eyebrow="STRUCTURES" title="Diocèses, doyennés et paroisses" detail="Répartition des pèlerins selon la structure paroissiale." />
      <div className="react-stat-grid"><Stat label="Doyennés" value={deaneries.length} /><Stat label="Paroisses" value={PARISHES.length} /><Stat label="Pèlerins actifs" value={active.length} /><Stat label="CEB enregistrées" value={meta.ceb.length} /></div>
      {deaneries.map((deanery) => {
        const parishes = PARISHES.filter((parish) => parish.deanery === deanery);
        return <Card key={deanery}><h2>Doyenné de {deanery}</h2><div className="react-grid">{parishes.map((parish) => {
          const members = active.filter((record) => record.par === parish.id);
          const cebs = meta.ceb.filter((ceb) => ceb.par === parish.id);
          return <div className="react-parish-card" key={parish.id}><b>{parish.name}</b><span>{parish.locality}</span><strong>{members.length} pèlerin(s)</strong><small>{cebs.length} CEB enregistrée(s)</small></div>;
        })}</div></Card>;
      })}
      <Card><h2>Ajouter une CEB</h2><NoticeBox notice={notice} /><form className="react-form" onSubmit={addCeb}>
        <label>Paroisse<select required value={parishId} onChange={(event) => setParishId(event.target.value)}><option value="">Choisir une paroisse</option>{PARISHES.map((parish) => <option key={parish.id} value={parish.id}>{parish.name} — {parish.locality}</option>)}</select></label>
        <label>Nom de la CEB<input required value={cebName} onChange={(event) => setCebName(event.target.value)} /></label>
        <button className="btn">Ajouter la CEB</button>
      </form></Card>
    </div>
  );
}

export function AdminTransportPage() {
  const { user, records } = useApp();
  const scoped = useScopedRecords(records, user).filter((record) => record.statut !== "annulee");
  const bus = scoped.filter((record) => record.transport === "bus");
  const boat = scoped.filter((record) => record.transport === "bateau");
  return (
    <div className="react-page react-content">
      <PageTitle eyebrow="LOGISTIQUE" title="Transport des pèlerins" detail="Listes opérationnelles des pèlerins par moyen de transport." />
      <div className="react-stat-grid"><Stat label="Passagers en bus" value={bus.length} /><Stat label="Passagers en bateau" value={boat.length} /><Stat label="Hébergement demandé" value={scoped.filter((record) => record.heb).length} /><Stat label="Assistance mobilité" value={scoped.filter((record) => record.mob).length} /></div>
      {[["Bus", bus], ["Bateau", boat]].map(([label, passengers]) => (
        <Card key={label as string}><h2>{label as string} · {(passengers as PilgrimRecord[]).length} passager(s)</h2>{(passengers as PilgrimRecord[]).map((record) => <div className="react-admin-row" key={record.code}><div><b>{record.prenom} {record.nom}</b><p className="mu">{record.code} · {formatPhone(record.tel)} · {PARISHES.find((parish) => parish.id === record.par)?.locality || "Paroisse non renseignée"}</p></div><StatusBadge status={record.statut} /></div>)}</Card>
      ))}
    </div>
  );
}

export function AdminExchangesPage() {
  const { user, records, meta, setRecords } = useApp();
  const [message, setMessage] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);
  const scoped = useScopedRecords(records, user);

  function exportText() {
    const payload = {
      v: 1,
      t: Date.now(),
      recs: scoped.map((record) => ({
        ...record,
        photo: undefined,
        remoteSync: undefined,
      })),
      ...(user?.role === "admin"
        ? { pay: meta.pay.filter((payment) => scoped.some((record) => record.code === payment.code)) }
        : {}),
    };
    const bytes = new TextEncoder().encode(JSON.stringify(payload));
    let binary = "";
    bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
    const exchange = `POPDIG1:${btoa(binary)}`;
    setMessage(exchange);
    setNotice({ kind: "info", text: "Ce message contient des données personnelles. Transmettez-le uniquement au responsable concerné." });
  }

  async function copyText() {
    try {
      await navigator.clipboard.writeText(message);
      setNotice({ kind: "ok", text: "Message copié." });
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? `Copie impossible : ${error.message}` : "Copie impossible. Sélectionnez le texte manuellement." });
    }
  }

  function importText(event: FormEvent) {
    event.preventDefault();
    setNotice(null);
    const token = message.match(/POPDIG1:([A-Za-z0-9+/=]+)/)?.[1];
    if (!token) {
      setNotice({ kind: "error", text: "Aucun message POPDIG1 valide n’a été trouvé." });
      return;
    }
    try {
      const binary = atob(token);
      const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
      const payload = JSON.parse(new TextDecoder().decode(bytes)) as { recs?: unknown[] };
      if (!Array.isArray(payload.recs)) throw new Error("Le message ne contient pas de liste d’inscriptions.");
      const imported: PilgrimRecord[] = [];
      let duplicates = 0;
      let rejected = 0;
      payload.recs.slice(0, 5000).forEach((value) => {
        if (!value || typeof value !== "object") {
          rejected += 1;
          return;
        }
        const raw = value as Record<string, unknown>;
        const record = fromSupabaseRecord({
          ...raw,
          parish_id: raw.par,
          created_at: raw.at,
          user_id: raw.uid,
        });
        if (
          !record ||
          !/^(POP-ZIG|JMJ|TEM|ENF)-\d{4}-[A-Za-z0-9-]{3,24}$/.test(record.code) ||
          !/^\d{4}-\d{2}-\d{2}$/.test(record.dob) ||
          !isValidSenegalPhone(record.tel) ||
          record.ed < 2000 ||
          record.ed > 2099 ||
          (record.par !== 0 && !PARISHES.some((parish) => parish.id === record.par)) ||
          (user?.role === "paroisse" && record.par !== user.par)
        ) {
          rejected += 1;
          return;
        }
        if (records.some((saved) =>
          saved.code === record.code ||
          (saved.pel === record.pel && saved.ed === record.ed && saved.nom === record.nom &&
            saved.prenom === record.prenom && saved.dob === record.dob && saved.tel === record.tel)
        )) {
          duplicates += 1;
          return;
        }
        imported.push({ ...record, statut: "en_attente", remoteSync: "pending" });
      });
      if (imported.length) setRecords((current) => [...current, ...imported]);
      setNotice({
        kind: imported.length ? "ok" : "info",
        text: `${imported.length} inscription(s) importée(s) localement, ${duplicates} doublon(s) ignoré(s), ${rejected} entrée(s) invalide(s) ou hors périmètre. Ces données ne sont pas encore synchronisées avec Supabase.`,
      });
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? error.message : "Le message est illisible ou invalide." });
    }
  }

  return (
    <div className="react-page react-content">
      <PageTitle eyebrow="ÉCHANGES" title="Transfert et sauvegarde des inscriptions" detail="Importez ou exportez des messages entre pèlerins, paroisses et administration." />
      <NoticeBox notice={notice} />
      <Card><h2>Exporter {scoped.length} inscription(s)</h2><p className="mu">La photo n’est pas incluse. Le transfert s’effectue uniquement quand vous copiez ou partagez le texte.</p><div className="react-actions"><button className="btn" onClick={exportText}>Générer le message d’échange</button>{message.startsWith("POPDIG1:") && <button className="btn sec" onClick={() => void copyText()}>Copier</button>}</div>{message.startsWith("POPDIG1:") && <label className="react-form">Message d’échange<textarea rows={4} readOnly value={message} onFocus={(event) => event.target.select()} /></label>}</Card>
      <Card><h2>Importer un message reçu</h2><form className="react-form" onSubmit={importText}><label>Message POPDIG1<textarea rows={4} required value={message} onChange={(event) => setMessage(event.target.value)} placeholder="POPDIG1:…" /></label><button className="btn">Importer les inscriptions</button></form></Card>
    </div>
  );
}

export function HelpPage() {
  const navigate = useNavigate();
  const questions = [
    ["Comment m’inscrire ?", "Choisissez un pèlerinage, complétez le formulaire et gardez le code affiché à la fin. Les dossiers sont transmis au serveur lorsque la connexion Supabase est disponible."],
    ["Comment retrouver mon dossier ?", "Ouvrez « Mon suivi » puis saisissez le code d’inscription et le téléphone utilisés lors de la saisie."],
    ["Comment inscrire un enfant ?", "Pour les mineurs, renseignez le représentant légal, son téléphone et l’accord de participation. Les enfants de moins de 12 ans doivent également avoir un adulte accompagnateur."],
    ["Mon paiement est-il automatiquement confirmé ?", "Non. Une référence saisie dans le formulaire ne prouve pas le paiement. Un responsable doit contrôler la déclaration avant la validation du dossier."],
    ["Qui contacter en cas de problème ?", "Adressez-vous au responsable de votre paroisse ou au comité d’organisation du pèlerinage concerné."],
  ];
  return (
    <div className="react-page react-content">
      <PageTitle eyebrow="AIDE" title="Questions fréquentes" detail="Repères pour préparer et suivre votre pèlerinage." />
      {questions.map(([question, answer]) => <details className="card react-faq" key={question}><summary>{question}</summary><p>{answer}</p></details>)}
      <Card><h2>Vous avez encore besoin d’aide ?</h2><p className="mu">Contactez le responsable de votre paroisse.</p><button className="btn" onClick={() => navigate("/inscription")}>Reprendre mon inscription</button></Card>
    </div>
  );
}

function BadgeCard({ record }: { record: PilgrimRecord }) {
  async function makePdf() {
    const { jsPDF } = await import("jspdf");
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: [90, 55] });
    doc.setFillColor(22, 57, 103);
    doc.roundedRect(3, 3, 84, 49, 4, 4, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.text(PILGRIMAGES[record.pel].shortName.toLocaleUpperCase("fr"), 8, 12);
    doc.setFontSize(15);
    doc.text(`${record.prenom} ${record.nom}`.slice(0, 30), 8, 25);
    doc.setFontSize(9);
    doc.text(`Édition ${record.ed}`, 8, 33);
    doc.text(`Code : ${record.code}`, 8, 41);
    doc.text(`Paroisse : ${PARISHES.find((parish) => parish.id === record.par)?.name || "—"}`.slice(0, 50), 8, 47);
    doc.save(`badge-${record.code}.pdf`);
  }
  return   <Card className="react-badge-row"><div><h3>{record.prenom} {record.nom}</h3><p className="mu">{record.code} · {record.ed}</p></div><button className="btn sec" onClick={() => void makePdf()}>Télécharger badge PDF</button></Card>;
}

function useScopedRecords(records: PilgrimRecord[], user: AccountProfile | null) {
  return useMemo(
    () => user?.role === "paroisse" ? records.filter((record) => record.par === user.par) : records,
    [records, user],
  );
}

function PageTitle({ eyebrow, title, detail }: { eyebrow: string; title: string; detail: string }) {
  return <div className="react-page-title"><span className="react-eyebrow">{eyebrow}</span><h1>{title}</h1><p>{detail}</p></div>;
}

function StatusBadge({ status }: { status: RegistrationStatus }) {
  const label = status === "validee" ? "Validée" : status === "annulee" ? "Annulée" : "En attente";
  return <span className={`react-status ${status}`}>{label}</span>;
}

function Stat({ label, value }: { label: string; value: number }) {
  return <div className="react-stat"><span>{label}</span><b>{value}</b></div>;
}

function AdminShortcut({ href, icon, title, detail }: { href: string; icon: string; title: string; detail: string }) {
  const navigate = useNavigate();
  return <Card className="react-shortcut" onClick={() => navigate(href)}><span>{icon}</span><h2>{title}</h2><p className="mu">{detail}</p><b>Ouvrir →</b></Card>;
}

function RegistrationRow({ record }: { record: PilgrimRecord }) {
  return <div className="react-admin-row"><div><b>{record.prenom} {record.nom}</b><p className="mu">{record.code} · {formatPhone(record.tel)}</p></div><StatusBadge status={record.statut} /></div>;
}
