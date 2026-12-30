import { useEffect, useMemo, useState, type ChangeEvent, type CSSProperties, type FormEvent } from "react";
import type { ReactNode } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import {
  calculateAge,
  formatMoney,
  formatPhone,
  isValidSenegalPhone,
  normalizePhone,
  PARISHES,
  PILGRIMAGES,
  resolvePilgrimageKey,
  type AccountProfile,
  type CebRecord,
  type LocalMeta,
  type PaymentRecord,
  type PilgrimRecord,
  type PilgrimageKey,
  type RegistrationStatus,
} from "./domain";
import { fromSupabaseRecord, toPaymentRecord, useApp, type StaffProfile } from "./AppContext";
import { ensureCebForParish, supabaseClient } from "./supabaseClient";
import { readDraft, writeDraft, clearDraft } from "./storage";
import { exportPilgrimsGroupedPdf, formatAuditTitle } from "./pages/exportUtils";
import { CampaignFilterBar, useCampaignScope } from "./pages/campaignFilter";
import {
  PilgrimBadge,
  downloadBadgesBatchPdf,
  downloadSingleBadgePdf,
  printBadgesBatchPdf,
} from "./pages/BadgeView";
import egliseUrl from "../assets/eglise.jpg";

type Notice = { kind: "ok" | "error" | "info"; text: string };
type RegistrationWindow = { open: boolean; message: string };

function booleanSettings(value: unknown): Record<string, boolean> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, boolean] => typeof entry[1] === "boolean"),
  );
}

function registrationWindow(meta: LocalMeta, pilgrimage: PilgrimageKey, year: number): RegistrationWindow {
  const allowed = meta.openP?.[pilgrimage] ?? (meta.open !== false);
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

function PasswordField({
  label,
  value,
  onChange,
  autoComplete,
  required = false,
  minLength,
  describedBy,
  error,
  hint,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: string;
  required?: boolean;
  minLength?: number;
  describedBy?: string;
  error?: string;
  hint?: string;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="react-password-field">
      <label>{label}
        <input
          type={visible ? "text" : "password"}
          autoComplete={autoComplete}
          minLength={minLength}
          required={required}
          value={value}
          aria-invalid={Boolean(error)}
          aria-describedby={describedBy}
          onChange={(event) => onChange(event.target.value)}
        />
      </label>
      <label className="react-check react-show-pw">
        <input type="checkbox" checked={visible} onChange={(event) => setVisible(event.target.checked)} />
        Afficher le mot de passe
      </label>
      {error ? (
        <p id={describedBy} className="react-field-error" role="alert">{error}</p>
      ) : hint ? (
        <p id={describedBy} className="react-field-hint">{hint}</p>
      ) : null}
    </div>
  );
}

function canonicalStatus(status: RegistrationStatus): RegistrationStatus {
  if (status === "en_attente") return "soumis";
  if (status === "validee") return "valide";
  if (status === "annulee") return "annule";
  return status;
}

function isCancelled(status: RegistrationStatus): boolean {
  return canonicalStatus(status) === "annule";
}

function Card({ children, className = "", onClick, style }: { children: ReactNode; className?: string; onClick?: () => void; style?: CSSProperties }) {
  return <section className={`card ${className}`} style={style} onClick={onClick}>{children}</section>;
}

function roleHome(user: AccountProfile | null): string {
  if (user?.role === "admin" || user?.role === "paroisse") return "/admin/dashboard";
  if (user?.role === "responsable_ceb") {
    return user.status === "pending" ? "/responsable/activation" : "/responsable/dashboard";
  }
  return "/";
}

function requestedPath(state: unknown): string | null {
  if (!state || typeof state !== "object") return null;
  const from = (state as { from?: { pathname?: unknown } }).from;
  const pathname = from?.pathname;
  const search = (from as { search?: unknown } | undefined)?.search;
  return typeof pathname === "string" && pathname.startsWith("/") && !pathname.startsWith("//")
    ? `${pathname}${typeof search === "string" ? search : ""}`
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
  if (destination) {
    if (user.role === "admin" && !destination.startsWith("/admin")) destination = null;
    else if (user.role === "responsable_ceb" && !destination.startsWith("/responsable")) destination = null;
    else if (user.role === "pelerin" && destination !== "/pelerin/inscription") destination = null;
  }
  return destination || roleHome(user);
}

export function HomePage() {
  const navigate = useNavigate();
  const { publishedEdition, activeCampaign, user } = useApp();
  const currentPel = activeCampaign
    ? resolvePilgrimageKey(activeCampaign.pel, activeCampaign.title)
    : publishedEdition?.pel;
  const currentEd = activeCampaign?.edition_year || publishedEdition?.ed;
  const item = currentPel ? PILGRIMAGES[currentPel] : null;
  return (
    <div className="react-page">
      <section className="react-welcome">
        <div className="react-welcome-copy">
          <span className="react-eyebrow">PLATEFORME DES PÈLERINAGES · CASAMANCE</span>
          <h1>Bienvenue dans la plateforme des pèlerinages</h1>
          <p>Un seul espace pour découvrir les pèlerinages, préparer votre participation et suivre vos démarches.</p>
          <div className="react-actions">
            <button className="btn gold" onClick={() => navigate(user?.role === "pelerin" ? "/pelerin/inscription" : "/inscription")}>S’inscrire</button>
            <button className="btn ghost" onClick={() => navigate("/pelerinages")}>Découvrir les pèlerinages</button>
            {!user && <button className="btn ghost" onClick={() => navigate("/connexion")}>Connexion</button>}
            {user?.role === "pelerin" && <button className="btn ghost" onClick={() => navigate("/pelerin/dashboard")}>Mon suivi</button>}
            {user && user.role !== "pelerin" && <button className="btn ghost" onClick={() => navigate(roleHome(user))}>Mon espace</button>}
          </div>
        </div>
        <img className="react-welcome-photo" src={egliseUrl} alt="" aria-hidden="true" />
      </section>
      <div className="react-content">
        <Card className="react-current-event">
          <div>
            <span className="react-eyebrow">PÈLERINAGE À L’AFFICHE</span>
            <h2>{activeCampaign ? activeCampaign.title : item ? item.name : "Aucun pèlerinage ouvert"}</h2>
            <p className="mu">{activeCampaign ? `${item?.place || activeCampaign.title} · édition ${currentEd} · Inscriptions ouvertes` : item ? `${item.place} · édition ${currentEd}` : "L’administrateur doit d’abord ouvrir une campagne pour autoriser les inscriptions."}</p>
          </div>
          <button className="btn" onClick={() => navigate(user?.role === "pelerin" ? "/pelerin/inscription" : "/inscription")}>Préparer mon inscription</button>
        </Card>
        <div className="react-grid">
          {Object.values(PILGRIMAGES).map((pilgrimage) => (
            <Card
              key={pilgrimage.code}
              className="react-pilgrimage-card react-pel-tinted"
              style={{ ["--pel-accent" as string]: pilgrimage.hex, ["--pel-gold" as string]: pilgrimage.accent }}
            >
              <span className="react-event-code">{pilgrimage.prefix}</span>
              <h3>{pilgrimage.name}</h3>
              <p className="mu">{pilgrimage.place}</p>
              <button className="btn sec" onClick={() => navigate(`/historique?pel=${pilgrimage.code}`)}>En savoir plus</button>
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
          <Card
            key={pilgrimage.code}
            className="react-event-card react-pel-tinted"
            style={{ ["--pel-accent" as string]: pilgrimage.hex, ["--pel-gold" as string]: pilgrimage.accent }}
          >
            <span className="react-event-code">{pilgrimage.prefix}</span>
            <h2>{pilgrimage.name}</h2>
            <p><b>Lieu :</b> {pilgrimage.place}</p>
            <p className="mu">Une démarche de foi, de rencontre et de partage, organisée avec les communautés de la région.</p>
            <div className="react-row-actions">
              <button className="btn" onClick={() => navigate("/inscription")}>S’inscrire</button>
              <button className="btn sec" onClick={() => navigate(`/historique?pel=${pilgrimage.code}`)}>Découvrir</button>
            </div>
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
    user, signIn, signUpPilgrim, signUpAdmin, signUpResponsable, startGoogle, authMessage, setAuthMessage,
    passwordRecoveryMode, requestPasswordReset, updatePassword,
  } = useApp();
  const [tab, setTab] = useState<"login" | "signup">("login");
  const [accountType, setAccountType] = useState<"pelerin" | "responsable_ceb" | "admin">("pelerin");
  const [respParishId, setRespParishId] = useState("");
  const [respCustomCeb, setRespCustomCeb] = useState("");
  const [respMotif, setRespMotif] = useState("");
  const [formError, setFormError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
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
  const [approvalModal, setApprovalModal] = useState<{ email: string; cebName: string } | null>(null);
  const [respStatusHint, setRespStatusHint] = useState<"pending" | "rejected" | null>(null);

  useEffect(() => {
    if (user && !passwordRecoveryMode) navigate(loginDestination(location.state, user), { replace: true });
  }, [location.state, navigate, passwordRecoveryMode, user]);

  useEffect(() => {
    setRespStatusHint(null);
    const trimmed = email.trim().toLowerCase();
    if (tab !== "login" || !supabaseClient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void supabaseClient!.rpc("check_responsable_approval_status", { p_email: trimmed }).then(({ data, error }) => {
        if (!active || error || !data || typeof data !== "object") return;
        const result = data as { status?: string; ceb_name?: string };
        if (result.status === "approved") {
          const seenKey = `pop_resp_approved_${trimmed}`;
          let alreadySeen = false;
          try { alreadySeen = sessionStorage.getItem(seenKey) === "1"; } catch { /* ignore */ }
          if (!alreadySeen) {
            setApprovalModal({ email: trimmed, cebName: result.ceb_name || "" });
          }
        } else if (result.status === "pending") {
          setRespStatusHint("pending");
        } else if (result.status === "rejected") {
          setRespStatusHint("rejected");
        }
      });
    }, 450);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [email, tab]);

  function closeApprovalModal() {
    if (approvalModal) {
      try { sessionStorage.setItem(`pop_resp_approved_${approvalModal.email}`, "1"); } catch { /* ignore */ }
    }
    setApprovalModal(null);
  }

  function clearFieldError(name: string) {
    setFieldErrors((current) => {
      if (!current[name]) return current;
      const next = { ...current };
      delete next[name];
      return next;
    });
  }

  async function submitLogin(event: FormEvent) {
    event.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (!email.trim()) nextErrors.loginEmail = "Saisissez votre adresse e-mail.";
    if (!password) nextErrors.loginPassword = "Saisissez votre mot de passe.";
    setFieldErrors(nextErrors);
    setFormError("");
    setAuthMessage("");
    if (Object.keys(nextErrors).length > 0) return;
    setBusy(true);
    try {
      const account = await signIn(email, password);
      navigate(loginDestination(location.state, account), { replace: true });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Connexion impossible.";
      const lowered = message.toLowerCase();
      if (lowered.includes("mot de passe") || lowered.includes("identifiants") || lowered.includes("e-mail ou mot de passe")) {
        setFieldErrors({ loginPassword: message });
      } else {
        setFormError(message);
      }
    } finally {
      setBusy(false);
    }
  }

  async function submitSignup(event: FormEvent) {
    event.preventDefault();
    setFormError("");
    setSuccess("");
    const nextErrors: Record<string, string> = {};
    if (!prenom.trim()) nextErrors.prenom = "Le prénom est obligatoire.";
    if (!nom.trim()) nextErrors.nom = "Le nom est obligatoire.";
    if (!email.trim()) nextErrors.signupEmail = "L'adresse e-mail est obligatoire.";
    if (!isValidSenegalPhone(phone)) nextErrors.phone = "Saisissez un numéro de téléphone sénégalais valide (ex : 77 123 45 67).";
    if (password.length < 8) nextErrors.password = "Le mot de passe doit contenir au moins 8 caractères.";
    if (password !== confirmPassword) nextErrors.confirmPassword = "Les mots de passe ne correspondent pas.";
    if (accountType === "responsable_ceb") {
      if (!respParishId) nextErrors.respParishId = "Choisissez la paroisse de votre CEB.";
      if (!respCustomCeb.trim()) nextErrors.respCustomCeb = "Indiquez le nom de votre CEB.";
    }
    if (!acceptedTerms) nextErrors.acceptedTerms = "Vous devez accepter les conditions d'utilisation.";
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      setFormError("Veuillez corriger les champs indiqués.");
      return;
    }
    setBusy(true);
    try {
      const message = accountType === "admin"
        ? await signUpAdmin({ prenom, nom, email, phone, password })
        : accountType === "responsable_ceb"
          ? await signUpResponsable({
              prenom,
              nom,
              email,
              phone,
              password,
              parishId: respParishId ? Number(respParishId) : null,
              cebId: null,
              cebName: respCustomCeb.trim(),
              motif: respMotif.trim(),
            })
          : await signUpPilgrim({ prenom, nom, email, phone, password });
      setSuccess(message);
      setTab("login");
      setPassword("");
      setConfirmPassword("");
      setFieldErrors({});
    } catch (error) {
      const message = error instanceof Error ? error.message : "Création du compte impossible.";
      setFormError(message);
      const lowered = message.toLowerCase();
      if (lowered.includes("e-mail") || lowered.includes("compte existe")) {
        setFieldErrors((current) => ({ ...current, signupEmail: message }));
      }
    } finally {
      setBusy(false);
    }
  }

  async function google(intent: "login" | "pelerin" | "admin") {
    setFormError("");
    setAuthMessage("");
    setFieldErrors({});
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
    const nextErrors: Record<string, string> = {};
    if (recoveryPassword.length < 8) nextErrors.recoveryPassword = "Le mot de passe doit contenir au moins 8 caractères.";
    if (recoveryPassword !== recoveryConfirmation) nextErrors.recoveryConfirmation = "Les mots de passe ne correspondent pas.";
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    setBusy(true);
    try {
      await updatePassword(recoveryPassword);
      setRecoveryPassword("");
      setRecoveryConfirmation("");
      setFieldErrors({});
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
    const nextErrors: Record<string, string> = {};
    if (!email.trim()) nextErrors.loginEmail = "Saisissez votre adresse e-mail pour recevoir le lien.";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) nextErrors.loginEmail = "Saisissez une adresse e-mail valide.";
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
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
          <form className="react-form" onSubmit={(event) => void submitPasswordReset(event)} noValidate>
            <PasswordField label="Nouveau mot de passe" value={recoveryPassword} autoComplete="new-password" minLength={8} required describedBy={fieldErrors.recoveryPassword ? "recovery-password-error" : undefined} error={fieldErrors.recoveryPassword} onChange={(value) => { setRecoveryPassword(value); clearFieldError("recoveryPassword"); }} />
            <PasswordField label="Confirmer le mot de passe" value={recoveryConfirmation} autoComplete="new-password" required describedBy={fieldErrors.recoveryConfirmation ? "recovery-confirm-error" : undefined} error={fieldErrors.recoveryConfirmation} onChange={(value) => { setRecoveryConfirmation(value); clearFieldError("recoveryConfirmation"); }} />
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
        <p>Connectez-vous pour retrouver votre dossier ou créez un compte selon votre rôle dans l’organisation du pèlerinage.</p>
        <div className="react-auth-points">
          <div className="react-auth-point">
            <b>Pèlerin</b>
            <span>Inscription en ligne, déclaration Wave ou Orange Money et suivi de dossier.</span>
          </div>
          <div className="react-auth-point">
            <b>Responsable</b>
            <span>Vérification des paiements, validation des pèlerins et export des listes de votre CEB.</span>
          </div>
          <div className="react-auth-point">
            <b>Administration diocésaine</b>
            <span>Ouverture des campagnes, supervision des CEB et pilotage global.</span>
          </div>
        </div>
      </div>
      <Card className="react-auth-card">
        <div className="react-tabs">
          <button type="button" className={tab === "login" ? "active" : ""} onClick={() => { setTab("login"); setFormError(""); setFieldErrors({}); }}>Connexion</button>
          <button type="button" className={tab === "signup" ? "active" : ""} onClick={() => { setTab("signup"); setFormError(""); setFieldErrors({}); }}>Créer un compte</button>
        </div>
        <NoticeBox notice={authMessage ? { kind: "error", text: authMessage } : null} />
        <NoticeBox notice={success ? { kind: "ok", text: success } : null} />
        <NoticeBox notice={formError ? { kind: "error", text: formError } : null} />
        {tab === "login" ? (
          <form onSubmit={(e) => void submitLogin(e)} className="react-form" noValidate>
            <h2>Connexion</h2>
            <button type="button" className="btn google react-full" onClick={() => void google("login")} disabled={busy}>
              <GoogleIcon />
              Continuer avec Google
            </button>
            <div className="react-divider"><span>ou avec e-mail</span></div>
            <label>Adresse e-mail
              <input type="email" autoComplete="email" required value={email} aria-invalid={Boolean(fieldErrors.loginEmail)} aria-describedby={fieldErrors.loginEmail ? "login-email-error" : undefined} onChange={(event) => { setEmail(event.target.value); clearFieldError("loginEmail"); }} />
            </label>
            {fieldErrors.loginEmail && <p id="login-email-error" className="react-field-error" role="alert">{fieldErrors.loginEmail}</p>}
            {respStatusHint === "pending" && (
              <div className="react-notice info">Votre demande de compte Responsable est en attente de validation par l'administrateur.</div>
            )}
            {respStatusHint === "rejected" && (
              <div className="react-notice error">Votre demande de compte Responsable a été refusée par l’administrateur.</div>
            )}
            <PasswordField label="Mot de passe" value={password} autoComplete="current-password" required describedBy={fieldErrors.loginPassword ? "login-password-error" : undefined} error={fieldErrors.loginPassword} onChange={(value) => { setPassword(value); clearFieldError("loginPassword"); }} />
            <button className="btn react-full" disabled={busy}>{busy ? "Connexion…" : "Se connecter"}</button>
            <button type="button" className="react-text-button" disabled={busy} onClick={() => void sendPasswordReset()}>Mot de passe oublié ?</button>
          </form>
        ) : (
          <form onSubmit={(e) => void submitSignup(e)} className="react-form" noValidate>
            <h2>Créer un compte</h2>
            <div className="react-choice-grid">
              <button type="button" className={accountType === "pelerin" ? "selected" : ""} onClick={() => { setAccountType("pelerin"); setFieldErrors({}); }}><b>Compte pèlerin</b><small>Inscription et suivi</small></button>
              <button type="button" className={accountType === "responsable_ceb" ? "selected" : ""} onClick={() => { setAccountType("responsable_ceb"); setFieldErrors({}); }}><b>Responsable</b><small>Validation & gestion CEB</small></button>
              <button type="button" className={accountType === "admin" ? "selected" : ""} onClick={() => { setAccountType("admin"); setFieldErrors({}); }}><b>Administrateur</b><small>Accès protégé</small></button>
            </div>
            {accountType === "responsable_ceb" && (
              <div className="react-notice info">
                Votre compte sera créé avec le statut <b>« En attente de validation »</b>. L’administrateur vérifiera votre demande et activera directement votre accès.
              </div>
            )}
            {accountType === "admin" && (
              <div className="react-notice info">
                Création simplifiée du compte <b>Administrateur</b> (strictement limitée à <b>3 administrateurs maximum</b> sur la plateforme).
              </div>
            )}
            {accountType === "pelerin" && (
              <>
                <button type="button" className="btn google react-full" onClick={() => void google("pelerin")} disabled={busy}>
                  <GoogleIcon />
                  Créer un compte pèlerin avec Google
                </button>
                <div className="react-divider"><span>ou avec e-mail</span></div>
              </>
            )}
            {accountType === "responsable_ceb" && (
              <>
                <div className="react-form-row">
                  <label>Paroisse de la CEB *
                    <select required value={respParishId} aria-invalid={Boolean(fieldErrors.respParishId)} aria-describedby={fieldErrors.respParishId ? "resp-parish-error" : undefined} onChange={(e) => { setRespParishId(e.target.value); clearFieldError("respParishId"); }}>
                      <option value="">Choisir une paroisse</option>
                      {PARISHES.map((p) => <option key={p.id} value={p.id}>{p.name} — {p.locality}</option>)}
                    </select>
                  </label>
                  <label>Nom de votre CEB *
                    <input required value={respCustomCeb} aria-invalid={Boolean(fieldErrors.respCustomCeb)} aria-describedby={fieldErrors.respCustomCeb ? "resp-ceb-error" : undefined} onChange={(e) => { setRespCustomCeb(e.target.value); clearFieldError("respCustomCeb"); }} placeholder="Saisissez votre CEB (ex : Saint Michel)" />
                  </label>
                </div>
                {fieldErrors.respParishId && <p id="resp-parish-error" className="react-field-error" role="alert">{fieldErrors.respParishId}</p>}
                {fieldErrors.respCustomCeb && <p id="resp-ceb-error" className="react-field-error" role="alert">{fieldErrors.respCustomCeb}</p>}
                <label>Fonction / Motif de la demande
                  <input value={respMotif} onChange={(e) => setRespMotif(e.target.value)} placeholder="Ex : Responsable désigné de la CEB" />
                </label>
              </>
            )}
            <div className="react-form-row">
              <label>Prénom
                <input autoComplete="given-name" required value={prenom} aria-invalid={Boolean(fieldErrors.prenom)} aria-describedby={fieldErrors.prenom ? "signup-prenom-error" : undefined} onChange={(event) => { setPrenom(event.target.value); clearFieldError("prenom"); }} />
              </label>
              <label>Nom
                <input autoComplete="family-name" required value={nom} aria-invalid={Boolean(fieldErrors.nom)} aria-describedby={fieldErrors.nom ? "signup-nom-error" : undefined} onChange={(event) => { setNom(event.target.value); clearFieldError("nom"); }} />
              </label>
            </div>
            {fieldErrors.prenom && <p id="signup-prenom-error" className="react-field-error" role="alert">{fieldErrors.prenom}</p>}
            {fieldErrors.nom && <p id="signup-nom-error" className="react-field-error" role="alert">{fieldErrors.nom}</p>}
            <label>Adresse e-mail
              <input type="email" autoComplete="email" required value={email} aria-invalid={Boolean(fieldErrors.signupEmail)} aria-describedby={fieldErrors.signupEmail ? "signup-email-error" : undefined} onChange={(event) => { setEmail(event.target.value); clearFieldError("signupEmail"); }} />
            </label>
            {fieldErrors.signupEmail && <p id="signup-email-error" className="react-field-error" role="alert">{fieldErrors.signupEmail}</p>}
            {respStatusHint === "pending" && tab === "signup" && (
              <div className="react-notice info">Cette adresse e-mail a déjà une demande Responsable en attente de validation.</div>
            )}
            {respStatusHint === "rejected" && tab === "signup" && (
              <div className="react-notice error">Cette adresse e-mail a déjà une demande Responsable refusée.</div>
            )}
            <label>Téléphone
              <input type="tel" autoComplete="tel" required value={phone} aria-invalid={Boolean(fieldErrors.phone)} aria-describedby={fieldErrors.phone ? "signup-phone-error" : "signup-phone-hint"} onChange={(event) => { setPhone(event.target.value); clearFieldError("phone"); }} placeholder="77 123 45 67" />
            </label>
            {fieldErrors.phone ? <p id="signup-phone-error" className="react-field-error" role="alert">{fieldErrors.phone}</p> : <p id="signup-phone-hint" className="react-field-hint">Format sénégalais, ex. 77 123 45 67.</p>}
            <PasswordField label="Mot de passe" value={password} autoComplete="new-password" minLength={8} required describedBy={fieldErrors.password ? "signup-password-error" : "signup-password-hint"} error={fieldErrors.password} hint="Au moins 8 caractères." onChange={(value) => { setPassword(value); clearFieldError("password"); }} />
            <PasswordField label="Confirmer le mot de passe" value={confirmPassword} autoComplete="new-password" required describedBy={fieldErrors.confirmPassword ? "signup-confirm-error" : undefined} error={fieldErrors.confirmPassword} onChange={(value) => { setConfirmPassword(value); clearFieldError("confirmPassword"); }} />
            <label className="react-check"><input type="checkbox" checked={acceptedTerms} aria-invalid={Boolean(fieldErrors.acceptedTerms)} onChange={(event) => { setAcceptedTerms(event.target.checked); clearFieldError("acceptedTerms"); }} /> J'accepte les conditions d'utilisation et le traitement des données pour la gestion du pèlerinage.</label>
            {fieldErrors.acceptedTerms && <p className="react-field-error" role="alert">{fieldErrors.acceptedTerms}</p>}
            <button className="btn react-full" disabled={busy}>{busy ? "Création…" : accountType === "admin" ? "Créer mon compte administrateur" : accountType === "responsable_ceb" ? "Envoyer ma demande de compte responsable" : "Créer mon compte pèlerin"}</button>
          </form>
        )}
      </Card>
      {approvalModal && (
        <div className="react-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="resp-approved-title">
          <div className="react-modal">
            <span className="react-eyebrow">VALIDATION ACCEPTÉE</span>
            <h2 id="resp-approved-title">Compte Responsable approuvé</h2>
            <p>
              Votre demande de compte Responsable
              {approvalModal.cebName ? <> pour la communauté <b>{approvalModal.cebName}</b></> : null} a été approuvée par l’administrateur.
            </p>
            <p className="mu">Vous pouvez maintenant vous connecter avec votre adresse e-mail et votre mot de passe.</p>
            <button type="button" className="btn react-full" onClick={closeApprovalModal}>
              Se connecter avec mes identifiants
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path fill="#4285F4" d="M21.8 12.23c0-.68-.06-1.36-.18-2.02H12v3.83h5.5a4.7 4.7 0 0 1-2.04 3.08v2.56h3.3c1.93-1.78 3.04-4.41 3.04-7.45Z"/>
      <path fill="#34A853" d="M12 22c2.75 0 5.06-.91 6.74-2.46l-3.3-2.56c-.91.61-2.08.97-3.44.97-2.65 0-4.9-1.79-5.7-4.2H2.89v2.64A9.996 9.996 0 0 0 12 22Z"/>
      <path fill="#FBBC05" d="M6.3 13.75A6 6 0 0 1 5.99 12c0-.61.1-1.2.31-1.75V7.61H2.89A9.996 9.996 0 0 0 2 12c0 1.61.39 3.14 1.07 4.49l3.23-2.74Z"/>
      <path fill="#EA4335" d="M12 5.96c1.5 0 2.84.52 3.9 1.52l2.93-2.93C16.95 2.9 14.64 2 12 2A9.996 9.996 0 0 0 2.89 7.61L6.3 10.25c.8-2.41 3.05-4.29 5.7-4.29Z"/>
    </svg>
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
    ceb_id: record.cebId || null,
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
  const item = PILGRIMAGES[pilgrimage];
  const draft = readDraft<any>({});
  const [step, setStep] = useState<number>(Number(draft.step) || 0);
  type RegForm = {
    prenom: string; nom: string; dob: string; sexe: "" | "M" | "F"; tel: string; email: string;
    parish: string; transport: "bus" | "bateau"; emergency: string; emergencyPhone: string;
    guardian: string; guardianPhone: string; consent: boolean; mode: string; reference: string;
    guardianRelation: string; guardianSignature: string; accompanying: string; accompanyingPhone: string;
    photo: string; address: string; whatsapp: string; payerNumber: string; numberId: string;
    group: string; deanery: string; ceb: string; cebId: string; hebergement: boolean; repas: boolean; mobility: boolean;
    allergies: string; treatment: string; emergencySecond: string; piece: string; pieceNumber: string;
  };
  const [form, setForm] = useState<RegForm>({
    prenom: "", nom: "", dob: "", sexe: "" as "" | "M" | "F", tel: "", email: user?.email || "",
    parish: "", transport: "bus" as "bus" | "bateau", emergency: "", emergencyPhone: "",
    guardian: "", guardianPhone: "", consent: false, mode: "especes", reference: "",
    guardianRelation: "", guardianSignature: "", accompanying: "", accompanyingPhone: "",
    photo: "", address: "", whatsapp: "", payerNumber: "", numberId: "",
    group: "", deanery: "", ceb: "", cebId: "", hebergement: false, repas: false, mobility: false,
    allergies: "", treatment: "", emergencySecond: "", piece: "", pieceNumber: "",
    ...((draft.form && typeof draft.form === "object" ? draft.form : {}) as Partial<RegForm>),
  });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [created, setCreated] = useState<PilgrimRecord | null>(null);
  const [offlineRecord, setOfflineRecord] = useState<PilgrimRecord | null>(null);
  const [offlineMessage, setOfflineMessage] = useState("");
  const [cebs, setCebs] = useState<CebRecord[]>([]);
  const [cebLoading, setCebLoading] = useState(false);
  const [cebError, setCebError] = useState("");
  const tariff = meta.tarP[pilgrimage] || meta.tar;
  const price = (Number(tariff.badge) || 0) + (Number(tariff.transport) || 0) +
    (Number(tariff.hebergement) || 0) + (Number(tariff.repas) || 0);
  const age = calculateAge(form.dob, year);
  const hasPublishedEdition = Boolean(publishedEdition && year >= item.firstYear);
  const requiredPhoto = meta.photoReq !== false;
  const identityRequired = pilgrimage === "POPENGUINE" && form.transport === "bateau";
  const admission = registrationWindow(meta, pilgrimage, year);
  const isPaymentNumberAvailable = (number: LocalMeta["pn"][number], mode: string) =>
    number.op === mode &&
    isValidSenegalPhone(number.num) &&
    !number.manual &&
    (!number.cap || records
      .filter((record) => record.dpay?.numberId === number.id && record.dpay.status !== "rej" && !isCancelled(record.statut))
      .reduce((sum, record) => sum + (record.dpay?.amount || 0), 0) + price <= number.cap);
  const availablePaymentNumbers = meta.pn.filter((number) => isPaymentNumberAvailable(number, form.mode));
  const update = (key: keyof typeof form, value: string | boolean) => setForm((current) => ({ ...current, [key]: value }));
  const changePaymentMode = (mode: string) => {
    const number = meta.pn.find((item) => isPaymentNumberAvailable(item, mode));
    setForm((current) => ({ ...current, mode, numberId: number ? String(number.id) : "" }));
  };

  useEffect(() => { writeDraft({ step, form }); }, [step, form]);
  useEffect(() => {
    let active = true;
    setCebs([]);
    setCebError("");
    if (!form.parish) return () => { active = false; };
    if (!supabaseClient) {
      setCebError("Supabase n’est pas configuré ; les CEB disponibles ne peuvent pas être chargées.");
      return () => { active = false; };
    }
    setCebLoading(true);
    void (async () => {
      try {
        const { data, error } = await supabaseClient.from("ceb")
          .select("id,parish_id,nom,is_active")
          .eq("parish_id", Number(form.parish))
          .eq("is_active", true)
          .order("nom");
        if (!active) return;
        if (error) { setCebError(`Chargement des CEB impossible : ${error.message}`); return; }
        setCebs((data || []) as CebRecord[]);
      } catch (error) {
        if (active) setCebError(error instanceof Error ? `Chargement des CEB impossible : ${error.message}` : "Chargement des CEB impossible.");
      } finally {
        if (active) setCebLoading(false);
      }
    })();
    return () => { active = false; };
  }, [form.parish]);

  async function choosePhoto(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/")) { setNotice({ kind: "error", text: "Choisissez un fichier image valide." }); return; }
    const image = new Image();
    const source = URL.createObjectURL(file);
    image.onload = () => {
      const scale = Math.min(1, 600 / Math.max(image.width, image.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(image.width * scale);
      canvas.height = Math.round(image.height * scale);
      const context = canvas.getContext("2d");
      if (!context) { URL.revokeObjectURL(source); setNotice({ kind: "error", text: "Impossible de traiter cette photo." }); return; }
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      update("photo", canvas.toDataURL("image/jpeg", 0.72));
      URL.revokeObjectURL(source);
    };
    image.onerror = () => { URL.revokeObjectURL(source); setNotice({ kind: "error", text: "Impossible de lire cette image." }); };
    image.src = source;
  }

  const steps = item.form === "long"
    ? [
        { t: "Identité", k: "id" },
        { t: "Paroisse & contact", k: "par" },
        { t: "Transport & santé", k: "tr" },
        ...(age !== null && age < 18 ? [{ t: "Autorisation parentale", k: "auth" }] : []),
        { t: "Photo & pièce", k: "photo" },
        { t: "Paiement & confirmation", k: "pay" },
      ]
    : item.form === "children"
      ? [
          { t: "Identité de l’enfant", k: "id" },
          { t: "Paroisse & urgence", k: "par" },
          ...(age !== null && age < 18 ? [{ t: "Autorisation parentale", k: "auth" }] : []),
          { t: "Photo", k: "photo" },
          { t: "Paiement & confirmation", k: "pay" },
        ]
      : [
          { t: "Identité", k: "id" },
          { t: "Paroisse & urgence", k: "par" },
          { t: "Photo", k: "photo" },
          { t: "Paiement & confirmation", k: "pay" },
        ];
  const pos = Math.min(step, steps.length - 1);

  function validateStep(index: number): string | null {
    const key = steps[index]?.k;
    if (key === "id") {
      if (!form.prenom.trim() || !form.nom.trim()) return "Le prénom et le nom sont obligatoires.";
      if (!form.dob) return "La date de naissance est obligatoire.";
      if (age !== null && (age < 0 || age > 110 || (pilgrimage === "ENFANTS" && (age < 5 || age > 18)))) {
        return pilgrimage === "ENFANTS" ? "Le pèlerinage des enfants accueille les participants de 5 à 18 ans." : "La date de naissance n’est pas valide.";
      }
      if (item.form === "children") {
        const needsOwnPhone = age !== null && age >= 18;
        if (needsOwnPhone && !isValidSenegalPhone(form.tel)) return "Le téléphone est obligatoire pour un participant de 18 ans.";
        if (form.tel.trim() && !isValidSenegalPhone(form.tel)) return "Saisissez un numéro de téléphone sénégalais valide.";
      } else if (!isValidSenegalPhone(form.tel)) {
        return "Saisissez un numéro de téléphone sénégalais valide.";
      }
    }
    if (key === "par") {
      if (!form.parish) return "Choisissez votre paroisse.";
      if (form.ceb.trim().length < 2) return "Saisissez le nom de votre CEB (au moins 2 caractères).";
      if (!isValidSenegalPhone(form.emergencyPhone)) return "Le numéro du contact d’urgence est obligatoire et doit être valide.";
      if (!form.emergency.trim()) return "Le nom du contact d'urgence est obligatoire.";
    }
    if (key === "tr") {
      // optional fields
    }
    if (key === "auth") {
      if (!form.guardian.trim() || !isValidSenegalPhone(form.guardianPhone) || !form.guardianRelation || !form.consent || !form.guardianSignature.trim()) {
        return "Pour un mineur, les coordonnées, le lien, la signature du représentant légal et son accord sont obligatoires.";
      }
      if ((age ?? 99) < 12 && (!form.accompanying.trim() || !isValidSenegalPhone(form.accompanyingPhone))) {
        return "Un adulte accompagnateur avec un numéro valide est obligatoire pour un enfant de moins de 12 ans.";
      }
      const signature = form.guardianSignature.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      const guardian = form.guardian.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      if (!signature.includes(guardian)) return "La signature électronique doit contenir le nom du représentant légal.";
    }
    if (key === "photo") {
      if (requiredPhoto && !form.photo) return "La photo est requise pour le badge de pèlerin.";
      if (identityRequired && (!form.piece || !form.pieceNumber.trim())) return "Pour le trajet en bateau vers Popenguine, le type et le numéro de la pièce d’identité sont obligatoires.";
    }
    if (key === "pay") {
      if (price > 0 && form.mode !== "especes" && !/^[A-Za-z0-9._-]{6,40}$/.test(form.reference.trim())) return "Saisissez une référence de paiement valide (6 à 40 caractères).";
      const selectedNumber = availablePaymentNumbers.find((number) => number.id === Number(form.numberId));
      if (price > 0 && form.mode !== "especes" && !selectedNumber) return `Aucun numéro ${form.mode === "wave" ? "Wave" : "Orange Money"} disponible. Contactez votre responsable.`;
      if (price > 0 && form.mode !== "especes" && !isValidSenegalPhone(form.payerNumber)) return "Saisissez le numéro de téléphone utilisé pour payer.";
    }
    return null;
  }

  function nextStep() {
    const err = validateStep(pos);
    if (err) { setNotice({ kind: "error", text: err }); return; }
    setNotice(null);
    setStep((s) => Math.min(s + 1, steps.length - 1));
  }
  function prevStep() { setNotice(null); setStep((s) => Math.max(0, s - 1)); }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setNotice(null);
    for (let i = 0; i < steps.length; i++) {
      const err = validateStep(i);
      if (err) { setStep(i); setNotice({ kind: "error", text: err }); return; }
    }
    if (!user) {
      setNotice({ kind: "error", text: "Connectez-vous avant de vous inscrire." });
      navigate("/connexion", { state: { from: { pathname: "/inscription" } } });
      return;
    }
    if (!hasPublishedEdition || !publishedEdition) { setNotice({ kind: "error", text: "Aucune édition n’est publiée par l’administrateur pour le moment." }); return; }
    if (!supabaseClient) { setNotice({ kind: "error", text: "Supabase n’est pas configuré. L’inscription n’a pas été enregistrée." }); return; }
    if (!admission.open) { setNotice({ kind: "error", text: admission.message }); return; }

    const parishId = Number(form.parish);
    const selectedNumber = availablePaymentNumbers.find((number) => number.id === Number(form.numberId));
    let pendingRecord: PilgrimRecord | null = null;
    setBusy(true);
    try {
      const resolvedCeb = await ensureCebForParish(parishId, form.ceb, cebs);
      const record: PilgrimRecord = {
        code: randomCode(pilgrimage, year),
        pel: pilgrimage, ed: year,
        nom: form.nom.trim().toLocaleUpperCase("fr-FR"), prenom: form.prenom.trim(),
        dob: form.dob, tel: normalizePhone(form.tel), par: parishId, cebId: resolvedCeb.id,
        sexe: form.sexe, statut: "soumis",
        transport: pilgrimage === "POPENGUINE" ? form.transport : "bus",
        paiement: form.mode, at: new Date().toISOString(), uid: user.id,
        email: form.email.trim().toLowerCase(), loc: form.address.trim(),
        wa: form.whatsapp ? normalizePhone(form.whatsapp) : undefined,
        ceb: resolvedCeb.nom,
        groupe: form.group.trim() || undefined, heb: form.hebergement, repas: form.repas, mob: form.mobility,
        allerg: form.allergies.trim() || undefined, trait: form.treatment.trim() || undefined,
        cu: form.emergency.trim(), cutel: normalizePhone(form.emergencyPhone), cu2: form.emergencySecond.trim() || undefined,
        piece: form.piece || undefined, piecen: form.pieceNumber.trim() || undefined, photo: form.photo || undefined,
        ...(age !== null && age < 18 ? { tut: { nom: form.guardian.trim(), tel: normalizePhone(form.guardianPhone), lien: form.guardianRelation, consent: form.consent, sign: form.guardianSignature.trim(), acc: form.accompanying.trim(), accTel: normalizePhone(form.accompanyingPhone) } } : {}),
        ...(price > 0 && form.mode !== "especes" ? { dpay: { mode: form.mode === "orange_money" ? "orange_money" as const : "wave" as const, ref: form.reference.trim(), payer: normalizePhone(form.payerNumber), amount: price, numberId: selectedNumber?.id || 0, number: selectedNumber?.num || "", date: new Date().toISOString(), status: "pend" as const } } : {}),
      };
      pendingRecord = record;
      const { error } = await supabaseClient.from("pilgrims").insert(recordPayload(record));
      if (error) throw error;
      setRecords((current) => [...current.filter((saved) => saved.code !== record.code), { ...record, remoteSync: "sent" }]);
      setCreated({ ...record, remoteSync: "sent" });
      setOfflineRecord(null);
      clearDraft();
      setNotice({ kind: "ok", text: "Inscription transmise à Supabase. Conservez votre code pour le suivi." });
    } catch (error) {
      if (pendingRecord) setOfflineRecord(pendingRecord);
      setNotice({ kind: "error", text: error instanceof Error ? `Supabase n’a pas accepté l’inscription : ${error.message}. Le dossier n’est pas encore sauvegardé.` : "Supabase n’a pas accepté l’inscription." });
    } finally { setBusy(false); }
  }

  function saveOffline() {
    if (!offlineRecord) return;
    const localRecord = { ...offlineRecord, remoteSync: "pending" as const };
    setRecords((current) => [...current.filter((saved) => saved.code !== localRecord.code), localRecord]);
    setCreated(localRecord);
    setOfflineRecord(null);
    clearDraft();
    setNotice({ kind: "info", text: "Le dossier est conservé sur cet appareil, mais n’a pas été transmis à Supabase." });
  }

  async function prepareOfflineMessage() {
    if (!created) return;
    const bytes = new TextEncoder().encode(JSON.stringify({ v: 1, t: Date.now(), recs: [created] }));
    let binary = ""; bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
    const message = `POPDIG1:${btoa(binary)}`;
    setOfflineMessage(message);
    try { await navigator.clipboard.writeText(message); setNotice({ kind: "ok", text: "Message d’échange copié. Envoyez-le à votre responsable paroissial." }); }
    catch (error) { setNotice({ kind: "info", text: error instanceof Error ? `Sélectionnez puis copiez le message ci-dessous : ${error.message}` : "Sélectionnez puis copiez le message ci-dessous." }); }
  }

  if (created) {
    return (
      <div className="react-page react-content">
        <Card className="react-success-card">
          <span className="react-success-icon">✓</span>
          <h1>Inscription enregistrée</h1>
          <p>{created.remoteSync === "sent" ? "Votre dossier a été envoyé au serveur Supabase." : "Dossier conservé uniquement sur cet appareil ; il reste à transmettre à Supabase."}</p>
          <div className="react-code">{created.code}</div>
          <p className="mu">Conservez ce code et le téléphone fourni pour consulter votre dossier.</p>
          <div className="react-actions">
            <button className="btn" onClick={() => navigate(`/suivi?code=${encodeURIComponent(created.code)}`)}>Suivre mon inscription</button>
            {created.remoteSync === "pending" && <button className="btn sec" onClick={() => void prepareOfflineMessage()}>Préparer un message pour mon responsable</button>}
            <button className="btn sec" onClick={() => { setCreated(null); setStep(0); }}>Nouvelle inscription</button>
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
      <PageTitle eyebrow="FORMULAIRE D’INSCRIPTION" title="Préparer votre pèlerinage" detail="Parcours guidé, étape par étape. Votre brouillon est enregistré automatiquement sur cet appareil." />
      <Card className="react-form-card">
        <div className="chip"><b>{item.name}</b> · {item.place} · Édition {year}</div>
        <div className="react-steps-bar" aria-label="Progression de l'inscription">
          {steps.map((s, i) => <div key={s.k} className={`react-step-pill ${i === pos ? "active" : i < pos ? "done" : ""}`}>{i + 1}. {s.t}</div>)}
        </div>
        <p className="mu">Étape {pos + 1} sur {steps.length}</p>
        <NoticeBox notice={notice} />
        {!admission.open && <NoticeBox notice={{ kind: "error", text: admission.message }} />}
        <form className="react-form" onSubmit={(event) => void submit(event)}>
          {steps[pos].k === "id" && <>
            {item.form === "children" && (
              <div className="react-notice info" style={{ margin: 0 }}>
                Le pèlerinage des enfants accueille les participants de <b>5 à 18 ans</b>.
              </div>
            )}
            <div className="react-form-row">
              <label>{item.form === "children" ? "Prénom de l’enfant *" : "Prénom *"}<input autoComplete="given-name" required value={form.prenom} onChange={(event) => update("prenom", event.target.value)} /></label>
              <label>{item.form === "children" ? "Nom de l’enfant *" : "Nom *"}<input autoComplete="family-name" required value={form.nom} onChange={(event) => update("nom", event.target.value)} /></label>
            </div>
            <div className="react-form-row">
              <label>Date de naissance *<input type="date" required value={form.dob} onChange={(event) => update("dob", event.target.value)} /></label>
              <label>Sexe<select value={form.sexe} onChange={(event) => update("sexe", event.target.value)}><option value="">Non précisé</option><option value="F">{item.form === "children" ? "Fille" : "Féminin"}</option><option value="M">{item.form === "children" ? "Garçon" : "Masculin"}</option></select></label>
            </div>
            {age !== null && <p className="mu">Âge à l’édition {year} : {age} ans</p>}
            {item.form === "long" ? (
              <>
                <div className="react-form-row">
                  <label>Téléphone *<input type="tel" autoComplete="tel" required value={form.tel} onChange={(event) => update("tel", event.target.value)} placeholder="77 123 45 67" /></label>
                  <label>E-mail<input type="email" autoComplete="email" value={form.email} onChange={(event) => update("email", event.target.value)} /></label>
                </div>
                <label>WhatsApp (facultatif)<input type="tel" value={form.whatsapp} onChange={(event) => update("whatsapp", event.target.value)} /></label>
              </>
            ) : (
              <label>
                {item.form === "children" ? "Téléphone (obligatoire si 18 ans)" : "Téléphone *"}
                <input type="tel" autoComplete="tel" required={item.form !== "children" || (age !== null && age >= 18)} value={form.tel} onChange={(event) => update("tel", event.target.value)} placeholder="77 123 45 67" />
              </label>
            )}
          </>}

          {steps[pos].k === "par" && <>
            <label>Paroisse *<select required value={form.parish} onChange={(event) => setForm((current) => ({ ...current, parish: event.target.value, ceb: "", cebId: "" }))}><option value="">Choisir une paroisse</option>{PARISHES.map((parish) => <option key={parish.id} value={parish.id}>{parish.name} — {parish.locality}</option>)}</select></label>
            {item.form === "long" && <label>Quartier ou adresse<input value={form.address} onChange={(event) => update("address", event.target.value)} /></label>}
            {pilgrimage === "POPENGUINE" && <label>Doyenné
              <select value={form.deanery} onChange={(event) => update("deanery", event.target.value)}>
                <option value="">Choisir</option>{Array.from(new Set(PARISHES.map((parish) => parish.deanery))).map((deanery) => <option key={deanery}>{deanery}</option>)}
              </select>
            </label>}
            <label>CEB *
              <input
                type="text"
                required
                list="legacy-reg-ceb-suggestions"
                value={form.ceb}
                onChange={(event) => {
                  const val = event.target.value;
                  const matched = cebs.find((ceb) => ceb.nom.trim().toLowerCase() === val.trim().toLowerCase());
                  setForm((current) => ({ ...current, ceb: val, cebId: matched ? String(matched.id) : "" }));
                }}
                placeholder="Saisissez votre CEB (ex : Saint Michel)"
              />
              <datalist id="legacy-reg-ceb-suggestions">
                {cebs.map((ceb) => <option key={ceb.id} value={ceb.nom} />)}
              </datalist>
            </label>
            {cebLoading && <p className="mu">Chargement des suggestions de CEB…</p>}
            {cebError && <p className="react-notice error" role="alert">{cebError}</p>}
            {item.form === "long" ? (
              <label>Groupe, mouvement ou association (facultatif)<input value={form.group} onChange={(event) => update("group", event.target.value)} /></label>
            ) : (
              <div className="react-notice info" style={{ margin: 0 }}>
                Transport : <b>Bus uniquement</b> (imposé pour ce pèlerinage).
              </div>
            )}
            <div className="react-form-row">
              <label>Nom du contact d'urgence *<input required value={form.emergency} onChange={(event) => update("emergency", event.target.value)} /></label>
              <label>Téléphone d'urgence *<input type="tel" required value={form.emergencyPhone} onChange={(event) => update("emergencyPhone", event.target.value)} placeholder="77 123 45 67" /></label>
            </div>
            <label>Second contact d'urgence (facultatif)<input value={form.emergencySecond} onChange={(event) => update("emergencySecond", event.target.value)} /></label>
          </>}

          {steps[pos].k === "tr" && <>
            <h3>Transport et besoins</h3>
            {pilgrimage === "POPENGUINE" ? (
              <label>Moyen de transport *
                <select value={form.transport} onChange={(event) => update("transport", event.target.value)}>
                  <option value="bus">Bus</option>
                  <option value="bateau">Bateau</option>
                </select>
              </label>
            ) : (
              <div className="react-notice info" style={{ margin: 0 }}>
                Transport : <b>Bus uniquement</b> (imposé pour ce pèlerinage).
              </div>
            )}
            <div className="react-check-list">
              <label className="react-check"><input type="checkbox" checked={form.hebergement} onChange={(event) => update("hebergement", event.target.checked)} /> J’ai besoin d’hébergement</label>
              <label className="react-check"><input type="checkbox" checked={form.repas} onChange={(event) => update("repas", event.target.checked)} /> J’ai besoin de repas</label>
              <label className="react-check"><input type="checkbox" checked={form.mobility} onChange={(event) => update("mobility", event.target.checked)} /> Je demande une assistance à la mobilité</label>
            </div>
            <div className="react-form-row">
              <label>Allergies (facultatif)<input value={form.allergies} onChange={(event) => update("allergies", event.target.value)} /></label>
              <label>Traitement ou indication utile (facultatif)<input value={form.treatment} onChange={(event) => update("treatment", event.target.value)} /></label>
            </div>
          </>}

          {steps[pos].k === "auth" && <>
            <div className="react-subsection">
              <h3>Autorisation parentale</h3>
              <p className="mu">Pour les mineurs, l’autorisation du parent ou tuteur est obligatoire. Une fiche d’autorisation en PDF sera disponible après l’inscription.</p>
              <label>Nom du parent ou représentant légal *<input required value={form.guardian} onChange={(event) => update("guardian", event.target.value)} /></label>
              <label>Téléphone du représentant légal *<input type="tel" required value={form.guardianPhone} onChange={(event) => update("guardianPhone", event.target.value)} /></label>
              <label>Lien avec le pèlerin<select required value={form.guardianRelation} onChange={(event) => update("guardianRelation", event.target.value)}><option value="">Choisir</option><option value="pere">Père</option><option value="mere">Mère</option><option value="tuteur">Tuteur légal</option><option value="autre">Autre représentant légal</option></select></label>
              {(age ?? 99) < 12 && <div className="react-form-row">
                <label>Adulte accompagnateur *<input required value={form.accompanying} onChange={(event) => update("accompanying", event.target.value)} /></label>
                <label>Téléphone de l’accompagnateur *<input required type="tel" value={form.accompanyingPhone} onChange={(event) => update("accompanyingPhone", event.target.value)} /></label>
              </div>}
              <label className="react-check"><input type="checkbox" checked={form.consent} onChange={(event) => update("consent", event.target.checked)} /> J’autorise la participation au pèlerinage.</label>
              <label>Signature électronique (saisissez le nom du représentant légal) *<input required value={form.guardianSignature} onChange={(event) => update("guardianSignature", event.target.value)} /></label>
            </div>
          </>}

          {steps[pos].k === "photo" && <>
            {requiredPhoto && <label>Photo pour le badge *<input type="file" accept="image/*" capture="user" onChange={(event) => void choosePhoto(event.target.files?.[0])} />{form.photo && <img className="react-photo-preview" src={form.photo} alt="Aperçu de la photo d’inscription" />}</label>}
            {item.form === "long" && (
              <>
                <div className="react-form-row">
                  <label>Pièce d’identité {identityRequired ? "*" : "(facultatif)"}<select required={identityRequired} value={form.piece} onChange={(event) => update("piece", event.target.value)}><option value="">Choisir un document</option><option value="cni">Carte nationale d’identité</option><option value="passeport">Passeport</option><option value="autre">Autre</option></select></label>
                  <label>Numéro de pièce {identityRequired ? "*" : "(facultatif)"}<input required={identityRequired} value={form.pieceNumber} onChange={(event) => update("pieceNumber", event.target.value)} /></label>
                </div>
                {identityRequired && <p className="mu">La pièce d’identité est obligatoire pour le transport en bateau (Popenguine).</p>}
              </>
            )}
          </>}

          {steps[pos].k === "pay" && <>
            {price > 0 && <div className="react-subsection">
              <h3>Paiement</h3>
              <p>Montant calculé : <b>{formatMoney(price)}</b></p>
              <label>Moyen de paiement<select value={form.mode} onChange={(event) => changePaymentMode(event.target.value)}><option value="especes">Espèces / auprès de la paroisse</option><option value="wave" disabled={!meta.pn.some((number) => number.op === "wave" && number.num && !number.manual)}>Wave</option><option value="orange_money" disabled={!meta.pn.some((number) => number.op === "orange_money" && number.num && !number.manual)}>Orange Money</option></select></label>
              {form.mode !== "especes" && <>
                <div className="react-payment-number">
                  {availablePaymentNumbers.length > 0 ? <>
                    <label>Numéro bénéficiaire<select value={form.numberId} onChange={(event) => update("numberId", event.target.value)}>{availablePaymentNumbers.map((number) => <option key={number.id} value={number.id}>{formatPhone(number.num)}{number.label ? ` · ${number.label}` : ""}</option>)}</select></label>
                    <p>Envoyez <b>{formatMoney(price)}</b> au numéro sélectionné via {form.mode === "wave" ? "Wave" : "Orange Money"}.</p>
                  </> : <p>Aucun numéro {form.mode === "wave" ? "Wave" : "Orange Money"} n’est actuellement disponible.</p>}
                </div>
                <label>Numéro utilisé pour le paiement *<input type="tel" required value={form.payerNumber} onChange={(event) => update("payerNumber", event.target.value)} /></label>
                <label>Référence de transaction *<input required value={form.reference} onChange={(event) => update("reference", event.target.value)} /></label>
              </>}
              <p className="mu">Le paiement mobile reste en attente de vérification / rapprochement par un responsable.</p>
            </div>}
            {price <= 0 && <p className="mu">Aucun tarif configuré pour cette édition. Vous pouvez confirmer l’inscription.</p>}
            <div className="react-subsection"><h3>Confirmation</h3><p className="mu">Vérifiez vos informations puis confirmez. En cas de coupure, votre brouillon reste enregistré sur cet appareil.</p></div>
          </>}

          <div className="react-actions">
            {pos > 0 && <button type="button" className="btn sec" onClick={prevStep}>← Étape précédente</button>}
            {pos < steps.length - 1 && <button type="button" className="btn" onClick={nextStep}>Étape suivante →</button>}
            {pos === steps.length - 1 && <button className="btn" disabled={busy || !admission.open}>{busy ? "Envoi en cours…" : "Confirmer l’inscription"}</button>}
            <button type="button" className="btn sec" onClick={() => { writeDraft({ step, form }); setNotice({kind:"ok",text:"Brouillon sauvegardé sur cet appareil."}); }}>Sauvegarder le brouillon</button>
            <button type="button" className="btn sec" onClick={() => { clearDraft(); setStep(0); setNotice({kind:"info",text:"Brouillon effacé sur cet appareil."}); }}>Effacer le brouillon</button>
          </div>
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
      {record && <Card><h2>{record.prenom} {record.nom}</h2><p>Code : <b>{record.code}</b></p><p>Pèlerinage : {PILGRIMAGES[record.pel].name} · {record.ed}</p><p>Statut : <StatusBadge status={record.statut} /></p><p className="mu">Le responsable de votre CEB vérifie le dossier; l’administration prend la décision finale. Le paiement est contrôlé séparément.</p></Card>}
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
      setNotice({ kind: "ok", text: `${count} inscription(s) personnelle(s) actualisée(s).` });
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
      <NotificationsCard />
      <div className="react-actions"><button className="btn sec" onClick={() => navigate("/profil")}>Mon profil</button><button className="btn" onClick={() => navigate("/inscription")}>Nouvelle inscription</button></div>
      <div className="react-actions"><button className="btn sec" disabled={busy} onClick={() => void refresh()}>{busy ? "Actualisation…" : "Actualiser depuis Supabase"}</button></div>
      {mine.length === 0 ? <Card><h2>Aucun dossier pour le moment</h2><p className="mu">Après une inscription, votre dossier apparaîtra dans cet espace.</p></Card> : mine.map((record) => (
        <Card key={record.code} className="react-list-card">
          <div><span className="react-eyebrow">{PILGRIMAGES[record.pel].shortName} · {record.ed}</span><h2>{record.prenom} {record.nom}</h2><p>Code : <b>{record.code}</b></p></div>
          <StatusBadge status={record.statut} />
          {record.motif && <p className="react-notice info">{record.motif}</p>}
          <p className="mu">Paiement : {record.paiement || "à confirmer"} · Inscription le {new Date(record.at).toLocaleDateString("fr-FR")}</p>
          {canonicalStatus(record.statut) === "a_corriger" && <PilgrimCorrectionForm record={record} />}
        </Card>
      ))}
      <Card><h2>Mes paiements</h2>{myPayments.length
        ? myPayments.map((payment) => <div className="react-admin-row" key={payment.id}><div><b>{payment.code}</b><p className="mu">{new Date(payment.date).toLocaleDateString("fr-FR")} · {payment.mode}</p></div><b>{formatMoney(payment.montant)}</b></div>)
        : <p className="mu">Aucun règlement confirmé n’est associé à vos inscriptions chargées.</p>}</Card>
    </div>
  );
}

interface UserNotification {
  id: number;
  kind: string;
  message: string;
  created_at: string;
  read_at: string | null;
}

function NotificationsCard() {
  const { user } = useApp();
  const [notifications, setNotifications] = useState<UserNotification[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    if (!user || !supabaseClient) return () => { active = false; };
    void supabaseClient.from("notifications")
      .select("id,kind,message,created_at,read_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(10)
      .then(({ data, error: loadError }) => {
        if (!active) return;
        if (loadError) {
          setError(`Chargement des notifications impossible : ${loadError.message}`);
          return;
        }
        setNotifications((data || []) as UserNotification[]);
      });
    return () => { active = false; };
  }, [user]);

  async function markRead(notification: UserNotification) {
    if (!supabaseClient || !user) return;
    const readAt = new Date().toISOString();
    const { error: updateError } = await supabaseClient.from("notifications")
      .update({ read_at: readAt })
      .eq("id", notification.id)
      .eq("user_id", user.id);
    if (updateError) {
      setError(`Lecture de la notification impossible : ${updateError.message}`);
      return;
    }
    setNotifications((current) => current.map((item) => item.id === notification.id ? { ...item, read_at: readAt } : item));
  }

  if (!notifications.length && !error) return null;
  return <Card><h2>Notifications</h2>{error && <NoticeBox notice={{ kind: "error", text: error }} />}
    {notifications.map((notification) => <div className="react-admin-row" key={notification.id}>
      <div><b>{notification.message}</b><p className="mu">{new Date(notification.created_at).toLocaleString("fr-FR")}{notification.read_at ? " · Lue" : " · Non lue"}</p></div>
      {!notification.read_at && <button className="btn sm sec" onClick={() => void markRead(notification)}>Marquer comme lue</button>}
    </div>)}
  </Card>;
}

function PilgrimCorrectionForm({ record }: { record: PilgrimRecord }) {
  const { setRecords } = useApp();
  const [cebs, setCebs] = useState<CebRecord[]>([]);
  const [form, setForm] = useState({
    nom: record.nom,
    prenom: record.prenom,
    dob: record.dob,
    tel: record.tel,
    email: record.email || "",
    loc: record.loc || "",
    cebId: String(record.cebId || ""),
    groupe: record.groupe || "",
    transport: record.transport,
    emergency: record.cu || "",
    emergencyPhone: record.cutel || "",
  });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  useEffect(() => {
    let active = true;
    if (!supabaseClient) {
      setNotice({ kind: "error", text: "Supabase n’est pas configuré." });
      return () => { active = false; };
    }
    void supabaseClient.from("ceb")
      .select("id,parish_id,nom,is_active")
      .eq("parish_id", record.par)
      .eq("is_active", true)
      .order("nom")
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          setNotice({ kind: "error", text: `Chargement des CEB impossible : ${error.message}` });
          return;
        }
        setCebs((data || []) as CebRecord[]);
      });
    return () => { active = false; };
  }, [record.par]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!supabaseClient) return setNotice({ kind: "error", text: "Supabase n’est pas configuré." });
    if (form.nom.trim().length < 2 || form.prenom.trim().length < 2 || !isValidSenegalPhone(form.tel)) {
      setNotice({ kind: "error", text: "Vérifiez le prénom, le nom et le numéro de téléphone." });
      return;
    }
    const selectedCeb = cebs.find((ceb) => ceb.id === Number(form.cebId));
    if (!selectedCeb) {
      setNotice({ kind: "error", text: "Choisissez une CEB active de votre paroisse." });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const { error } = await supabaseClient.rpc("submit_pilgrim_correction", {
        p_code: record.code,
        p_fields: {
          nom: form.nom.trim().toLocaleUpperCase("fr-FR"),
          prenom: form.prenom.trim(),
          dob: form.dob,
          tel: normalizePhone(form.tel),
          email: form.email.trim().toLowerCase(),
          loc: form.loc.trim(),
          ceb_id: selectedCeb.id,
          ceb: selectedCeb.nom,
          groupe: form.groupe.trim(),
          transport: record.pel === "POPENGUINE" ? form.transport : "bus",
          cu: form.emergency.trim(),
          cutel: normalizePhone(form.emergencyPhone),
        },
      });
      if (error) throw error;
      setRecords((current) => current.map((item) => item.code === record.code
        ? {
            ...item,
            nom: form.nom.trim().toLocaleUpperCase("fr-FR"),
            prenom: form.prenom.trim(),
            dob: form.dob,
            tel: normalizePhone(form.tel),
            email: form.email.trim().toLowerCase(),
            loc: form.loc.trim(),
            cebId: selectedCeb.id,
            ceb: selectedCeb.nom,
            groupe: form.groupe.trim(),
            transport: record.pel === "POPENGUINE" ? form.transport : "bus",
            cu: form.emergency.trim(),
            cutel: normalizePhone(form.emergencyPhone),
            statut: "soumis",
            motif: "",
          }
        : item));
      setNotice({ kind: "ok", text: "Corrections envoyées à votre responsable pour une nouvelle vérification." });
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? error.message : "Envoi des corrections impossible." });
    } finally {
      setBusy(false);
    }
  }

  return <div className="react-subsection">
    <h3>Corriger et renvoyer le dossier</h3>
    <NoticeBox notice={notice} />
    <form className="react-form" onSubmit={(event) => void submit(event)}>
      <div className="react-form-row"><label>Prénom<input required value={form.prenom} onChange={(event) => setForm((current) => ({ ...current, prenom: event.target.value }))} /></label><label>Nom<input required value={form.nom} onChange={(event) => setForm((current) => ({ ...current, nom: event.target.value }))} /></label></div>
      <div className="react-form-row"><label>Date de naissance<input type="date" required value={form.dob} onChange={(event) => setForm((current) => ({ ...current, dob: event.target.value }))} /></label><label>Téléphone<input type="tel" required value={form.tel} onChange={(event) => setForm((current) => ({ ...current, tel: event.target.value }))} /></label></div>
      <label>E-mail<input type="email" value={form.email} onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))} /></label>
      <label>Adresse<input value={form.loc} onChange={(event) => setForm((current) => ({ ...current, loc: event.target.value }))} /></label>
      <label>CEB<select required value={form.cebId} onChange={(event) => setForm((current) => ({ ...current, cebId: event.target.value }))}><option value="">Choisir une CEB active</option>{cebs.map((ceb) => <option value={ceb.id} key={ceb.id}>{ceb.nom}</option>)}</select></label>
      <div className="react-form-row"><label>Groupe<input value={form.groupe} onChange={(event) => setForm((current) => ({ ...current, groupe: event.target.value }))} /></label>{record.pel === "POPENGUINE" ? <label>Transport<select value={form.transport} onChange={(event) => setForm((current) => ({ ...current, transport: event.target.value as "bus" | "bateau" }))}><option value="bus">Bus</option><option value="bateau">Bateau</option></select></label> : <label>Transport<input disabled value="Bus (imposé)" /></label>}</div>
      <div className="react-form-row"><label>Contact d’urgence<input required value={form.emergency} onChange={(event) => setForm((current) => ({ ...current, emergency: event.target.value }))} /></label><label>Téléphone d’urgence<input type="tel" required value={form.emergencyPhone} onChange={(event) => setForm((current) => ({ ...current, emergencyPhone: event.target.value }))} /></label></div>
      <button className="btn" disabled={busy}>{busy ? "Envoi…" : "Envoyer les corrections"}</button>
    </form>
  </div>;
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
      setNotice({ kind: "ok", text: "Votre profil a été mis à jour." });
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

type HistoryTimelineEntry = {
  year: string;
  heading: string;
  paragraphs: string[];
};

type PilgrimageHistoryContent = {
  accent: string;
  title: string;
  subtitle: string;
  summary: string;
  practical: string[];
  timeline: HistoryTimelineEntry[];
  note: string;
};

const PILGRIMAGE_HISTORY: Record<PilgrimageKey, PilgrimageHistoryContent> = {
  POPENGUINE: {
    accent: "#1d4f9f",
    title: "Histoire du pèlerinage marial de Popenguine",
    subtitle: "Plus d’un siècle de marche, de prière et de rassemblement autour de Notre-Dame de la Délivrande de Popenguine.",
    summary: "Grand rendez-vous marial national organisé chaque année autour de la Pentecôte.",
    practical: [
      "Transport : au choix (bus ou bateau)",
      "Autorisation parentale : obligatoire pour les moins de 18 ans",
      "Pièce d’identité : obligatoire pour le transport en bateau",
    ],
    timeline: [
      {
        year: "29 décembre 1887",
        heading: "L’idée d’un sanctuaire",
        paragraphs: [
          "Mgr Mathurin Picarda, vicaire apostolique de la Sénégambie, imagine d’offrir aux catholiques du Sénégal un lieu de pèlerinage comparable à ceux des grands sanctuaires du monde. Il s’inspire de Notre-Dame de la Délivrande, en Normandie (diocèse de Bayeux), et retient Popenguine. La même année, une case de santé bâtie par le missionnaire alsacien Strub marque la première présence chrétienne dans le village.",
        ],
      },
      {
        year: "22 mai 1888",
        heading: "La première édition",
        paragraphs: [
          "Le mardi de la Pentecôte, le sanctuaire est inauguré et le pèlerinage naît. Ce jour-là, Mgr Picarda baptise les 38 premiers chrétiens du lieu, parmi lesquels les parents du futur cardinal Hyacinthe Thiandoum. Les pèlerins du sud et du nord arrivent par la mer, en une caravane d’une dizaine de bateaux. Notre-Dame de la Délivrande devient Notre-Dame de Popenguine.",
        ],
      },
      {
        year: "Fin XIXᵉ – début XXᵉ siècle",
        heading: "Une organisation qui se structure",
        paragraphs: [
          "Le clergé organise peu à peu la marche et l’encadrement des fidèles : à partir de 1895, le pèlerinage se dote d’une organisation plus structurée, et des groupes paroissiaux rejoignent régulièrement le sanctuaire. En 1907, par exemple, un groupe de 45 pèlerins de Thiès fait le trajet de nuit pour arriver à Popenguine au petit matin.",
        ],
      },
      {
        year: "1981",
        heading: "La marche des pèlerins",
        paragraphs: [
          "La démarche de la marche à pied est lancée à grande échelle par le colonel Pierre Faye. Elle était partie de seulement 52 marcheurs sur les traces du fondateur. Aujourd’hui, de très nombreux jeunes rejoignent Popenguine en marchant, comme démarche de foi.",
        ],
      },
      {
        year: "2008",
        heading: "Popenguine devient commune",
        paragraphs: [
          "Le village, situé dans le département de Mbour, est érigé en commune. Il est connu dans tout le pays pour sa Vierge noire et pour son pèlerinage, qui a lieu chaque année autour du lundi de Pentecôte.",
        ],
      },
      {
        year: "Aujourd’hui",
        heading: "Un rendez-vous d’espérance et de fraternité",
        paragraphs: [
          "Chaque année, des dizaines, voire des centaines de milliers de fidèles venus de tous les diocèses du Sénégal et de la sous-région (Gambie, Mali, Mauritanie) convergent vers le sanctuaire. Chrétiens comme musulmans y viennent, ce qui en fait un symbole fort du vivre-ensemble.",
        ],
      },
      {
        year: "2025 et 2026",
        heading: "Éditions récentes",
        paragraphs: [
          "137e édition (7 au 9 juin 2025) : thème « Marie, Mère de l’Espérance, marche avec nous ».",
          "138e édition (23 au 25 mai 2026) : le diocèse de Ziguinchor est le diocèse à l’honneur ; l’Église invite les fidèles à prier pour la paix au Sénégal et dans la sous-région.",
        ],
      },
    ],
    note: "Numérotation retenue dans cette application : 2026 = 138e édition. Texte de synthèse rédigé à partir d’articles de presse (Seneweb, Senego, APS/allAfrica) et d’un article d’histoire (Seneplus) ; à faire valider par le comité d’organisation.",
  },
  JMJ: {
    accent: "#c2410c",
    title: "Histoire des JMJ diocésaines de Ziguinchor",
    subtitle: "Une journée de la jeunesse vécue chaque année dans le diocèse, en communion avec l’Église universelle.",
    summary: "Rassemblement diocésain des jeunes de Casamance autour du Christ.",
    practical: [
      "Transport : bus (imposé)",
      "Inscription : formulaire rapide",
      "Organisation : région → diocèse / doyenné → paroisse",
    ],
    timeline: [
      {
        year: "1985",
        heading: "Une initiative de saint Jean-Paul II",
        paragraphs: [
          "Les Journées mondiales de la jeunesse ont été instituées par le pape Jean-Paul II, qui a invité les jeunes du monde entier à se rassembler autour du Christ. Chaque année, les diocèses célèbrent à leur tour cette journée avec leurs jeunes : ce sont les JMJ diocésaines.",
        ],
      },
      {
        year: "Au Sénégal",
        heading: "Une édition numérotée chaque année",
        paragraphs: [
          "Dans l’Église du Sénégal, les JMJ diocésaines sont numérotées : en mars 2026, la communauté catholique a célébré la 41e édition, dont la célébration de Nianing, dans le diocèse de Dakar, les 22 et 23 mars. C’est cette numérotation que retient l’application : 2026 correspond à la 41e édition.",
        ],
      },
      {
        year: "22 mars 2026",
        heading: "Kafountine, Casamance",
        paragraphs: [
          "Dans le diocèse de Ziguinchor, les JMJ 2026 ont été accueillies par la paroisse Notre-Dame de la Joie de Kafountine, dans le doyenné de Bignona, autour du thème « Prenez courage ! Moi, j’ai vaincu le monde ». Devant des centaines de jeunes, l’évêque, Mgr Jean-Baptiste Valter Manga, les a invités à faire des choix responsables, à s’éloigner de la drogue et des excès et à miser sur l’éducation, le travail et l’agriculture pour bâtir leur avenir en Casamance.",
        ],
      },
      {
        year: "Demain",
        heading: "Cap sur Ziguinchor",
        paragraphs: [
          "À la clôture de la rencontre, l’évêque a exprimé le souhait que les prochaines JMJ prévues à Ziguinchor prolongent cette dynamique de foi et de cohésion dans toute la région.",
        ],
      },
    ],
    note: "Texte de synthèse établi à partir d’articles de presse (Seneweb, Senego, Le Soleil) ; la chronologie complète des JMJ du diocèse reste à compléter avec la pastorale des jeunes.",
  },
  TEMENTO: {
    accent: "#1f7a4d",
    title: "Histoire du pèlerinage interdiocésain de Témento",
    subtitle: "Le rendez-vous de la paix en Casamance, au sanctuaire Notre-Dame de la Paix.",
    summary: "Pèlerinage interdiocésain réunissant Ziguinchor, Kolda et la sous-région.",
    practical: [
      "Transport : bus (imposé)",
      "Inscription : formulaire rapide",
      "Organisation : région → diocèse / doyenné → paroisse",
    ],
    timeline: [
      {
        year: "Le lieu",
        heading: "Un sanctuaire dans la région de Sédhiou",
        paragraphs: [
          "Témento se trouve dans la région de Sédhiou, au sud du Sénégal. Le sanctuaire marial Notre-Dame de la Paix y accueille chaque année un pèlerinage interdiocésain, auquel des missionnaires oblats de Marie Immaculée sont associés.",
        ],
      },
      {
        year: "Chaque année",
        heading: "Deux diocèses, un même pèlerinage",
        paragraphs: [
          "Le pèlerinage rassemble les diocésains de Ziguinchor et de Kolda autour de leurs évêques. Des dizaines de milliers de fidèles viennent du Sénégal, de la Gambie et de la Guinée-Bissau, et les jeunes de toute la Casamance y rejoignent le sanctuaire en marchant.",
        ],
      },
      {
        year: "26e édition",
        heading: "Prier pour la réconciliation",
        paragraphs: [
          "Lors de la 26e édition, placée sous le thème « Marie, étoile de la Nouvelle Évangélisation », le nonce apostolique a invité les fidèles à demander à Marie, Notre-Dame de la Paix, le chemin de la paix et la réconciliation des cœurs en Casamance. Un message du pape François, transmis par le cardinal Parolin, les a encouragés à devenir des artisans de paix.",
        ],
      },
      {
        year: "2025",
        heading: "37e édition",
        paragraphs: [
          "Des milliers de pèlerins du Sénégal, de la Gambie et de la Guinée-Bissau ont confié leur désir de paix à la Vierge Marie lors de la 37e édition. La numérotation retenue dans l’application suit cette référence : 37e édition en 2025, soit la 38e en 2026.",
        ],
      },
      {
        year: "Organisation",
        heading: "Une affaire de toute la communauté",
        paragraphs: [
          "Chaque année, les autorités administratives accompagnent l’événement et prennent des dispositions de sécurité, d’hygiène et de santé pour que le pèlerinage se déroule dans de bonnes conditions.",
        ],
      },
    ],
    note: "Texte de synthèse établi à partir d’articles de presse (APS, Seneweb) et du site de la congrégation des Oblats ; la date de fondation et les détails historiques du sanctuaire restent à confirmer avec le comité d’organisation.",
  },
  ENFANTS: {
    accent: "#0e8aa8",
    title: "Le pèlerinage des enfants à Élinkine",
    subtitle: "Un rendez-vous pour les 5 à 18 ans, au sanctuaire Notre-Dame de la Mission d’Élinkine.",
    summary: "Pèlerinage encadré pour les enfants et adolescents au sanctuaire marial d’Élinkine.",
    practical: [
      "Âge : de 5 à 18 ans",
      "Transport : bus (imposé)",
      "Autorisation parentale : obligatoire pour les moins de 18 ans",
    ],
    timeline: [
      {
        year: "Le lieu",
        heading: "Notre-Dame de la Mission d’Élinkine",
        paragraphs: [
          "Le sanctuaire marial Notre-Dame de la Mission se trouve à Élinkine, dans le département d’Oussouye, en Basse-Casamance. Il est un lieu de rassemblement marial pour tout le diocèse de Ziguinchor.",
        ],
      },
      {
        year: "Décembre 2025",
        heading: "Un sanctuaire déjà habitué des pèlerinages",
        paragraphs: [
          "Les 6 et 7 décembre 2025, le diocèse de Ziguinchor y a vécu la 15e édition de son pèlerinage diocésain, preuve que le sanctuaire accueille régulièrement des foules de fidèles.",
        ],
      },
      {
        year: "Pour les enfants",
        heading: "Une inscription encadrée",
        paragraphs: [
          "Ce pèlerinage s’adresse aux enfants de 5 à 18 ans. Pour tout participant de moins de 18 ans, l’autorisation d’un parent ou d’un tuteur est obligatoire, et le transport se fait en bus.",
        ],
      },
    ],
    note: "Les informations historiques propres au pèlerinage des enfants (création, éditions précédentes) ne sont pas encore publiées : elles seront rédigées avec le comité d’organisation avant diffusion.",
  },
};

export function HistoryPage() {
  const navigate = useNavigate();
  const { user } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedPel = (searchParams.get("pel") || "").toUpperCase();
  const selectedKey: PilgrimageKey = requestedPel && Object.prototype.hasOwnProperty.call(PILGRIMAGES, requestedPel)
    ? (requestedPel as PilgrimageKey)
    : "POPENGUINE";
  const selectedPilgrimage = PILGRIMAGES[selectedKey];
  const history = PILGRIMAGE_HISTORY[selectedKey];

  function selectPilgrimage(code: PilgrimageKey) {
    setSearchParams({ pel: code }, { replace: true });
  }

  return (
    <div className="react-page react-content">
      <PageTitle eyebrow="À PROPOS" title="Pèlerinages et communautés" detail="Des rendez-vous de prière, de rencontre et de partage à travers la Casamance et le Sénégal." />
      <Card>
        <h2>Une plateforme pour plusieurs pèlerinages</h2>
        <p>Cette plateforme accompagne les pèlerins et les équipes organisatrices dans la préparation des inscriptions, le suivi des dossiers et la coordination avec les paroisses.</p>
        <p className="mu">Sélectionnez un pèlerinage ci-dessous pour découvrir son histoire, son sens et ses repères pratiques. Les dates et tarifs exacts de chaque édition sont communiqués par votre paroisse.</p>
      </Card>
      <div className="react-grid react-history-selector" role="tablist" aria-label="Choisir un pèlerinage à découvrir">
        {Object.values(PILGRIMAGES).map((pilgrimage) => {
          const itemHistory = PILGRIMAGE_HISTORY[pilgrimage.code];
          const active = pilgrimage.code === selectedKey;
          return (
            <button
              key={pilgrimage.code}
              type="button"
              role="tab"
              aria-selected={active}
              className={`card react-history-tab${active ? " active" : ""}`}
              style={{ ["--pel-accent" as string]: itemHistory.accent }}
              onClick={() => selectPilgrimage(pilgrimage.code)}
            >
              <div className="react-history-tab-head">
                <span className="react-event-code">{pilgrimage.prefix}</span>
              </div>
              <h3>{pilgrimage.shortName}</h3>
              <p>{pilgrimage.name}</p>
              <p className="mu">{itemHistory.summary}</p>
            </button>
          );
        })}
      </div>
      <Card className="react-history-detail">
        <div
          className="react-history-detail-inner"
          role="tabpanel"
          style={{ ["--pel-accent" as string]: history.accent }}
        >
          <div className="react-history-detail-head">
            <span className="react-eyebrow">{selectedPilgrimage.place}</span>
            <h2>{history.title}</h2>
            <p className="mu">{history.subtitle}</p>
          </div>
          <div className="react-history-practical">
            {history.practical.map((line) => (
              <span key={line} className="react-history-chip">{line}</span>
            ))}
          </div>
          <div className="react-timeline">
            {history.timeline.map((entry) => (
              <div className="react-tl" key={`${selectedKey}-${entry.year}-${entry.heading}`}>
                <span className="react-tl-yr">{entry.year}</span>
                <h3>{entry.heading}</h3>
                {entry.paragraphs.map((paragraph, index) => (
                  <p key={index}>{paragraph}</p>
                ))}
              </div>
            ))}
          </div>
          <p className="mu react-history-note">{history.note}</p>
          <div className="react-actions">
            <button
              type="button"
              className="btn"
              onClick={() => navigate(user?.role === "pelerin" ? "/pelerin/inscription" : "/inscription")}
            >
              Je m’inscris
            </button>
            <button type="button" className="btn sec" onClick={() => navigate("/pelerinages")}>
              Voir les pèlerinages
            </button>
            <button type="button" className="btn sec" onClick={() => navigate("/")}>
              Retour à l’accueil
            </button>
          </div>
        </div>
      </Card>
    </div>
  );
}

export function AdminHomePage() {
  const { user, records, syncFromSupabase } = useApp();
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const scoped = useScopedRecords(records, user);
  const pending = scoped.filter((record) => ["soumis", "a_corriger", "verifie_ceb", "en_attente"].includes(canonicalStatus(record.statut))).length;
  const valid = scoped.filter((record) => canonicalStatus(record.statut) === "valide").length;
  const pendingPayment = scoped.filter((record) => record.dpay?.status === "pend" || record.dpay?.status === "verifie_ceb").length;
  const last14Days = Array.from({ length: 14 }, (_, index) => {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() - (13 - index));
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    return {
      key,
      label: date.toLocaleDateString("fr-FR", { weekday: "short", day: "2-digit" }),
      count: 0,
    };
  });
  const registrationsByDay = new Map(last14Days.map((day) => [day.key, day]));
  scoped.forEach((record) => {
    const date = new Date(record.at);
    if (Number.isNaN(date.getTime())) return;
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    const day = registrationsByDay.get(key);
    if (day) day.count += 1;
  });
  const chartMax = Math.max(1, ...last14Days.map((day) => day.count));
  const recent = scoped.slice().sort((a, b) => b.at.localeCompare(a.at)).slice(0, 6);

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
      <PageTitle eyebrow={user?.role === "admin" ? "ADMINISTRATION GÉNÉRALE" : user?.role === "responsable_ceb" ? "ESPACE RESPONSABLE" : "ESPACE PAROISSIAL"} title="Tableau de bord" detail="Vue d’ensemble des inscriptions et des opérations à traiter dans votre périmètre." />
      <NoticeBox notice={notice} />
      <NotificationsCard />
      <div className="react-actions"><button className="btn" disabled={busy} onClick={() => void refresh()}>{busy ? "Synchronisation…" : "Synchroniser avec Supabase"}</button></div>
      <div className="react-stat-grid">
        <Stat label="Dossiers visibles" value={scoped.length} />
        <Stat label="En attente" value={pending} />
        <Stat label="Validés" value={valid} />
        <Stat label="Paiements à contrôler" value={pendingPayment} />
      </div>
      <Card>
        <div className="react-admin-row"><div><h2>Inscriptions · 14 derniers jours</h2><p className="mu">Nombre de dossiers reçus par jour dans votre périmètre.</p></div><b>{last14Days.reduce((sum, day) => sum + day.count, 0)} au total</b></div>
        <div className="react-dashboard-chart" role="img" aria-label="Graphique des inscriptions sur les quatorze derniers jours">
          {last14Days.map((day) => (
            <div className="react-dashboard-chart-day" key={day.key} title={`${day.key} : ${day.count} inscription(s)`}>
              <span>{day.count}</span>
              <div><i style={{ height: `${day.count ? Math.max(5, (day.count / chartMax) * 100) : 0}%` }} /></div>
              <small>{day.label}</small>
            </div>
          ))}
        </div>
      </Card>
      <Card>
        <h2>Tâches à traiter</h2>
        <div className="react-admin-row">
          <div><b>{pending} dossier(s) en attente</b><p className="mu">Vérifiez les inscriptions et leurs pièces justificatives.</p></div>
          <Link className="btn sm" to="/admin/inscriptions">Ouvrir les inscriptions</Link>
        </div>
        <div className="react-admin-row">
          <div><b>{pendingPayment} paiement(s) à contrôler</b><p className="mu">Vérifiez les déclarations de paiement et la caisse.</p></div>
          {user?.role !== "paroisse" && <Link className="btn sm" to="/admin/paiements">Ouvrir les paiements</Link>}
        </div>
      </Card>
      <div className="react-grid">
        <AdminShortcut href="/admin/inscriptions" icon="📋" title="Inscriptions" detail="Consulter, rechercher et traiter les dossiers." />
        <AdminShortcut href="/admin/badges" icon="🪪" title="Badges" detail="Aperçu et impression des badges (lot A4)." />
        {user?.role !== "paroisse" && <AdminShortcut href="/admin/paiements" icon="💳" title="Paiements" detail="Suivre les déclarations et règlements." />}
        <AdminShortcut href="/admin/documents" icon="📄" title="Documents" detail="Exporter les listes (PDF, Word, CSV)." />
        <AdminShortcut href="/admin/statistiques" icon="📊" title="Statistiques" detail="Suivre la répartition des dossiers." />
        {user?.role === "admin" && <AdminShortcut href="/admin/structure" icon="⛪" title="Structures" detail="Voir les paroisses, doyennés et CEB." />}
        <AdminShortcut href="/admin/transport" icon="🚌" title="Transport" detail="Préparer les listes logistiques." />
        {user?.role !== "responsable_ceb" && <AdminShortcut href="/admin/echanges" icon="🔄" title="Échanges" detail="Transférer ou importer des inscriptions." />}
        {user?.role === "admin" && <AdminShortcut href="/admin/equipe" icon="👥" title="Équipe" detail="Affecter les comptes et gérer leurs accès." />}
        {user?.role === "admin" && <AdminShortcut href="/admin/invitations" icon="✉️" title="Invitations CEB" detail="Créer, consulter et révoquer les invitations des responsables." />}
        {user?.role === "admin" && <AdminShortcut href="/admin/disponibilite" icon="🕊️" title="Disponibilité des pèlerinages" detail="Choisir le pèlerinage publié et ouvrir ou fermer les inscriptions." />}
        {user?.role === "admin" && <AdminShortcut href="/admin/reglages" icon="⚙️" title="Réglages" detail="Gérer les éditions et les tarifs." />}
      </div>
      <Card><h2>Derniers dossiers reçus</h2>{recent.map((record) => <RegistrationRow key={record.code} record={record} />)}{!scoped.length && <p className="mu">Aucune donnée chargée. Utilisez la synchronisation Supabase.</p>}</Card>
    </div>
  );
}

export function AdminPilgrimageAvailabilityPage() {
  const { user, meta, setMeta } = useApp();
  const [published, setPublished] = useState<{ pel: PilgrimageKey; ed: number } | null>(null);
  const [editionOptions, setEditionOptions] = useState<Array<{ pel: PilgrimageKey; ed: number }>>([]);
  const [editionYears, setEditionYears] = useState<Partial<Record<PilgrimageKey, number[]>>>({});
  const [selectedEdition, setSelectedEdition] = useState<{ pel: PilgrimageKey; ed: number } | null>(null);
  const [availabilityByPilgrimage, setAvailabilityByPilgrimage] = useState<Partial<Record<PilgrimageKey, boolean>>>({});
  const [available, setAvailable] = useState(true);
  const [savedAvailability, setSavedAvailability] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        if (!supabaseClient) throw new Error("Supabase n’est pas configuré.");
        const [configResult, editionsResult] = await Promise.all([
          supabaseClient
            .from("pelerinages_config")
            .select("pub_pel,pub_ed,open_p")
            .eq("id", 1)
            .maybeSingle(),
          supabaseClient.from("edition_settings").select("pel,ed").order("pel").order("ed"),
        ]);
        if (configResult.error) throw configResult.error;
        if (editionsResult.error) throw editionsResult.error;

        const years: Partial<Record<PilgrimageKey, number[]>> = {};
        const options: Array<{ pel: PilgrimageKey; ed: number }> = [];
        for (const row of editionsResult.data || []) {
          if (
            typeof row.pel !== "string" ||
            !Object.prototype.hasOwnProperty.call(PILGRIMAGES, row.pel) ||
            !Number.isInteger(Number(row.ed)) ||
            Number(row.ed) < 2000 ||
            Number(row.ed) > 2099
          ) continue;
          const pel = row.pel as PilgrimageKey;
          const ed = Number(row.ed);
          years[pel] = [...(years[pel] || []), ed];
          options.push({ pel, ed });
        }

        let currentPublication: { pel: PilgrimageKey; ed: number } | null = null;
        const config = configResult.data;
        if (config) {
          if (
            typeof config.pub_pel !== "string" ||
            !Object.prototype.hasOwnProperty.call(PILGRIMAGES, config.pub_pel) ||
            !Number.isInteger(Number(config.pub_ed)) ||
            Number(config.pub_ed) < 2000 ||
            Number(config.pub_ed) > 2099
          ) {
            throw new Error("La configuration du pèlerinage publié est invalide.");
          }
          currentPublication = { pel: config.pub_pel as PilgrimageKey, ed: Number(config.pub_ed) };
        }

        const openP = booleanSettings(config?.open_p);
        const initialSelection = (currentPublication &&
          options.some((option) => option.pel === currentPublication?.pel && option.ed === currentPublication.ed)
          ? currentPublication
          : options[0]) || null;
        const initialAvailability = initialSelection
          ? (openP[initialSelection.pel] ?? meta.open !== false)
          : true;
        if (!active) return;
        setPublished(currentPublication);
        setEditionOptions(options);
        setEditionYears(years);
        setAvailabilityByPilgrimage(openP);
        setSelectedEdition(initialSelection);
        setAvailable(initialAvailability);
        setSavedAvailability(initialAvailability);
        setMeta((current) => ({
          ...current,
          ...(currentPublication ? { pub: currentPublication } : {}),
          openP,
        }));
        setNotice(options.length
          ? null
          : { kind: "info", text: "Aucune édition n’est configurée. Les dates et tarifs doivent être saisis avant d’activer un pèlerinage." });
      } catch (error) {
        if (active) {
          setNotice({
            kind: "error",
            text: error instanceof Error ? error.message : "Impossible de charger la disponibilité des pèlerinages.",
          });
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [meta.open, setMeta]);

  function selectEdition(value: string) {
    const option = editionOptions.find((item) => `${item.pel}:${item.ed}` === value);
    if (!option) return;
    const nextAvailability = availabilityByPilgrimage[option.pel] ?? meta.open !== false;
    setSelectedEdition(option);
    setAvailable(nextAvailability);
    setSavedAvailability(nextAvailability);
  }

  async function saveAvailability() {
    if (!supabaseClient || user?.role !== "admin" || !selectedEdition) {
      setNotice({ kind: "error", text: "Choisissez une édition configurée avant de la publier." });
      return;
    }

    setBusy(true);
    setNotice(null);
    try {
      const { data: edition, error: editionError } = await supabaseClient
        .from("edition_settings")
        .select("pel,ed")
        .eq("pel", selectedEdition.pel)
        .eq("ed", selectedEdition.ed)
        .maybeSingle();
      if (editionError) throw editionError;
      if (!edition) throw new Error("Cette édition n’est plus configurée. Rechargez la page.");

      const { data: current, error: readError } = await supabaseClient
        .from("pelerinages_config")
        .select("pub_pel,pub_ed,open_p")
        .eq("id", 1)
        .maybeSingle();
      if (readError) throw readError;
      if (
        (published && (!current || current.pub_pel !== published.pel || Number(current.pub_ed) !== published.ed)) ||
        (!published && current)
      ) {
        throw new Error("La publication a changé. Rechargez cette page avant de continuer.");
      }

      const openP = { ...booleanSettings(current?.open_p), [selectedEdition.pel]: available };
      const { data, error } = await supabaseClient
        .from("pelerinages_config")
        .upsert({
          id: 1,
          pub_pel: selectedEdition.pel,
          pub_ed: selectedEdition.ed,
          open_p: openP,
          updated_by: user.nom,
        }, { onConflict: "id" })
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("La disponibilité n’a pas pu être enregistrée.");

      setPublished(selectedEdition);
      setAvailabilityByPilgrimage(openP);
      setMeta((currentMeta) => ({ ...currentMeta, pub: selectedEdition, openP }));
      setSavedAvailability(available);
      setNotice({
        kind: "ok",
        text: `${PILGRIMAGES[selectedEdition.pel].shortName} ${selectedEdition.ed} est publié; les inscriptions sont ${available ? "ouvertes" : "fermées"}.`,
      });
    } catch (error) {
      setNotice({
        kind: "error",
        text: error instanceof Error ? error.message : "Enregistrement de la disponibilité impossible.",
      });
    } finally {
      setBusy(false);
    }
  }

  const selectionIsCurrent = Boolean(
    selectedEdition &&
    published?.pel === selectedEdition.pel &&
    published.ed === selectedEdition.ed,
  );
  const needsSave = Boolean(selectedEdition) &&
    (!selectionIsCurrent || savedAvailability !== available);

  return (
    <div className="react-page react-content">
      <PageTitle eyebrow="ADMINISTRATION" title="Disponibilité des pèlerinages" detail="Choisissez quelle édition publier et ouvrez ou fermez ses inscriptions." />
      <NoticeBox notice={notice} />
      {loading ? <p className="mu">Chargement des éditions configurées…</p> : selectedEdition && (
        <Card>
          <label>Édition à publier
            <select value={`${selectedEdition.pel}:${selectedEdition.ed}`} onChange={(event) => selectEdition(event.target.value)}>
              {editionOptions.map((option) => (
                <option key={`${option.pel}:${option.ed}`} value={`${option.pel}:${option.ed}`}>
                  {PILGRIMAGES[option.pel].shortName} · édition {option.ed}
                </option>
              ))}
            </select>
          </label>
          {published && <p className="mu">Édition actuellement publiée : {PILGRIMAGES[published.pel].shortName} · {published.ed}.</p>}
          <label className="react-check">
            <input type="checkbox" checked={available} onChange={(event) => setAvailable(event.target.checked)} />
            Ouvrir les inscriptions à l’édition sélectionnée
          </label>
          <p className="mu">Seules les éditions déjà configurées (avec dates et tarifs) peuvent être publiées. Un seul pèlerinage est publié à la fois.</p>
          <button className="btn" disabled={busy || !needsSave} onClick={() => void saveAvailability()}>
            {busy ? "Enregistrement…" : "Publier cette édition"}
          </button>
        </Card>
      )}
      {!loading && (
        <Card>
          <h2>Pèlerinages et éditions</h2>
          {Object.entries(PILGRIMAGES).map(([key, item]) => {
            const pilgrimage = key as PilgrimageKey;
            const years = editionYears[pilgrimage] || [];
            const isPublished = published?.pel === pilgrimage;
            return (
              <div className="react-admin-row" key={pilgrimage}>
                <div>
                  <b>{item.name}</b>
                  <p className="mu">{item.place}</p>
                  <p className="mu">
                    {isPublished
                      ? `Publié · Édition ${published.ed} · inscriptions ${(availabilityByPilgrimage[pilgrimage] ?? meta.open !== false) ? "ouvertes" : "fermées"}`
                      : years.length
                      ? `Édition(s) configurée(s) : ${years.join(", ")} · non publiée`
                      : "Aucune édition configurée"}
                  </p>
                </div>
              </div>
            );
          })}
          <p className="mu">Pour publier un autre pèlerinage, une personne chargée de la configuration doit d’abord créer son édition avec ses dates et tarifs.</p>
        </Card>
      )}
    </div>
  );
}

export function AdminRegistrationsPage() {
  const { user, records, setRecords } = useApp();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busyCode, setBusyCode] = useState("");
  const scoped = useScopedRecords(records, user);
  const filtered = scoped.filter((record) => {
    const searchText = `${record.nom} ${record.prenom} ${record.tel} ${record.code}`.toLocaleLowerCase("fr");
    return (!search || searchText.includes(search.toLocaleLowerCase("fr"))) &&
      (!statusFilter || canonicalStatus(record.statut) === statusFilter);
  });

  async function changeStatus(record: PilgrimRecord, status: RegistrationStatus) {
    if (!supabaseClient) return setNotice({ kind: "error", text: "Supabase n’est pas configuré." });
    let motif = "";
    if (status === "a_corriger" || status === "refuse") {
      const requested = window.prompt(status === "a_corriger" ? "Indiquez les corrections demandées :" : "Indiquez le motif du refus :");
      if (requested === null) return;
      motif = requested.trim();
      if (motif.length < 5) {
        setNotice({ kind: "error", text: "Le motif doit contenir au moins cinq caractères." });
        return;
      }
    }
    setBusyCode(record.code);
    setNotice(null);
    try {
      const { error } = await supabaseClient.rpc("transition_pilgrim_status", {
        p_code: record.code,
        p_status: status,
        p_motif: motif,
      });
      if (error) throw error;
      setRecords((current) => current.map((item) => item.code === record.code ? { ...item, statut: status, motif } : item));
      setNotice({ kind: "ok", text: `Statut de ${record.prenom} ${record.nom} mis à jour.` });
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? `Mise à jour impossible : ${error.message}` : "Mise à jour impossible." });
    } finally {
      setBusyCode("");
    }
  }

  return (
    <div className="react-page react-content">
      <PageTitle eyebrow="GESTION" title="Inscriptions" detail="Les transitions sont contrôlées côté serveur et enregistrées dans le journal d’audit." />
      <Card>
        <NoticeBox notice={notice} />
        <div className="react-form-row">
          <label>Recherche<input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Nom, téléphone ou code" /></label>
          <label>Statut<select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="">Tous</option><option value="soumis">Soumis</option><option value="a_corriger">À corriger</option><option value="verifie_ceb">Vérifié par la CEB</option><option value="valide">Validé</option><option value="refuse">Refusé</option><option value="annule">Annulé</option></select></label>
        </div>
        <p className="mu">{filtered.length} dossier(s)</p>
        {filtered.map((record) => (
          <div className="react-admin-row" key={record.code}>
            <div><span className="react-eyebrow">{PILGRIMAGES[record.pel].shortName} · {record.ed}</span><h3>{record.prenom} {record.nom}</h3><p className="mu">{record.code} · {formatPhone(record.tel)} · {PARISHES.find((parish) => parish.id === record.par)?.name || "Paroisse non renseignée"}{record.ceb ? ` · ${record.ceb}` : ""}</p>{record.motif && <p className="react-notice info">{record.motif}</p>}</div>
            <StatusBadge status={record.statut} />
            <div className="react-actions">
              {user?.role === "responsable_ceb" && ["soumis", "a_corriger", "en_attente"].includes(canonicalStatus(record.statut)) && <>
                <button className="btn sm sec" disabled={busyCode === record.code} onClick={() => void changeStatus(record, "a_corriger")}>Demander une correction</button>
                <button className="btn sm" disabled={busyCode === record.code} onClick={() => void changeStatus(record, "verifie_ceb")}>Vérifier et transmettre</button>
              </>}
              {user?.role === "admin" && canonicalStatus(record.statut) === "verifie_ceb" && <>
                <button className="btn sm" disabled={busyCode === record.code} onClick={() => void changeStatus(record, "valide")}>Valider</button>
                <button className="btn sm sec" disabled={busyCode === record.code} onClick={() => void changeStatus(record, "refuse")}>Refuser</button>
              </>}
              {user?.role === "admin" && !isCancelled(record.statut) && <button className="btn sm sec" disabled={busyCode === record.code} onClick={() => void changeStatus(record, "annule")}>Annuler</button>}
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
  const declared = scoped.filter((record) => record.dpay?.status === "pend" || record.dpay?.status === "verifie_ceb");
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

  async function reviewDeclaration(record: PilgrimRecord, decision: "verifie_ceb" | "ok" | "rej") {
    if (!supabaseClient) {
      setNotice({ kind: "error", text: "Supabase n’est pas configuré." });
      return;
    }
    if (!record.dpay) return;
    let reason = "";
    if (decision === "rej") {
      const requested = window.prompt("Indiquez le motif du rejet du paiement :");
      if (requested === null) return;
      reason = requested.trim();
      if (reason.length < 4) {
        setNotice({ kind: "error", text: "Le motif du rejet doit contenir au moins quatre caractères." });
        return;
      }
    }
    setBusyCode(record.code);
    setNotice(null);
    try {
      const { error } = await supabaseClient.rpc("review_payment_declaration", {
        p_code: record.code,
        p_decision: decision,
        p_reason: reason,
      });
      if (error) throw error;
      const declaration = { ...record.dpay, status: decision, reason: reason || undefined };
      setRecords((current) => current.map((item) => item.code === record.code
        ? { ...item, dpay: declaration }
        : item));
            let ledgerRefreshFailed = false;
      if (decision === "ok") {
        const { data: rows, error: paymentError } = await supabaseClient
          .from("payments")
          .select("*")
          .eq("code", record.code);
        if (paymentError) {
          ledgerRefreshFailed = true;
        } else {
          const payments = (rows || [])
            .map((row, index) => toPaymentRecord(row as Record<string, unknown>, index + meta.seq))
            .filter((payment): payment is PaymentRecord => Boolean(payment));
          setMeta((current) => {
            const mergedPay = [...current.pay.filter((payment) => payment.code !== record.code), ...payments];
            const pn = current.pn.map((n) => ({ ...n }));
            const pnlog = [...(current.pnlog || [])];
            const pnlast = { ...(current.pnlast || {}) };
            const decl = record.dpay;
            const op = (decl?.mode === "wave" || decl?.mode === "orange_money") ? decl.mode : null;
            const active = op ? pn.find((n) => n.id === (decl?.numberId || 0) && n.op === op) : null;
            if (op && active && active.cap > 0) {
              const received = mergedPay
                .filter((p) => p.nid === active.id && !p.ann)
                .reduce((sum, p) => sum + (Number(p.montant) || 0), 0);
              if (received >= active.cap) {
                const nextNumber = pn.find((n) => n.op === op && n.id !== active.id && n.num && !n.manual && n.slot !== active.slot);
                const now = new Date().toISOString();
                if (nextNumber) {
                  active.manual = true;
                  nextNumber.manual = false;
                  pnlast[op] = nextNumber.id;
                  pnlog.push({ d: now, op, from: active.id, to: nextNumber.id, why: `Plafond atteint (${received}/${active.cap} FCFA)` });
                } else if (!pnlog.some((l) => l.from === active.id && String(l.why).startsWith("Plafond atteint"))) {
                  pnlog.push({ d: now, op, from: active.id, to: null, why: `Plafond atteint (${received}/${active.cap} FCFA) — aucun numéro de secours` });
                }
              }
            }
            return { ...current, pay: mergedPay, pn, pnlog: pnlog.slice(-30), pnlast };
          });
        }
      }
      setNotice({
        kind: ledgerRefreshFailed ? "info" : "ok",
        text: ledgerRefreshFailed
          ? "Paiement confirmé dans Supabase, mais le journal local n’a pas pu être actualisé."
          : decision === "verifie_ceb"
          ? "Déclaration vérifiée et transmise à l’administrateur."
          : decision === "ok"
            ? "Paiement confirmé dans Supabase. La validation de l’inscription reste une étape distincte."
            : "Déclaration de paiement rejetée.",
      });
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
      setNotice({ kind: "error", text: "La référence de transaction'est obligatoire pour un paiement mobile." });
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
          <div><h3>{record.prenom} {record.nom}</h3><p className="mu">{record.code} · {record.dpay?.mode} · Réf. {record.dpay?.ref} · {formatMoney(record.dpay?.amount || 0)} · {record.dpay?.status === "verifie_ceb" ? "Vérifié par la CEB" : "En attente de vérification CEB"}</p></div>
          <div className="react-actions">
            {user?.role === "responsable_ceb" && record.dpay?.status === "pend" && <button className="btn sm" disabled={busyCode === record.code} onClick={() => void reviewDeclaration(record, "verifie_ceb")}>Transmettre à l’admin</button>}
            {user?.role === "admin" && <><button className="btn sm" disabled={busyCode === record.code} onClick={() => void reviewDeclaration(record, "ok")}>Confirmer le paiement</button><button className="btn sm sec" disabled={busyCode === record.code} onClick={() => void reviewDeclaration(record, "rej")}>Rejeter</button></>}
          </div>
        </div>)}
        {!declared.length && <p className="mu">Aucune déclaration de paiement en attente dans les dossiers chargés.</p>}
      </Card>
      {user?.role === "admin" && <Card><h2>Enregistrer un paiement reçu</h2>
        <form className="react-form" onSubmit={(event) => void addManualPayment(event)}>
          <label>Dossier<select required name="code" defaultValue=""><option value="" disabled>Choisir une inscription</option>{scoped.map((record) => <option key={record.code} value={record.code}>{record.code} — {record.prenom} {record.nom}</option>)}</select></label>
          <div className="react-form-row"><label>Montant (FCFA)<input type="number" name="amount" min="1" required /></label><label>Nature<select name="type"><option value="inscription">Inscription</option><option value="badge">Badge</option><option value="transport">Transport</option><option value="hebergement">Hébergement</option><option value="repas">Repas</option><option value="autre">Autre</option></select></label></div>
          <label>Moyen<select name="mode"><option value="especes">Espèces</option><option value="wave">Wave</option><option value="orange_money">Orange Money</option><option value="virement">Virement</option></select></label>
          <label>Référence de transaction (obligatoire pour Wave/Orange Money)<input name="ref" /></label>
          <button className="btn">Enregistrer le paiement</button>
        </form>
      </Card>}
      <Card>
        <h2>Soldes par pèlerin</h2>
        {scoped.filter((record) => !isCancelled(record.statut)).map((record) => {
          const tariff = meta.tarP[record.pel] || meta.tar;
          const due = ["badge", "transport", "hebergement", "repas"].reduce((sum, key) => sum + (Number(tariff[key]) || 0), 0);
          const paid = meta.pay.filter((payment) => payment.code === record.code).reduce((sum, payment) => sum + payment.montant, 0);
          return <div className="react-admin-row" key={record.code}>
            <div><b>{record.prenom} {record.nom}</b><p className="mu">{record.code} · Attendu {formatMoney(due)} · Réglé {formatMoney(paid)}</p></div>
            <b>{due > 0 ? paid >= due ? "Soldé" : `Reste ${formatMoney(due - paid)}` : "Tarif non défini"}</b>
          </div>;
        })}
        {!scoped.some((record) => !isCancelled(record.statut)) && <p className="mu">Aucun dossier actif dans ce périmètre.</p>}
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
              {user?.role === "admin" && payment.montant > 0 && !payment.rev && !canceled && <button className="btn sm sec" disabled={!payment.dbId || busyPaymentId === payment.id} onClick={() => void reversePayment(record, payment)}>{busyPaymentId === payment.id ? "Contre-passation…" : "Contre-passer"}</button>}
            </div>
          </div>;
        })}
        {!journal.length && <p className="mu">Aucune écriture comptable chargée dans ce périmètre.</p>}
      </Card>
      <Card>
        <h2>Numéros de paiement &amp; basculement automatique</h2>
        <p className="mu">4 numéros configurables (2 Orange Money, 2 Wave). Bascule automatique vers le numéro de secours quand le plafond est atteint (traçable).</p>
        <div className="react-list">
          {meta.pn.map((n) => {
            const received = meta.pay.filter((p) => p.nid === n.id && !p.ann).reduce((sum, p) => sum + (Number(p.montant) || 0), 0);
            const active = !n.manual && Boolean(n.num);
            return <div className="react-admin-row" key={n.id}>
              <div><b>{n.op === "wave" ? "Wave" : "Orange Money"} · Numéro {n.slot}</b><p className="mu">{formatPhone(n.num) || "Non configuré"}{n.label ? ` · ${n.label}` : ""}{n.cap ? ` · Plafond ${formatMoney(n.cap)}` : ""}</p></div>
              <span className="mu">Reçu {formatMoney(received)}</span>
              <b>{active ? "Actif" : "Inactif/secours"}</b>
            </div>;
          })}
        </div>
      </Card>
      <Card>
        <h2>Journal de basculement</h2>
        {!(meta.pnlog || []).length && <p className="mu">Aucun basculement enregistré.</p>}
        {(meta.pnlog || []).slice().reverse().map((log, index) => {
          const from = meta.pn.find((n) => n.id === log.from);
          const to = meta.pn.find((n) => n.id === log.to);
          return <div className="react-admin-row" key={`${log.d}-${index}`}>
            <div><b>{log.op === "wave" ? "Wave" : "Orange Money"}</b><p className="mu">{new Date(log.d).toLocaleString("fr-FR")}</p></div>
            <span className="mu">{from ? formatPhone(from.num) : "—"} → {to ? formatPhone(to.num) : "Aucun secours"}</span>
            <span className="mu">{log.why}</span>
          </div>;
        })}
      </Card>
    </div>
  );
}

export function AdminTeamPage() {
  const { user, listStaffProfiles, updateStaffProfile } = useApp();
  const [profiles, setProfiles] = useState<StaffProfile[]>([]);
  const [assignments, setAssignments] = useState<Array<{
    id: number;
    user_id: string;
    ceb_id: number;
    assignment_role: "principal" | "adjoint";
    status: "active" | "disabled";
  }>>([]);
  const [cebNames, setCebNames] = useState<Record<number, string>>({});
  const [drafts, setDrafts] = useState<Record<string, {
    role: AccountProfile["role"];
    parishId: number | null;
    status: StaffProfile["status"];
  }>>({});
  const [busyId, setBusyId] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);

  useEffect(() => {
    let active = true;
    void Promise.all([
      listStaffProfiles(),
      supabaseClient?.from("ceb_responsables").select("id,user_id,ceb_id,assignment_role,status").order("ceb_id"),
      supabaseClient?.from("ceb").select("id,nom"),
    ]).then(([rows, assignmentResult, cebResult]) => {
      if (!active) return;
      if (assignmentResult?.error) throw assignmentResult.error;
      if (cebResult?.error) throw cebResult.error;
      setProfiles(rows);
      setAssignments((assignmentResult?.data || []) as typeof assignments);
      setCebNames(Object.fromEntries((cebResult?.data || []).map((ceb) => [Number(ceb.id), String(ceb.nom)])));
    }).catch((error: unknown) => {
      if (active) setNotice({
        kind: "error",
        text: error instanceof Error ? error.message : "Impossible de charger les profils.",
      });
    });
    return () => { active = false; };
  }, [listStaffProfiles]);

  async function revokeAssignment(assignmentId: number) {
    if (!supabaseClient || !window.confirm("Retirer cette personne de la CEB ?")) return;
    setBusyId(String(assignmentId));
    setNotice(null);
    try {
      const { error } = await supabaseClient.rpc("revoke_ceb_assignment", { p_assignment_id: assignmentId });
      if (error) throw error;
      setAssignments((current) => current.map((item) => item.id === assignmentId ? { ...item, status: "disabled" } : item));
      const refreshedProfiles = await listStaffProfiles();
      setProfiles(refreshedProfiles);
      setNotice({ kind: "ok", text: "Affectation CEB retirée." });
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? error.message : "Retrait de l’affectation impossible." });
    } finally {
      setBusyId("");
    }
  }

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
      <Card><h2>Attribuer un accès CEB</h2><p className="mu">Un responsable doit créer et confirmer son compte pèlerin, puis accepter un code d’invitation associé à une CEB. Le rôle ne peut pas être accordé directement depuis cette liste.</p><Link className="btn sec" to="/admin/invitations">Gérer les invitations CEB</Link></Card>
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
                <span>CEB : {assignments.filter((item) => item.user_id === profile.user_id && item.status === "active").map((item) => cebNames[item.ceb_id] || `#${item.ceb_id}`).join(", ") || "Aucune affectation active"}</span>
              </div>
              <label>Rôle<select disabled={isSelf} value={draft.role} onChange={(event) => editProfile(profile, "role", event.target.value)}>
                <option value="pelerin">Pèlerin</option>
                <option value="paroisse">Responsable paroissial</option>
                <option value="responsable_ceb" disabled>Responsable (par invitation)</option>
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
      <Card><h2>Affectations CEB actives</h2>
        {assignments.filter((assignment) => assignment.status === "active").map((assignment) => {
          const profile = profiles.find((item) => item.user_id === assignment.user_id);
          return <div className="react-admin-row" key={assignment.id}>
            <div><b>{cebNames[assignment.ceb_id] || `CEB #${assignment.ceb_id}`} · {assignment.assignment_role === "principal" ? "Principal" : "Adjoint"}</b><p className="mu">{profile?.display_name || profile?.email || assignment.user_id}</p></div>
            <button className="btn sm sec" disabled={busyId === String(assignment.id)} onClick={() => void revokeAssignment(assignment.id)}>Retirer</button>
          </div>;
        })}
        {!assignments.some((assignment) => assignment.status === "active") && <p className="mu">Aucune affectation CEB active.</p>}
      </Card>
    </div>
  );
}

interface AuditEvent {
  id: number;
  actor_id: string | null;
  entity_type: string;
  entity_id: string;
  action: string;
  before_data: unknown;
  after_data: unknown;
  created_at: string;
}

export function AdminAuditPage() {
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<Notice | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        if (!supabaseClient) throw new Error("Supabase n’est pas configuré.");
        const { data, error } = await supabaseClient
          .from("audit_events")
          .select("id,actor_id,entity_type,entity_id,action,before_data,after_data,created_at")
          .order("created_at", { ascending: false })
          .limit(200);
        if (error) throw error;
        if (active) setEvents((data || []) as AuditEvent[]);
      } catch (error) {
        if (active) {
          setNotice({
            kind: "error",
            text: error instanceof Error ? `Chargement du journal impossible : ${error.message}` : "Chargement du journal impossible.",
          });
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  return (
    <div className="react-page react-content">
      <PageTitle eyebrow="ADMINISTRATION" title="Journal d’audit" detail="Historique des actions importantes effectuées sur la plateforme." />
      <NoticeBox notice={notice} />
      <Card>
        <h2>Événements récents ({events.length})</h2>
        {loading && <p className="mu">Chargement du journal…</p>}
        {events.map((event) => {
          const data = (event.after_data && typeof event.after_data === "object"
            ? event.after_data
            : null) as Record<string, unknown> | null;
          const summaryParts: string[] = [];
          if (data?.email) summaryParts.push(`E-mail : ${String(data.email)}`);
          if (data?.title) summaryParts.push(`Campagne : ${String(data.title)}`);
          if (data?.statut) summaryParts.push(`Statut : ${String(data.statut)}`);
          if (data?.role) summaryParts.push(`Rôle : ${String(data.role)}`);
          if (data?.nom) summaryParts.push(`Nom : ${String(data.nom)}`);
          if (data?.reason) summaryParts.push(`Motif : ${String(data.reason)}`);
          return (
            <div className="react-admin-row" key={event.id} style={{ flexWrap: "wrap", gap: "0.5rem" }}>
              <div>
                <b>{formatAuditTitle(event.action, event.entity_type, event.entity_id)}</b>
                {summaryParts.length > 0 && <p className="mu">{summaryParts.join(" · ")}</p>}
              </div>
              <time className="mu" dateTime={event.created_at}>{new Date(event.created_at).toLocaleString("fr-FR")}</time>
            </div>
          );
        })}
        {!loading && !events.length && !notice && <p className="mu">Aucun événement enregistré.</p>}
      </Card>
    </div>
  );
}

interface CebInvitationRow {
  id: string;
  ceb_id: number;
  target_email: string | null;
  assignment_role: "principal" | "adjoint";
  max_uses: number;
  use_count: number;
  expires_at: string;
  revoked_at: string | null;
  created_at: string;
}

export function AdminInvitationsPage() {
  const [cebs, setCebs] = useState<CebRecord[]>([]);
  const [invitations, setInvitations] = useState<CebInvitationRow[]>([]);
  const [cebId, setCebId] = useState("");
  const [assignmentRole, setAssignmentRole] = useState<"principal" | "adjoint">("adjoint");
  const [maxUses, setMaxUses] = useState("1");
  const [expiresInDays, setExpiresInDays] = useState("7");
  const [targetEmail, setTargetEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  async function load() {
    if (!supabaseClient) {
      setNotice({ kind: "error", text: "Supabase n’est pas configuré." });
      return;
    }
    const [cebResult, inviteResult] = await Promise.all([
      supabaseClient.from("ceb").select("id,parish_id,nom,is_active").order("parish_id").order("nom"),
      supabaseClient.from("ceb_invitations")
        .select("id,ceb_id,target_email,assignment_role,max_uses,use_count,expires_at,revoked_at,created_at")
        .order("created_at", { ascending: false }),
    ]);
    if (cebResult.error) throw cebResult.error;
    if (inviteResult.error) throw inviteResult.error;
    const activeCebs = (cebResult.data || []) as CebRecord[];
    setCebs(activeCebs);
    setInvitations((inviteResult.data || []) as CebInvitationRow[]);
    if (!cebId && activeCebs.some((ceb) => ceb.is_active)) {
      setCebId(String(activeCebs.find((ceb) => ceb.is_active)?.id || ""));
    }
  }

  useEffect(() => {
    let active = true;
    void load().catch((error: unknown) => {
      if (active) setNotice({ kind: "error", text: error instanceof Error ? error.message : "Chargement impossible." });
    });
    return () => { active = false; };
  }, []);

  async function createInvitation(event: FormEvent) {
    event.preventDefault();
    if (!supabaseClient) return setNotice({ kind: "error", text: "Supabase n’est pas configuré." });
    setBusy(true);
    setNotice(null);
    setCode("");
    try {
      const { data, error } = await supabaseClient.functions.invoke("ceb-invitation", {
        body: {
          action: "create",
          ceb_id: Number(cebId),
          assignment_role: assignmentRole,
          max_uses: Number(maxUses),
          expires_in_days: Number(expiresInDays),
          target_email: targetEmail.trim() || null,
        },
      });
      if (error) throw error;
      if (!data || typeof data.code !== "string") throw new Error("Le serveur n’a pas retourné le code d’invitation.");
      setCode(data.code);
      setNotice({ kind: "ok", text: `Invitation créée. Elle expire le ${new Date(data.expires_at).toLocaleString("fr-FR")}.` });
      await load();
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? error.message : "Création de l’invitation impossible." });
    } finally {
      setBusy(false);
    }
  }

  async function revokeInvitation(invitation: CebInvitationRow) {
    if (!supabaseClient || !window.confirm("Révoquer cette invitation ? Elle ne pourra plus être utilisée.")) return;
    setBusy(true);
    setNotice(null);
    try {
      const { error } = await supabaseClient.rpc("revoke_ceb_invitation", { p_invitation_id: invitation.id });
      if (error) throw error;
      setInvitations((current) => current.map((item) => item.id === invitation.id
        ? { ...item, revoked_at: new Date().toISOString() }
        : item));
      setNotice({ kind: "ok", text: "Invitation révoquée." });
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? error.message : "Révocation impossible." });
    } finally {
      setBusy(false);
    }
  }

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(code);
      setNotice({ kind: "ok", text: "Code copié. Il ne sera plus affiché après avoir quitté cette page." });
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? `Copie impossible : ${error.message}` : "Copie impossible." });
    }
  }

  const cebName = (id: number) => cebs.find((ceb) => ceb.id === id)?.nom || `CEB #${id}`;
  const usable = (invitation: CebInvitationRow) =>
    !invitation.revoked_at && invitation.use_count < invitation.max_uses && new Date(invitation.expires_at) > new Date();

  return (
    <div className="react-page react-content">
      <PageTitle eyebrow="ÉQUIPE" title="Invitations des responsables" detail="Les codes sont générés côté serveur, stockés sous forme hachée et affichés une seule fois." />
      <NoticeBox notice={notice} />
      <p><Link className="btn sec" to="/admin/equipe">Retour aux comptes responsables</Link></p>
      <Card><h2>Créer une invitation</h2>
        <form className="react-form" onSubmit={(event) => void createInvitation(event)}>
          <label>CEB *<select required value={cebId} onChange={(event) => setCebId(event.target.value)}><option value="">Choisir une CEB active</option>{cebs.filter((ceb) => ceb.is_active).map((ceb) => <option value={ceb.id} key={ceb.id}>{ceb.nom} · {PARISHES.find((parish) => parish.id === ceb.parish_id)?.name || "Paroisse"}</option>)}</select></label>
          <div className="react-form-row">
            <label>Fonction dans la CEB<select value={assignmentRole} onChange={(event) => {
              const nextRole = event.target.value as "principal" | "adjoint";
              setAssignmentRole(nextRole);
              if (nextRole === "principal") setMaxUses("1");
            }}><option value="principal">Responsable principal</option><option value="adjoint">Responsable adjoint</option></select></label>
            <label>Utilisations autorisées<input type="number" min="1" max="25" required disabled={assignmentRole === "principal"} value={maxUses} onChange={(event) => setMaxUses(event.target.value)} /></label>
          </div>
          <div className="react-form-row">
            <label>Expiration (jours)<input type="number" min="1" max="30" required value={expiresInDays} onChange={(event) => setExpiresInDays(event.target.value)} /></label>
            <label>E-mail du destinataire (facultatif)<input type="email" value={targetEmail} onChange={(event) => setTargetEmail(event.target.value)} /></label>
          </div>
          <button className="btn" disabled={busy || !cebId}>{busy ? "Création…" : "Créer le code d’invitation"}</button>
        </form>
        {code && <div className="react-subsection"><h3>Code à transmettre</h3><p className="react-code">{code}</p><p className="mu">Copiez-le maintenant et transmettez-le au responsable. Le code brut ne sera pas conservé ni réaffiché.</p><button className="btn sec" onClick={() => void copyCode()}>Copier le code</button></div>}
      </Card>
      <Card><h2>Invitations enregistrées ({invitations.length})</h2>
        {invitations.map((invitation) => <div className="react-admin-row" key={invitation.id}>
          <div><b>{cebName(invitation.ceb_id)} · {invitation.assignment_role === "principal" ? "Principal" : "Adjoint"}</b><p className="mu">{invitation.target_email || "Tout compte pèlerin avec code"} · {invitation.use_count}/{invitation.max_uses} utilisation(s) · expire le {new Date(invitation.expires_at).toLocaleString("fr-FR")}</p></div>
          <b>{usable(invitation) ? "Disponible" : invitation.revoked_at ? "Révoquée" : "Terminée"}</b>
          {usable(invitation) && <button className="btn sm sec" disabled={busy} onClick={() => void revokeInvitation(invitation)}>Révoquer</button>}
        </div>)}
        {!invitations.length && <p className="mu">Aucune invitation créée.</p>}
      </Card>
    </div>
  );
}

export function CebInvitationPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, authLoading, refreshSessionProfile } = useApp();
  const [code, setCode] = useState(() => {
    try { return sessionStorage.getItem("pop_ceb_invitation") || ""; } catch { return ""; }
  });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  function updateCode(value: string) {
    const normalized = value.toUpperCase().trim();
    setCode(normalized);
    try { sessionStorage.setItem("pop_ceb_invitation", normalized); } catch { /* Storage is optional. */ }
  }

  async function redeem(event: FormEvent) {
    event.preventDefault();
    if (!supabaseClient || !user) return setNotice({ kind: "error", text: "Connectez-vous avec un compte pèlerin avant d’utiliser ce code." });
    setBusy(true);
    setNotice(null);
    try {
      const { error } = await supabaseClient.functions.invoke("ceb-invitation", {
        body: { action: "redeem", code },
      });
      if (error) throw error;
      const refreshed = await refreshSessionProfile();
      if (refreshed?.role !== "responsable_ceb") throw new Error("L’affectation'est enregistrée, mais le profil n’a pas pu être actualisé. Reconnectez-vous.");
      try { sessionStorage.removeItem("pop_ceb_invitation"); } catch { /* Storage is optional. */ }
      setNotice({ kind: "ok", text: "Invitation acceptée. Votre espace responsable est activé." });
      navigate("/admin", { replace: true });
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? error.message : "Utilisation du code impossible." });
    } finally {
      setBusy(false);
    }
  }

  if (authLoading) return <div className="react-loading" role="status">Vérification de votre session…</div>;
  return (
    <div className="react-page react-content">
      <PageTitle eyebrow="ACCÈS ÉQUIPE" title="Invitation responsable" detail="Le code est à usage limité et doit être accepté depuis un compte pèlerin avec adresse e-mail confirmée." />
      <Card className="react-narrow-card"><NoticeBox notice={notice} />
        {!user ? <><p>Connectez-vous à votre compte pèlerin ou créez-en un, confirmez votre e-mail, puis revenez ici pour saisir le code.</p><Link className="btn" to="/connexion" state={{ from: { pathname: location.pathname, search: location.search } }}>Connexion / créer un compte</Link></> : user.role === "admin" || user.role === "paroisse" ? <p>Cette invitation doit être acceptée par un compte pèlerin, pas par un compte de gestion.</p> : user.role === "responsable_ceb" && !code ? <p>Votre compte a déjà un rôle responsable. Vous pouvez ouvrir votre espace de gestion.</p> : (
          <form className="react-form" onSubmit={(event) => void redeem(event)}>
            <label>Code d’invitation<input required autoComplete="off" value={code} onChange={(event) => updateCode(event.target.value)} placeholder="CEB-…" /></label>
            <button className="btn" disabled={busy || !code}>{busy ? "Vérification…" : "Accepter l’invitation"}</button>
          </form>
        )}
      </Card>
    </div>
  );
}

export function AdminSettingsPage() {
  const { user, meta, setMeta, syncToSupabase, syncFromSupabase, demoMode, enableDemoMode, disableDemoMode } = useApp();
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
        <h2>Mode démo (données fictives)</h2>
        <p className="mu">Permet de tester l'application sans Supabase avec des inscriptions d'exemple. Aucune donnée réelle n’est envoyée.</p>
        <div className="react-actions">
          {!demoMode ? <button className="btn" onClick={enableDemoMode}>Activer le mode démo</button> : <button className="btn sec" onClick={disableDemoMode}>Désactiver le mode démo</button>}
          <span className={`react-status ${demoMode ? "react-status-ok" : "react-status-warn"}`}>{demoMode ? "Mode démo actif" : "Mode démo inactif"}</span>
        </div>
      </Card>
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

function paginationItems(current: number, total: number): Array<number | "ellipsis"> {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const items: Array<number | "ellipsis"> = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) items.push("ellipsis");
  for (let p = start; p <= end; p += 1) items.push(p);
  if (end < total - 1) items.push("ellipsis");
  items.push(total);
  return items;
}

export function AdminBadgesPage() {
  const { user, records, campaigns, activeCampaign, syncFromSupabase, reloadCampaigns } = useApp();
  const visible = useScopedRecords(records, user);
  const campaignScope = useCampaignScope(visible, campaigns, activeCampaign);
  const { scopedRecords } = campaignScope;
  const [notice, setNotice] = useState<Notice | null>(null);
  const [pilgrimage, setPilgrimage] = useState("");
  const [edition, setEdition] = useState("");
  const [parishFilter, setParishFilter] = useState("");
  const [cebFilter, setCebFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("valide");
  const [q, setQ] = useState("");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [pageSize, setPageSize] = useState(12);
  const [page, setPage] = useState(1);
  const [previewRecord, setPreviewRecord] = useState<PilgrimRecord | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void syncFromSupabase().catch(() => undefined);
    void reloadCampaigns().catch(() => undefined);
  }, [syncFromSupabase, reloadCampaigns]);

  useEffect(() => {
    setPage(1);
  }, [campaignScope.effectiveSelectValue, pilgrimage, edition, parishFilter, cebFilter, statusFilter, q, pageSize]);

  useEffect(() => {
    if (!previewRecord) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPreviewRecord(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [previewRecord]);

  const editions = Array.from(new Set(scopedRecords.filter((r) => !pilgrimage || r.pel === pilgrimage).map((r) => r.ed))).sort((a, b) => b - a);
  const cebOptions = Array.from(new Set(scopedRecords.map((r) => r.ceb).filter((c): c is string => Boolean(c)))).sort((a, b) => a.localeCompare(b, "fr"));

  const filtered = scopedRecords.filter((record) => {
    if (pilgrimage && record.pel !== pilgrimage) return false;
    if (edition && record.ed !== Number(edition)) return false;
    if (parishFilter && record.par !== Number(parishFilter)) return false;
    if (cebFilter && (record.ceb || "") !== cebFilter) return false;
    const st = canonicalStatus(record.statut);
    if (statusFilter === "actifs" && (st === "annule" || st === "refuse")) return false;
    if (statusFilter === "valide" && st !== "valide") return false;
    if (q && !`${record.nom} ${record.prenom} ${record.code} ${record.tel} ${record.ceb || ""}`.toLocaleLowerCase("fr").includes(q.toLocaleLowerCase("fr"))) return false;
    return true;
  });

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIndex = (safePage - 1) * pageSize;
  const pageRecords = filtered.slice(startIndex, startIndex + pageSize);
  const rangeStart = filtered.length ? startIndex + 1 : 0;
  const rangeEnd = Math.min(filtered.length, startIndex + pageRecords.length);

  function goToPage(next: number) {
    const clamped = Math.max(1, Math.min(totalPages, next));
    setPage(clamped);
    document.getElementById("badges-list-top")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function downloadBatch(target: PilgrimRecord[], label: string) {
    if (!target.length) {
      setNotice({ kind: "info", text: "Aucun badge à générer pour cette sélection." });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      await downloadBadgesBatchPdf(target, campaigns, `badges-${label}-${edition || "toutes"}-${new Date().toISOString().slice(0, 10)}.pdf`);
      setNotice({ kind: "ok", text: `${target.length} badge(s) généré(s) en PDF (4 badges par page A4).` });
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? `Génération impossible : ${error.message}` : "Génération impossible." });
    } finally {
      setBusy(false);
    }
  }

  async function printAll() {
    if (!filtered.length) {
      setNotice({ kind: "info", text: "Aucun badge à imprimer pour ces filtres." });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const result = await printBadgesBatchPdf(filtered, campaigns, `planches-badges-${edition || "toutes"}-${new Date().toISOString().slice(0, 10)}.pdf`);
      setNotice({
        kind: "ok",
        text: result === "opened"
          ? `Planche de ${filtered.length} badge(s) ouverte pour impression A4 (4 badges 100×120 mm par page avec traits de coupe — imprimez à 100 %).`
          : `Pop-up bloquée : la planche PDF de ${filtered.length} badge(s) a été téléchargée avec les traits de coupe.`,
      });
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? `Impression impossible : ${error.message}` : "Impression impossible." });
    } finally {
      setBusy(false);
    }
  }

  const previewCampaign = previewRecord
    ? campaigns.find((c) => c.id === previewRecord.campaignId)
      || campaigns.find((c) => c.pel === previewRecord.pel && c.edition_year === previewRecord.ed)
    : undefined;

  return (
    <div className="react-page react-content">
      <PageTitle
        eyebrow="BADGES · IMPRESSION & DÉCOUPE"
        title="Badges des pèlerins"
        detail="Visualisez les badges par pages ou en liste compacte, puis téléchargez ou imprimez-les en planches A4 avec traits de coupe (4 badges 100×120 mm par page)."
      />
      <CampaignFilterBar
        label="Campagne affichée pour les badges"
        value={campaignScope.effectiveSelectValue}
        onChange={campaignScope.setSelectedCampaignKey}
        onResetToOpen={() => campaignScope.setSelectedCampaignKey("auto")}
        selectedCampaignKey={campaignScope.selectedCampaignKey}
        openCampaigns={campaignScope.openCampaigns}
        archivedCampaigns={campaignScope.archivedCampaigns}
        activeCampaignView={campaignScope.activeCampaignView}
        totalRecordsCount={visible.length}
        isNoOpenMode={campaignScope.isNoOpenMode}
      />
      <Card>
        <NoticeBox notice={notice} />
        <div className="react-form-row-4">
          <label>Pèlerinage<select value={pilgrimage} onChange={(e) => { setPilgrimage(e.target.value); setEdition(""); }}><option value="">Tous</option>{Object.values(PILGRIMAGES).map((it) => <option key={it.code} value={it.code}>{it.shortName}</option>)}</select></label>
          <label>Édition<select value={edition} onChange={(e) => setEdition(e.target.value)}><option value="">Toutes</option>{editions.map((y) => <option key={y} value={y}>{y}</option>)}</select></label>
          <label>Paroisse<select value={parishFilter} onChange={(e) => setParishFilter(e.target.value)}><option value="">Toutes les paroisses</option>{PARISHES.map((p) => <option key={p.id} value={p.id}>{p.name} — {p.locality}</option>)}</select></label>
          <label>CEB<select value={cebFilter} onChange={(e) => setCebFilter(e.target.value)}><option value="">Toutes les CEB</option>{cebOptions.map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
        </div>
        <div className="react-form-row" style={{ marginTop: 10 }}>
          <label>Statut<select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}><option value="actifs">Actifs (hors annulés/rejetés)</option><option value="valide">Validés uniquement</option><option value="tous">Tous les dossiers</option></select></label>
          <label>Recherche<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nom, prénom, code, téléphone, CEB" /></label>
        </div>
        <p className="mu">
          {filtered.length} badge(s) trouvé(s) · {Math.ceil(filtered.length / 4)} planche(s) A4 à découper (traits de coupe pointillés, imprimer en taille réelle 100 %).
        </p>
        <div className="react-actions">
          <button className="btn" disabled={busy || !filtered.length} onClick={() => void printAll()}>
            {busy ? "Préparation…" : `Imprimer tout (${filtered.length})`}
          </button>
          <button className="btn sec" disabled={busy || !filtered.length} onClick={() => void downloadBatch(filtered, "tous")}>
            {busy ? "Génération du PDF…" : `Télécharger PDF A4 (${filtered.length})`}
          </button>
          {totalPages > 1 && (
            <button className="btn sec" disabled={busy || !pageRecords.length} onClick={() => void downloadBatch(pageRecords, `page-${safePage}`)}>
              PDF page {safePage} ({pageRecords.length})
            </button>
          )}
        </div>
      </Card>

      {filtered.length ? (
        <>
          <div id="badges-list-top" className="react-badges-bar">
            <span className="mu">
              Affichage <b>{rangeStart}–{rangeEnd}</b> sur <b>{filtered.length}</b> badge(s)
              {totalPages > 1 && <> · Page <b>{safePage}</b> / {totalPages}</>}
            </span>
            <div className="react-badges-bar-controls">
              <div className="react-chart-seg" role="group" aria-label="Mode d’affichage des badges">
                <button type="button" className={viewMode === "grid" ? "on" : ""} onClick={() => setViewMode("grid")}>Grille</button>
                <button type="button" className={viewMode === "list" ? "on" : ""} onClick={() => setViewMode("list")}>Liste</button>
              </div>
              <label className="react-badges-perpage">
                Par page
                <select value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))}>
                  <option value={12}>12</option>
                  <option value={24}>24</option>
                  <option value={48}>48</option>
                  <option value={96}>96</option>
                </select>
              </label>
            </div>
          </div>

          {viewMode === "grid" ? (
            <div className="react-badge-grid">
              {pageRecords.map((record) => <BadgeCard key={record.code} record={record} />)}
            </div>
          ) : (
            <Card className="react-badge-list-card">
              {pageRecords.map((record) => {
                const campaign = campaigns.find((c) => c.id === record.campaignId)
                  || campaigns.find((c) => c.pel === record.pel && c.edition_year === record.ed);
                const isMinor = (() => { const a = calculateAge(record.dob, record.ed); return a !== null && a < 18; })();
                const parish = PARISHES.find((p) => p.id === record.par);
                const initials = `${record.prenom?.[0] || ""}${record.nom?.[0] || ""}`.toUpperCase() || "P";
                return (
                  <div className="react-badge-list-row" key={record.code}>
                    {record.photo ? (
                      <img className="react-badge-thumb" src={record.photo} alt="" />
                    ) : (
                      <div className="react-badge-thumb-fallback" aria-hidden="true">{initials}</div>
                    )}
                    <div className="react-badge-list-info">
                      <b>{record.prenom} {record.nom}</b>
                      <p className="mu">
                        {record.code} · {PILGRIMAGES[record.pel]?.shortName} {record.ed} · {parish?.locality || "—"}{record.ceb ? ` · ${record.ceb}` : ""}
                      </p>
                    </div>
                    <StatusBadge status={record.statut} />
                    <div className="react-row-actions">
                      <button className="btn sm sec" type="button" onClick={() => setPreviewRecord(record)}>Aperçu</button>
                      <button className="btn sm" type="button" onClick={() => void downloadSingleBadgePdf(record, campaign)}>PDF</button>
                      {isMinor && (
                        <button className="btn sm sec" type="button" onClick={() => void downloadParentalAuthorizationPdf(record)}>
                          Autorisation
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </Card>
          )}

          {totalPages > 1 && (
            <nav className="react-pagination" aria-label="Pagination des badges">
              <button type="button" disabled={safePage <= 1} aria-label="Première page" onClick={() => goToPage(1)}>«</button>
              <button type="button" disabled={safePage <= 1} onClick={() => goToPage(safePage - 1)}>‹ Préc.</button>
              {paginationItems(safePage, totalPages).map((item, idx) =>
                item === "ellipsis" ? (
                  <span key={`e-${idx}`} className="react-pagination-ellipsis">…</span>
                ) : (
                  <button
                    key={item}
                    type="button"
                    className={item === safePage ? "active" : ""}
                    aria-current={item === safePage ? "page" : undefined}
                    onClick={() => goToPage(item)}
                  >
                    {item}
                  </button>
                ),
              )}
              <button type="button" disabled={safePage >= totalPages} onClick={() => goToPage(safePage + 1)}>Suiv. ›</button>
              <button type="button" disabled={safePage >= totalPages} aria-label="Dernière page" onClick={() => goToPage(totalPages)}>»</button>
            </nav>
          )}
        </>
      ) : (
        <Card><p className="mu">Aucun pèlerin pour ces filtres.</p></Card>
      )}

      {previewRecord && (
        <div className="react-modal-backdrop" role="dialog" aria-modal="true" aria-label="Aperçu du badge" onClick={() => setPreviewRecord(null)}>
          <div className="react-modal react-badge-modal" onClick={(e) => e.stopPropagation()}>
            <div className="react-badge-modal-head">
              <div>
                <h2>{previewRecord.prenom} {previewRecord.nom}</h2>
                <p className="mu">{previewRecord.code}</p>
              </div>
              <StatusBadge status={previewRecord.statut} />
            </div>
            <PilgrimBadge record={previewRecord} campaign={previewCampaign} />
            <div className="react-actions" style={{ justifyContent: "center", marginTop: 4 }}>
              <button className="btn sm" type="button" onClick={() => void downloadSingleBadgePdf(previewRecord, previewCampaign)}>
                Télécharger PDF
              </button>
              <button className="btn sm sec" type="button" onClick={() => setPreviewRecord(null)}>
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}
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
      canonicalStatus(record.statut),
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
      const eventLabel = `${pilgrimage ? PILGRIMAGES[pilgrimage as PilgrimageKey].shortName : "Tous les pèlerinages"} · ${edition || "Toutes éditions"}`;
      const groups = PARISHES.map((parish) => ({
        title: `Liste des inscrits — ${parish.name}`,
        subtitle: `${parish.locality} · ${eventLabel}`,
        records: filtered.filter((record) => record.par === parish.id),
      })).filter((group) => group.records.length > 0);
      const unassigned = filtered.filter((record) => !PARISHES.some((parish) => parish.id === record.par));
      if (unassigned.length) {
        groups.push({
          title: "Liste des inscrits — Paroisse non renseignée",
          subtitle: eventLabel,
          records: unassigned,
        });
      }
      await exportPilgrimsGroupedPdf(groups, "listes-inscriptions");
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
  const active = scoped.filter((record) => !isCancelled(record.statut));
  const maxCount = (arr: Array<[string, number]>) => Math.max(1, ...arr.map(([, n]) => n));

  const statusCounts: Array<[string, number]> = [
    ["En attente", scoped.filter((record) => ["soumis", "a_corriger", "verifie_ceb", "en_attente"].includes(canonicalStatus(record.statut))).length],
    ["Validées", scoped.filter((record) => canonicalStatus(record.statut) === "valide").length],
    ["Annulées", scoped.filter((record) => isCancelled(record.statut)).length],
  ];
  const pilgrimageCounts = Object.values(PILGRIMAGES).map((pilgrimage) => [
    pilgrimage.shortName,
    scoped.filter((record) => record.pel === pilgrimage.code).length,
  ] as [string, number]);
  const parishCounts = Array.from(active.reduce((map, record) => {
    const label = PARISHES.find((parish) => parish.id === record.par)?.name || "Paroisse non définie";
    map.set(label, (map.get(label) || 0) + 1);
    return map;
  }, new Map<string, number>()).entries()).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const dayKeys = Array.from({ length: 14 }, (_, i) => {
    const d = new Date(); d.setHours(0,0,0,0); d.setDate(d.getDate() - (13 - i));
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
  });
  const byDay = dayKeys.map((key) => scoped.filter((r) => typeof r.at === "string" && r.at.slice(0,10) === key).length);
  const maxDay = Math.max(1, ...byDay);
  const statusColors = ["#d4a017", "#16a34a", "#b45353"];

  return (
    <div className="react-page react-content">
      <PageTitle eyebrow="VUE D'ENSEMBLE" title="Statistiques" detail="L'essentiel des inscriptions en un coup d'oeil (barres, courbe, camembert, carte 3D)." />
      <div className="react-stat-grid">
        <Stat value={scoped.length} label="Dossiers" />
        <Stat value={statusCounts[1][1]} label="Validés" />
        <Stat value={statusCounts[0][1]} label="En attente" />
        <Stat value={statusCounts[2][1]} label="Annulés" />
      </div>
      <div className="react-grid-2">
        <Card>
          <h2>Par pèlerinage (barres verticales)</h2>
          <p className="mu">Axe vertical : nombre d’inscrits · Axe horizontal : pèlerinage</p>
          <div className="react-analytics-scroll">
            <div className="react-analytics-bars">
              {pilgrimageCounts.map(([label, count]) => (
                <div key={label} className="react-analytics-bar-col">
                  <div style={{fontSize:12,fontWeight:700}}>{count}</div>
                  <div style={{height:`${Math.max(4,(count/maxCount(pilgrimageCounts))*130)}px`,background:"#2b6cb0",borderRadius:"6px 6px 0 0",margin:"4px 6px 0"}} />
                  <div style={{fontSize:11,marginTop:6}}>{label}</div>
                </div>
              ))}
            </div>
          </div>
        </Card>
        <Card>
          <h2>Répartition par statut (camembert)</h2>
          <div style={{display:"flex",alignItems:"center",gap:16,flexWrap:"wrap"}}>
            <svg viewBox="0 0 42 42" width="160" height="160" aria-label="Camembert des statuts">
              {(() => {
                const total = Math.max(1, statusCounts.reduce((s,[,n])=>s+n,0));
                let offset = 0;
                return statusCounts.map(([,n],i) => {
                  const pct = (n/total)*100;
                  const el = <circle key={i} r="15.915" cx="21" cy="21" fill="transparent" stroke={statusColors[i]} strokeWidth="6" strokeDasharray={`${pct} ${100-pct}`} strokeDashoffset={-offset} />;
                  offset += pct; return el;
                });
              })()}
              <circle r="10" cx="21" cy="21" fill="var(--card)" />
              <text x="21" y="22" textAnchor="middle" fontSize="5" fill="var(--tx)" fontWeight="700">{scoped.length}</text>
            </svg>
            <div>
              {statusCounts.map(([label,count],i)=>(<div key={label} style={{display:"flex",alignItems:"center",gap:8,margin:"6px 0"}}><span style={{width:12,height:12,background:statusColors[i],borderRadius:3,display:"inline-block"}} />{label}: <b>{count}</b></div>))}
            </div>
          </div>
        </Card>
      </div>
      <Card>
        <h2>Inscriptions (14 jours) — courbe</h2>
        <p className="mu">Axe vertical : inscriptions · Axe horizontal : jours</p>
        <svg viewBox="0 0 560 180" className="react-analytics-line" role="img" aria-label="Courbe des inscriptions sur 14 jours">
          <line x1="30" y1="10" x2="30" y2="150" stroke="#cbd5e1" />
          <line x1="30" y1="150" x2="540" y2="150" stroke="#cbd5e1" />
          {[0, Math.ceil(maxDay/2), maxDay].map((tick, i) => <text key={i} x="4" y={150 - (tick/maxDay)*120 + 4} fontSize="10" fill="#64748b">{tick}</text>)}
          {(() => {
            const pts = byDay.map((v,i)=>{ const x=30 + (i*(510/13)); const y=150 - (v/maxDay)*120; return `${x},${y}`; }).join(" ");
            return <>
              <polyline fill="none" stroke="#2b6cb0" strokeWidth="2.5" points={pts} />
              {byDay.map((v,i)=>{ const x=30 + (i*(510/13)); const y=150 - (v/maxDay)*120; return <circle key={i} cx={x} cy={y} r="3" fill="#2b6cb0"><title>{dayKeys[i]}: {v}</title></circle>; })}
              {dayKeys.map((k,i)=> i%2===0 ? <text key={k} x={30 + (i*(510/13))} y="168" fontSize="8" fill="#64748b" textAnchor="middle">{k.slice(5)}</text> : null)}
            </>;
          })()}
        </svg>
      </Card>
      <Card>
        <h2>Paroisses les plus représentées (barres)</h2>
        <p className="mu">Axe horizontal : nombre d’inscrits · Axe vertical : paroisse</p>
        {parishCounts.map(([label, count]) => (
          <div className="react-meter-row" key={label}>
            <span>{label}</span>
            <div><i style={{ width: `${active.length ? Math.max(2, count / maxCount(parishCounts) * 100) : 0}%`, background: "#1f6f4a" }} /></div>
            <b>{count}</b>
          </div>
        ))}
        {!parishCounts.length && <p className="mu">Aucune donnée.</p>}
      </Card>
      <Card>
        <h2>Carte 3D des paroisses</h2>
        <p className="mu">Hauteur des colonnes = nombre d'inscrits (vue 3D simplifiée).</p>
        <div className="react-analytics-scroll">
          <div className="react-analytics-3d">
            <div className="react-analytics-3d-inner">
              {parishCounts.slice(0,6).map(([label, count], i) => {
                const h = 20 + (count / Math.max(1, parishCounts[0][1])) * 120;
                const colors = ["#2b6cb0","#1f6f4a","#d4a017","#7c3aed","#dc6b2f","#0f766e"];
                return (
                  <div key={label} style={{flex:"1 0 52px",textAlign:"center"}}>
                    <div style={{fontSize:12,fontWeight:700}}>{count}</div>
                    <div style={{height:h,background:`linear-gradient(180deg, ${colors[i%colors.length]}dd, ${colors[i%colors.length]})`,borderRadius:"4px 4px 0 0",boxShadow:"8px 8px 0 rgba(0,0,0,0.12)",margin:"4px 4px 0"}} />
                    <div style={{fontSize:10,marginTop:8,lineHeight:1.2}}>{label.split(" ").slice(0,2).join(" ")}</div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        {!parishCounts.length && <p className="mu">Aucune donnée à cartographier.</p>}
      </Card>
    </div>
  );
}

export function AdminTransportPage() {
  const { user, records } = useApp();
  const scoped = useScopedRecords(records, user).filter((record) => !isCancelled(record.statut));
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

function isLocalBackup(value: unknown): value is {
  records: PilgrimRecord[];
  meta: LocalMeta;
} {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const backup = value as Record<string, unknown>;
  if (backup.format !== "pelerinages-digital-backup" || backup.version !== 1 || !Array.isArray(backup.records)) return false;
  if (!backup.meta || typeof backup.meta !== "object" || Array.isArray(backup.meta)) return false;
  const meta = backup.meta as Record<string, unknown>;
  if (
    typeof meta.open !== "boolean" ||
    !meta.tar || typeof meta.tar !== "object" || Array.isArray(meta.tar) ||
    !meta.tarP || typeof meta.tarP !== "object" || Array.isArray(meta.tarP) ||
    !Array.isArray(meta.pay) ||
    !Array.isArray(meta.pn) ||
    !Array.isArray(meta.acc) ||
    !Array.isArray(meta.ceb) ||
    !Number.isInteger(meta.seq) || Number(meta.seq) < 0
  ) return false;
  const isTariffSet = (value: unknown) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const tariffs = value as Record<string, unknown>;
    return ["badge", "transport", "hebergement", "repas"].every((key) =>
      Number.isFinite(Number(tariffs[key])) && Number(tariffs[key]) >= 0,
    );
  };
  const tariffGroups = meta.tarP as Record<string, unknown>;
  if (!isTariffSet(meta.tar) || !Object.values(tariffGroups).every(isTariffSet)) return false;
  const statuses = new Set(["brouillon", "soumis", "a_corriger", "verifie_ceb", "valide", "refuse", "annule", "en_attente", "validee", "annulee"]);
  const validRecord = (record: unknown) => {
    if (!record || typeof record !== "object" || Array.isArray(record)) return false;
    const row = record as Record<string, unknown>;
    return typeof row.code === "string" &&
      /^(POP-ZIG|JMJ|TEM|ENF)-\d{4}-[A-Za-z0-9-]{3,24}$/.test(row.code) &&
      typeof row.pel === "string" && Object.prototype.hasOwnProperty.call(PILGRIMAGES, row.pel) &&
      Number.isInteger(row.ed) && Number(row.ed) >= 2000 && Number(row.ed) <= 2099 &&
      typeof row.nom === "string" && typeof row.prenom === "string" &&
      typeof row.dob === "string" && /^\d{4}-\d{2}-\d{2}$/.test(row.dob) &&
      typeof row.tel === "string" && isValidSenegalPhone(row.tel) &&
      Number.isInteger(row.par) && (row.par === 0 || PARISHES.some((parish) => parish.id === row.par)) &&
      typeof row.statut === "string" && statuses.has(row.statut) &&
      (row.transport === "bus" || row.transport === "bateau") &&
      typeof row.paiement === "string" && typeof row.at === "string" &&
      (row.photo === undefined || typeof row.photo === "string");
  };
  const validPayment = (payment: unknown) => {
    if (!payment || typeof payment !== "object" || Array.isArray(payment)) return false;
    const row = payment as Record<string, unknown>;
    return typeof row.code === "string" && typeof row.date === "string" &&
      Number.isFinite(Number(row.montant)) && typeof row.mode === "string" && typeof row.type === "string";
  };
  const validPaymentNumber = (number: unknown) => {
    if (!number || typeof number !== "object" || Array.isArray(number)) return false;
    const row = number as Record<string, unknown>;
    return Number.isInteger(row.id) && Number.isInteger(row.slot) &&
      (row.op === "wave" || row.op === "orange_money") && typeof row.num === "string" &&
      typeof row.label === "string" && Number.isFinite(Number(row.cap)) && Number(row.cap) >= 0 && typeof row.manual === "boolean";
  };
  return backup.records.every(validRecord) &&
    meta.pay.every(validPayment) &&
    meta.pn.every(validPaymentNumber);
}

export function AdminExchangesPage() {
  const { user, records, meta, setRecords, setMeta } = useApp();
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

  function downloadBackup() {
    if (user?.role !== "admin") {
      setNotice({ kind: "error", text: "Seul l’administrateur général peut créer une sauvegarde complète." });
      return;
    }
    const backup = {
      format: "pelerinages-digital-backup",
      version: 1,
      createdAt: new Date().toISOString(),
      records,
      meta,
    };
    const blob = new Blob([JSON.stringify(backup)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `sauvegarde-pelerinages-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    setNotice({ kind: "ok", text: "Sauvegarde complète téléchargée. Elle contient des données personnelles et doit être conservée dans un emplacement sécurisé." });
  }

  async function restoreBackup(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    setNotice(null);
    try {
      if (user?.role !== "admin") throw new Error("Seul l’administrateur général peut restaurer une sauvegarde.");
      if (file.size > 50 * 1024 * 1024) throw new Error("Le fichier dépasse la limite de 50 Mo.");
      if (!window.confirm("La restauration remplacera les inscriptions et réglages locaux de ce navigateur. Les données Supabase ne seront pas modifiées. Continuer ?")) return;
      const parsed: unknown = JSON.parse(await file.text());
      if (!isLocalBackup(parsed)) throw new Error("Le fichier n’est pas une sauvegarde Pèlerinages Digital valide.");
      setRecords(() => parsed.records);
      setMeta(() => parsed.meta);
      setNotice({ kind: "ok", text: `Sauvegarde restaurée : ${parsed.records.length} dossier(s) et réglages locaux. Utilisez ensuite la synchronisation pour envoyer les données vers Supabase.` });
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? error.message : "Restauration impossible." });
    } finally {
      input.value = "";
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
        imported.push({ ...record, statut: "soumis", remoteSync: "pending" });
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
      {user?.role === "admin" && <Card><h2>Sauvegarde complète</h2><p className="mu">La sauvegarde inclut les inscriptions, photos, paiements et réglages présents dans ce navigateur. Elle contient des données personnelles : stockez-la de façon sécurisée.</p><div className="react-actions"><button className="btn" onClick={downloadBackup}>Télécharger une sauvegarde</button><label className="btn sec react-file-button">Restaurer une sauvegarde<input type="file" accept="application/json,.json" onChange={(event) => void restoreBackup(event)} /></label></div><p className="mu">La restauration remplace les données locales de ce navigateur uniquement; elle ne modifie pas directement Supabase.</p></Card>}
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

async function downloadParentalAuthorizationPdf(record: PilgrimRecord) {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF();
  const parish = PARISHES.find((p) => p.id === record.par);
  const tut = (record.tut || {}) as Record<string, string>;
  doc.setFont("helvetica", "bold"); doc.setFontSize(14);
  doc.text("AUTORISATION PARENTALE / TUTELLE", 105, 18, { align: "center" });
  doc.setFontSize(10); doc.setFont("helvetica", "normal");
  doc.text(`Pèlerinage : ${PILGRIMAGES[record.pel].name} - Edition ${record.ed}`, 14, 32);
  doc.text(`Pèlerin : ${record.prenom} ${record.nom} (${record.sexe || "-"})`, 14, 40);
  doc.text(`Date de naissance : ${record.dob}   Code : ${record.code}`, 14, 48);
  doc.text(`Paroisse : ${parish?.name || "-"} (${parish?.locality || ""})   CEB : ${record.ceb || "-"}`, 14, 56);
  doc.line(14, 62, 196, 62);
  doc.setFont("helvetica", "bold"); doc.text("Représentant légal", 14, 72); doc.setFont("helvetica", "normal");
  doc.text(`Nom : ${tut.nom || "-"}    Lien : ${tut.lien || "-"}`, 14, 80);
  doc.text(`Téléphone : ${tut.tel || "-"}`, 14, 88);
  doc.text(`Adulte accompagnateur : ${tut.acc || "-"}    Tél. : ${tut.accTel || "-"}`, 14, 96);
  doc.line(14, 104, 196, 104);
  doc.setFont("helvetica", "bold"); doc.text("Déclaration", 14, 114); doc.setFont("helvetica", "normal");
  const body = `Je soussigné(e) ${tut.nom || "________________"}, ${tut.lien || "représentant légal"} du/de la mineur(e) nommé(e) ci-dessus, autorise sa participation au pèlerinage indiqué. J'atteste avoir pris connaissance des conditions d'organisation et m'engage à être joignable au numéro indiqué.`;
  doc.splitTextToSize(body, 180).forEach((line: string, i: number) => doc.text(line, 14, 124 + i * 6));
  doc.text(`Consentement : ${tut.consent ? "OUI" : "NON"}`, 14, 154);
  doc.text(`Signature électronique (nom saisi) : ${tut.sign || "-"}`, 14, 162);
  doc.text(`Date : ${new Date(record.at).toLocaleDateString("fr-FR")}`, 14, 170);
  doc.line(14, 200, 90, 200); doc.text("Signature du représentant légal", 14, 206);
  doc.line(120, 200, 196, 200); doc.text("Cachet / Responsable paroisse", 120, 206);
  doc.setFontSize(8); doc.text("Document généré par Pèlerinages Digital - à présenter si demandé.", 105, 285, { align: "center" });
  doc.save(`autorisation-parentale-${record.code}.pdf`);
}

function BadgeCard({ record }: { record: PilgrimRecord }) {
  const { campaigns } = useApp();
  const isMinor = (() => { const a = calculateAge(record.dob, record.ed); return a !== null && a < 18; })();
  const campaign = campaigns.find((c) => c.id === record.campaignId)
    || campaigns.find((c) => c.pel === record.pel && c.edition_year === record.ed);
  return (
    <Card className="react-badge-card">
      <div className="react-badge-card-top">
        <b>{record.prenom} {record.nom}</b>
        <StatusBadge status={record.statut} />
      </div>
      <PilgrimBadge record={record} campaign={campaign} />
      <div className="react-actions" style={{ justifyContent: "center" }}>
        <button className="btn sm" type="button" onClick={() => void downloadSingleBadgePdf(record, campaign)}>
          Télécharger badge PDF
        </button>
        {isMinor && (
          <button className="btn sm sec" type="button" onClick={() => void downloadParentalAuthorizationPdf(record)}>
            Autorisation parentale (PDF)
          </button>
        )}
      </div>
    </Card>
  );
}

function useScopedRecords(records: PilgrimRecord[], user: AccountProfile | null) {
  return useMemo(
    () => user?.role === "responsable_ceb"
      ? records.filter((record) => record.cebId !== undefined && user.cebIds?.includes(record.cebId))
      : user?.role === "paroisse"
        ? records.filter((record) => record.par === user.par)
        : records,
    [records, user],
  );
}

function PageTitle({ eyebrow, title, detail }: { eyebrow: string; title: string; detail: string }) {
  return <div className="react-page-title"><span className="react-eyebrow">{eyebrow}</span><h1>{title}</h1><p>{detail}</p></div>;
}

function StatusBadge({ status }: { status: RegistrationStatus }) {
  const normalized = canonicalStatus(status);
  const labels: Record<string, string> = {
    brouillon: "Brouillon",
    soumis: "Soumis",
    a_corriger: "À corriger",
    verifie_ceb: "Vérifié par la CEB",
    valide: "Validé",
    refuse: "Refusé",
    annule: "Annulé",
  };
  return <span className={`react-status ${normalized}`}>{labels[normalized] || "En attente"}</span>;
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
