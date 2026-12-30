import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useApp } from "../AppContext";
import {
  CASAMANCE_REGIONS,
  PARISHES,
  PILGRIMAGES,
  calculateAge,
  formatBadgeReference,
  formatMoney,
  formatPhone,
  isValidSenegalPhone,
  normalizePhone,
  resolvePilgrimageKey,
  type CebRecord,
  type PilgrimRecord,
} from "../domain";
import { ensureCebForParish, getSupabaseErrorMessage, supabaseClient } from "../supabaseClient";
import { canonicalPilgrimStatus } from "./exportUtils";
import { PilgrimBadge, downloadSingleBadgePdf } from "./BadgeView";

function compressBadgePhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) {
      reject(new Error("Choisissez un fichier image valide (JPG, PNG, WEBP)."));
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
        reject(new Error("Impossible de traiter cette photo."));
        return;
      }
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.72);
      URL.revokeObjectURL(source);
      resolve(dataUrl);
    };
    image.onerror = () => {
      URL.revokeObjectURL(source);
      reject(new Error("Impossible de lire cette image."));
    };
    image.src = source;
  });
}

export function PelerinDashboardPage() {
  const { user, records, campaigns, activeCampaign, meta, syncMyRecords, reloadCampaigns } = useApp();
  const [busy, setBusy] = useState(false);
  const [payOpenCode, setPayOpenCode] = useState<string | null>(null);
  const [payMode, setPayMode] = useState<"wave" | "orange_money">("wave");
  const [payRef, setPayRef] = useState("");
  const [payPayer, setPayPayer] = useState("");
  const [notice, setNotice] = useState<{ kind: "ok" | "error" | "info"; text: string } | null>(null);
  const [payErrors, setPayErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (user) {
      void syncMyRecords().catch(() => undefined);
      void reloadCampaigns().catch(() => undefined);
    }
  }, [user, syncMyRecords, reloadCampaigns]);

  const myRecords = useMemo(
    () => records.filter((r) => r.uid === user?.id).sort((a, b) => b.at.localeCompare(a.at)),
    [records, user?.id],
  );

  const alreadyRegisteredCurrent = useMemo(() => {
    if (!activeCampaign) return null;
    return myRecords.find(
      (r) => r.campaignId === activeCampaign.id && r.statut !== "annule" && r.statut !== "annulee",
    ) || null;
  }, [activeCampaign, myRecords]);

  const campaignTotal = activeCampaign
    ? activeCampaign.tar_badge + activeCampaign.tar_transport + activeCampaign.tar_hebergement + activeCampaign.tar_repas
    : 0;

    async function submitPaymentDeclaration(e: FormEvent, record: PilgrimRecord) {
    e.preventDefault();
    if (!supabaseClient) return;
    setNotice(null);
    const nextErrors: Record<string, string> = {};
    if (payRef.trim().length < 6) nextErrors.payRef = "La référence de transaction doit contenir au moins 6 caractères.";
    if (payPayer.trim() && !isValidSenegalPhone(payPayer)) nextErrors.payPayer = "Saisissez un numéro de téléphone sénégalais valide.";
    setPayErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    setBusy(true);
    try {
      const slot = meta.pn.find((p) => p.op === payMode && isValidSenegalPhone(p.num) && !p.manual);
      const amount = campaignTotal > 0 ? campaignTotal : (record.dpay?.amount || 5000);
      const { error } = await supabaseClient.rpc("declare_pilgrim_payment", {
        p_code: record.code,
        p_mode: payMode,
        p_ref: payRef.trim(),
        p_payer: payPayer.trim() || normalizePhone(record.tel),
        p_amount: amount,
        p_number_id: slot?.id || 0,
        p_number: slot?.num || "",
      });
      if (error) throw error;
      await syncMyRecords();
      setPayOpenCode(null);
      setPayRef("");
      setPayErrors({});
      setNotice({ kind: "ok", text: "Votre paiement Wave / Orange Money a été déclaré. Votre responsable le vérifiera après réception." });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Déclaration de paiement impossible.";
      const lower = message.toLowerCase();
      if (lower.includes("référence") || lower.includes("reference")) setPayErrors({ payRef: message });
      else if (lower.includes("numéro") || lower.includes("numero") || lower.includes("téléphone")) setPayErrors({ payPayer: message });
      else setNotice({ kind: "error", text: message });
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateBadgePhoto(code: string, file: File | undefined) {
    if (!file || !supabaseClient) return;
    setBusy(true);
    setNotice(null);
    try {
      const dataUrl = await compressBadgePhoto(file);
      const { error } = await supabaseClient.rpc("update_my_pilgrim_photo", {
        p_code: code,
        p_photo: dataUrl,
      });
      if (error) throw error;
      await syncMyRecords();
      setNotice({ kind: "ok", text: "Votre photo de badge a été enregistrée avec succès." });
    } catch (err) {
      setNotice({ kind: "error", text: err instanceof Error ? err.message : "Impossible d’enregistrer la photo." });
    } finally {
      setBusy(false);
    }
  }

  async function handleDownloadBadge(record: PilgrimRecord) {
    setBusy(true);
    setNotice(null);
    try {
      const campaign = campaigns.find((c) => c.id === record.campaignId)
        || campaigns.find((c) => c.pel === record.pel && c.edition_year === record.ed);
      await downloadSingleBadgePdf(record, campaign);
      setNotice({ kind: "ok", text: `Badge PDF téléchargé pour ${record.code}.` });
    } catch (err) {
      setNotice({ kind: "error", text: err instanceof Error ? err.message : "Impossible de générer le badge PDF." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="react-page react-content">
      <div className="react-page-title">
        <span className="react-eyebrow">ESPACE PÈLERIN</span>
        <h1>Bienvenue, {user?.prenom || user?.nom}</h1>
        <p className="mu">Consultez l’état de votre inscription{activeCampaign ? ` à « ${activeCampaign.title} »` : " au pèlerinage"}, gérez votre photo de badge et suivez vos paiements Wave / Orange Money.</p>
      </div>

      {notice && <div className={`react-notice ${notice.kind}`} role="status">{notice.text}</div>}

      <div className="react-grid-2">
        <section className="react-card">
          <h2>Campagne de pèlerinage en cours</h2>
          {activeCampaign ? (
            <>
              <p><b>{activeCampaign.title}</b> ({PILGRIMAGES[activeCampaign.pel]?.shortName} · Édition {activeCampaign.edition_year})</p>
              {activeCampaign.description && <p className="mu">{activeCampaign.description}</p>}
              {activeCampaign.important_dates && <p><b>Dates importantes :</b> {activeCampaign.important_dates}</p>}
              <p><b>Participation totale :</b> {formatMoney(campaignTotal)}</p>
              {alreadyRegisteredCurrent ? (
                <div className="react-notice ok">
                  Vous êtes déjà inscrit pour cette campagne (Code : <b>{alreadyRegisteredCurrent.code}</b> · Statut : <b>{canonicalPilgrimStatus(alreadyRegisteredCurrent.statut)}</b>).
                </div>
              ) : (
                <Link className="btn" to="/pelerin/inscription">S’inscrire au pèlerinage</Link>
              )}
            </>
          ) : (
            <div className="react-notice info">
              Aucun pèlerinage n’est actuellement ouvert aux inscriptions. L’administrateur ouvrira prochainement la campagne.
            </div>
          )}
        </section>

        <section className="react-card">
          <h2>Mon profil personnel</h2>
          <p><b>Nom complet :</b> {user?.nom}</p>
          <p><b>E-mail :</b> {user?.email || "—"}</p>
          <p><b>Téléphone :</b> {user?.phone ? formatPhone(user.phone) : "—"}</p>
          <Link className="btn sec" to="/pelerin/profil">Modifier mes informations</Link>
        </section>
      </div>

      <section className="react-card">
        <h2>Mes inscriptions &amp; badges ({myRecords.length})</h2>
        {!myRecords.length ? (
          <p className="mu">Vous n’avez encore effectué aucune inscription.</p>
        ) : (
          <div className="react-list">
            {myRecords.map((r) => {
              const parishName = PARISHES.find((p) => p.id === r.par)?.name || `Paroisse #${r.par}`;
              const isInactive = r.statut === "annule" || r.statut === "annulee" || r.statut === "refuse";
              const needsPayment = !r.dpay || r.dpay.status === "rej";
              const recordCampaign = campaigns.find((c) => c.id === r.campaignId)
                || campaigns.find((c) => c.pel === r.pel && c.edition_year === r.ed);
              return (
                <div className="react-admin-row" key={r.code} style={{ alignItems: "flex-start", flexDirection: "column", gap: "0.9rem" }}>
                  <div className="react-badge-pelerin-grid">
                    {!isInactive && (
                      <div className="react-badge-pelerin-preview">
                        <PilgrimBadge record={r} campaign={recordCampaign} />
                      </div>
                    )}
                    <div style={{ display: "grid", gap: "0.75rem", flex: "1 1 220px", minWidth: 0, alignContent: "start" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", width: "100%", flexWrap: "wrap", gap: "0.75rem", alignItems: "flex-start" }}>
                        <div>
                          <b>{r.code} · {PILGRIMAGES[r.pel]?.shortName} {r.ed}</b>
                          <p className="mu">CEB : {r.ceb || "—"} ({parishName}) · Transport : {r.transport}</p>
                          <p className="mu" style={{ marginTop: "0.25rem" }}>
                            Paiement : {r.dpay ? `${r.dpay.mode === "wave" ? "Wave" : "Orange Money"} (${r.dpay.status === "ok" ? "Confirmé" : r.dpay.status === "rej" ? "Rejeté" : "En attente de vérification"})` : "Non déclaré"}
                          </p>
                          {r.motif && <p className="mu" style={{ color: "var(--ko)" }}>Message CEB : {r.motif}</p>}
                        </div>
                        <span className="react-badge">{canonicalPilgrimStatus(r.statut)}</span>
                      </div>
                      <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", alignItems: "center" }}>
                        {!isInactive && (
                          <button
                            className="btn sm"
                            type="button"
                            disabled={busy}
                            onClick={() => void handleDownloadBadge(r)}
                          >
                            Télécharger mon badge (PDF)
                          </button>
                        )}
                        {!isInactive && (
                          <label className="btn sm sec react-file-button" style={{ margin: 0 }}>
                            {r.photo ? "Changer ma photo de badge" : "Ajouter ma photo de badge"}
                            <input
                              type="file"
                              accept="image/*"
                              disabled={busy}
                              onChange={(e) => {
                                void handleUpdateBadgePhoto(r.code, e.target.files?.[0]);
                                e.target.value = "";
                              }}
                            />
                          </label>
                        )}
                        {needsPayment && !isInactive && (
                          <button className="btn sm sec" type="button" onClick={() => setPayOpenCode(payOpenCode === r.code ? null : r.code)}>
                            {payOpenCode === r.code ? "Fermer" : "Déclarer un paiement Wave / Orange Money"}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                  {needsPayment && payOpenCode === r.code && r.statut !== "annule" && r.statut !== "refuse" && (
                    <form className="react-form" style={{ width: "100%", marginTop: "0.25rem" }} onSubmit={(e) => void submitPaymentDeclaration(e, r)} noValidate>
                      <div className="react-form-row">
                        <label>Opérateur *
                          <select value={payMode} onChange={(e) => setPayMode(e.target.value as "wave" | "orange_money")}>
                            <option value="wave">Wave</option>
                            <option value="orange_money">Orange Money</option>
                          </select>
                        </label>
                        <label>Référence de transaction *
                          <input required minLength={6} maxLength={40} value={payRef} aria-invalid={Boolean(payErrors.payRef)} aria-describedby={payErrors.payRef ? `pay-ref-error-${r.code}` : undefined} onChange={(e) => { setPayRef(e.target.value); setPayErrors((c) => ({ ...c, payRef: "" })); }} placeholder="Ex : TXN-123456" />
                        </label>
                      </div>
                      {payErrors.payRef && <p id={`pay-ref-error-${r.code}`} className="react-field-error" role="alert">{payErrors.payRef}</p>}
                      <label>Numéro du payeur
                        <input value={payPayer} aria-invalid={Boolean(payErrors.payPayer)} aria-describedby={payErrors.payPayer ? `pay-payer-error-${r.code}` : "pay-payer-hint"} onChange={(e) => { setPayPayer(e.target.value); setPayErrors((c) => ({ ...c, payPayer: "" })); }} placeholder="77 000 00 00" />
                      </label>
                      {payErrors.payPayer ? <p id={`pay-payer-error-${r.code}`} className="react-field-error" role="alert">{payErrors.payPayer}</p> : <p id="pay-payer-hint" className="react-field-hint">Laissez vide pour utiliser le numéro du dossier.</p>}
                      <button className="btn sm" disabled={busy}>{busy ? "Envoi…" : "Envoyer la déclaration"}</button>
                    </form>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

export function PelerinProfilePage() {
  const { user, records, activeCampaign, updateMyProfile, syncMyRecords } = useApp();
  const [prenom, setPrenom] = useState(user?.prenom || "");
  const [nom, setNom] = useState(user?.nomFamille || "");
  const [phone, setPhone] = useState(user?.phone || "");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    setPrenom(user?.prenom || "");
    setNom(user?.nomFamille || "");
    setPhone(user?.phone || "");
  }, [user?.prenom, user?.nomFamille, user?.phone]);

  useEffect(() => {
    if (user) {
      void syncMyRecords().catch(() => undefined);
    }
  }, [user, syncMyRecords]);

  const myRecords = useMemo(
    () =>
      records
        .filter((r) => r.uid === user?.id)
        .sort((a, b) => b.at.localeCompare(a.at)),
    [records, user?.id],
  );
  const activeRecords = useMemo(
    () => myRecords.filter((r) => r.statut !== "annule" && r.statut !== "annulee" && r.statut !== "refuse"),
    [myRecords],
  );
  const latestRecord = activeRecords[0] || myRecords[0] || null;
  const latestParish = latestRecord
    ? PARISHES.find((p) => p.id === latestRecord.par)
    : undefined;

  const fullName = [prenom.trim() || user?.prenom, nom.trim() || user?.nomFamille].filter(Boolean).join(" ")
    || user?.nom
    || "Pèlerin";
  const initials = fullName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("") || "P";

  const hasChanges =
    prenom.trim() !== (user?.prenom || "").trim()
    || nom.trim() !== (user?.nomFamille || "").trim()
    || normalizePhone(phone) !== normalizePhone(user?.phone || "");

  function resetForm() {
    setPrenom(user?.prenom || "");
    setNom(user?.nomFamille || "");
    setPhone(user?.phone || "");
    setFieldErrors({});
    setNotice(null);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    const nextErrors: Record<string, string> = {};
    if (!prenom.trim()) nextErrors.prenom = "Le prénom est obligatoire.";
    if (!nom.trim()) nextErrors.nom = "Le nom est obligatoire.";
    if (!isValidSenegalPhone(phone)) {
      nextErrors.phone = "Saisissez un numéro de téléphone sénégalais valide (ex : 77 123 45 67).";
    }
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    setBusy(true);
    try {
      await updateMyProfile({ prenom: prenom.trim(), nom: nom.trim(), phone: normalizePhone(phone) });
      setNotice({ kind: "ok", text: "Vos informations personnelles ont été enregistrées avec succès." });
    } catch (err) {
      const message = getSupabaseErrorMessage(err, "Mise à jour impossible.");
      if (message.toLowerCase().includes("téléphone") || message.toLowerCase().includes("telephone")) {
        setFieldErrors({ phone: message });
      } else {
        setNotice({ kind: "error", text: message });
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="react-page react-content">
      {/* En-tête profil */}
      <section className="react-profile-hero">
        <div className="react-profile-hero-main">
          <div className="react-profile-avatar">
            {latestRecord?.photo ? (
              <img src={latestRecord.photo} alt={fullName} />
            ) : (
              <span>{initials}</span>
            )}
          </div>
          <div className="react-profile-identity">
            <span className="react-eyebrow">ESPACE PÈLERIN · MON COMPTE</span>
            <h1>{fullName}</h1>
            <p>
              {user?.email || "E-mail non renseigné"}
              {user?.phone ? ` · ${formatPhone(user.phone)}` : ""}
            </p>
            <div className="react-profile-pills">
              <span className="react-profile-pill">Compte pèlerin</span>
              <span className="react-profile-pill ok">Actif</span>
              {latestRecord && (
                <span className="react-profile-pill gold">Badge {latestRecord.code}</span>
              )}
            </div>
          </div>
        </div>
        <div className="react-profile-hero-actions">
          {activeRecords.length > 0 ? (
            <Link className="btn gold sm" to="/pelerin/badge">Voir mon badge</Link>
          ) : activeCampaign ? (
            <Link className="btn gold sm" to="/pelerin/inscription">S’inscrire au pèlerinage</Link>
          ) : null}
          <Link className="btn ghost sm" to="/pelerin/dashboard">Mon suivi</Link>
        </div>
      </section>

      <div className="react-profile-grid">
        {/* Formulaire principal */}
        <section className="react-card react-profile-form-card">
          <div className="react-profile-card-head">
            <div>
              <h2>Informations personnelles</h2>
              <p className="mu">Tenez vos coordonnées à jour pour faciliter le suivi et l’édition de votre badge.</p>
            </div>
            {hasChanges && (
              <span className="react-profile-dirty">Modifications non enregistrées</span>
            )}
          </div>

          {notice && (
            <div className={`react-notice ${notice.kind}`} role="status">
              {notice.text}
            </div>
          )}

          <form className="react-form" onSubmit={(e) => void submit(e)} noValidate>
            <div className="react-profile-email-row">
              <label>
                Adresse e-mail
                <input disabled value={user?.email || ""} />
              </label>
              <span className="react-profile-lock">Protégée</span>
            </div>

            <div className="react-form-row">
              <label>
                Prénom *
                <input
                  required
                  value={prenom}
                  placeholder="Ex : Marie"
                  aria-invalid={Boolean(fieldErrors.prenom)}
                  aria-describedby={fieldErrors.prenom ? "profile-prenom-error" : undefined}
                  onChange={(e) => {
                    setPrenom(e.target.value);
                    setFieldErrors((c) => ({ ...c, prenom: "" }));
                  }}
                />
              </label>
              <label>
                Nom *
                <input
                  required
                  value={nom}
                  placeholder="Ex : Diatta"
                  aria-invalid={Boolean(fieldErrors.nom)}
                  aria-describedby={fieldErrors.nom ? "profile-nom-error" : undefined}
                  onChange={(e) => {
                    setNom(e.target.value);
                    setFieldErrors((c) => ({ ...c, nom: "" }));
                  }}
                />
              </label>
            </div>
            {fieldErrors.prenom && (
              <p id="profile-prenom-error" className="react-field-error" role="alert">{fieldErrors.prenom}</p>
            )}
            {fieldErrors.nom && (
              <p id="profile-nom-error" className="react-field-error" role="alert">{fieldErrors.nom}</p>
            )}

            <label>
              Téléphone *
              <input
                required
                type="tel"
                value={phone}
                aria-invalid={Boolean(fieldErrors.phone)}
                aria-describedby={fieldErrors.phone ? "profile-phone-error" : "profile-phone-hint"}
                onChange={(e) => {
                  setPhone(e.target.value);
                  setFieldErrors((c) => ({ ...c, phone: "" }));
                }}
                placeholder="77 123 45 67"
              />
            </label>
            {fieldErrors.phone ? (
              <p id="profile-phone-error" className="react-field-error" role="alert">{fieldErrors.phone}</p>
            ) : (
              <p id="profile-phone-hint" className="react-field-hint">
                Format sénégalais (ex. 77 123 45 67), utilisé pour vous contacter si nécessaire.
              </p>
            )}

            <div className="react-profile-actions">
              <button className="btn" disabled={busy || !hasChanges}>
                {busy ? "Enregistrement…" : "Enregistrer les modifications"}
              </button>
              {hasChanges && (
                <button className="btn sec" type="button" disabled={busy} onClick={resetForm}>
                  Annuler
                </button>
              )}
              <Link className="btn sec" to="/">Retour à l’accueil</Link>
            </div>
          </form>
        </section>

        {/* Colonne récapitulatif & raccourcis */}
        <aside className="react-profile-aside">
          <section className="react-card">
            <h2>Résumé de mon compte</h2>
            <div className="react-profile-stats">
              <div className="react-profile-stat">
                <span>Inscriptions actives</span>
                <b>{activeRecords.length}</b>
              </div>
              <div className="react-profile-stat">
                <span>Statut du dossier</span>
                <strong>{latestRecord ? canonicalPilgrimStatus(latestRecord.statut) : "Aucun dossier"}</strong>
              </div>
              <div className="react-profile-stat">
                <span>Paroisse &amp; CEB</span>
                <strong>
                  {latestRecord
                    ? `${latestParish?.locality || "—"} · ${latestRecord.ceb || "—"}`
                    : "Non renseigné"}
                </strong>
              </div>
              <div className="react-profile-stat">
                <span>Moyen de transport</span>
                <strong>
                  {latestRecord
                    ? latestRecord.transport === "bateau" ? "Bateau" : "Bus"
                    : "—"}
                </strong>
              </div>
            </div>
          </section>

          <section className="react-card">
            <h2>Accès rapides</h2>
            <div className="react-profile-links">
              <Link to="/pelerin/dashboard">
                <span>Mon suivi</span>
                <small>État des dossiers et paiements</small>
              </Link>
              <Link to="/pelerin/badge">
                <span>Mon badge</span>
                <small>Aperçu et téléchargement PDF</small>
              </Link>
              <Link to="/pelerin/inscription">
                <span>S’inscrire</span>
                <small>{activeCampaign ? activeCampaign.title : "Campagne à venir"}</small>
              </Link>
              <Link to="/aide">
                <span>Aide</span>
                <small>Questions fréquentes et contacts</small>
              </Link>
            </div>
          </section>

          <section className="react-card react-profile-security">
            <h2>Sécurité &amp; confidentialité</h2>
            <p className="mu">
              Votre adresse e-mail et votre rôle de pèlerin sont protégés pour garantir la sécurité de votre compte. Vos données personnelles ne sont accessibles qu’aux responsables autorisés de votre CEB et de l’administration diocésaine.
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}

const DEANERIES = ["Ziguinchor", "Bignona", "Oussouye", "Brin"] as const;
const TUTOR_LINKS = [
  ["pere", "Père"],
  ["mere", "Mère"],
  ["tuteur", "Tuteur légal"],
  ["autre", "Autre représentant légal"],
] as const;

type RegStepId =
  | "struct"
  | "perso"
  | "transport"
  | "besoins"
  | "urg"
  | "tut"
  | "photo"
  | "docs"
  | "pay"
  | "recap";

function ageBracketLabel(age: number): string {
  if (age < 12) return "Moins de 12 ans";
  if (age <= 35) return "Jeunes (12 à 35 ans)";
  if (age <= 49) return "Adultes (36 à 49 ans)";
  return "3e âge (50 ans et plus)";
}

function pilgrimageDestinationLabel(pel: keyof typeof PILGRIMAGES): string {
  if (pel === "POPENGUINE") return "Popenguine (région de Thiès · près de Dakar)";
  if (pel === "JMJ") return "Kafountine / Ziguinchor (Casamance)";
  if (pel === "TEMENTO") return "Sanctuaire Notre-Dame de la Paix, Témento (région de Sédhiou · Casamance)";
  return "Sanctuaire Notre-Dame de la Mission, Élinkine (Oussouye · Basse-Casamance)";
}

export function PelerinRegistrationPage() {
  const { user, activeCampaign, records, meta, syncMyRecords } = useApp();
  const [stepId, setStepId] = useState<RegStepId>("struct");
  const [cebs, setCebs] = useState<CebRecord[]>([]);

  // Étape 1 — Structure ecclésiale / Provenance en Casamance
  const [region, setRegion] = useState<string>("Ziguinchor");
  const [geoDio, setGeoDio] = useState("");
  const [geoParish, setGeoParish] = useState("");
  const [deanery, setDeanery] = useState("");
  const [parishId, setParishId] = useState("");
  const [cebName, setCebName] = useState("");
  const [groupe, setGroupe] = useState("");

  // Étape 2 — Informations personnelles
  const [prenom, setPrenom] = useState(user?.prenom || "");
  const [nom, setNom] = useState(user?.nomFamille || "");
  const [sexe, setSexe] = useState<"M" | "F">("M");
  const [dob, setDob] = useState("");
  const [tel, setTel] = useState(user?.phone || "");
  const [wa, setWa] = useState("");
  const [loc, setLoc] = useState("");
  const [email, setEmail] = useState(user?.email || "");

  // Étape 3 — Transport & logistique
  const [transport, setTransport] = useState<"bus" | "bateau">("bus");
  const [heb, setHeb] = useState(false);
  const [repas, setRepas] = useState(false);

  // Étape 4 — Besoins particuliers
  const [mob, setMob] = useState(false);
  const [enf, setEnf] = useState(false);
  const [allerg, setAllerg] = useState("");
  const [trait, setTrait] = useState("");

  // Étape 5 — Contact d'urgence
  const [emergency, setEmergency] = useState("");
  const [emergencyLink, setEmergencyLink] = useState("");
  const [emergencyPhone, setEmergencyPhone] = useState("");
  const [emergency2, setEmergency2] = useState("");

  // Étape 6 — Autorisation du représentant légal (mineurs)
  const [tpre, setTpre] = useState("");
  const [tnom, setTnom] = useState("");
  const [tlien, setTlien] = useState("pere");
  const [ttel, setTtel] = useState("");
  const [twa, setTwa] = useState("");
  const [tadr, setTadr] = useState("");
  const [tmail, setTmail] = useState("");
  const [anom, setAnom] = useState("");
  const [alien, setAlien] = useState("");
  const [atel, setAtel] = useState("");
  const [pnom, setPnom] = useState("");
  const [ptel, setPtel] = useState("");
  const [acc, setAcc] = useState("");
  const [cons, setCons] = useState(false);
  const [cons2, setCons2] = useState(false);
  const [sign, setSign] = useState("");

  // Étape 7 — Photo du badge
  const [photo, setPhoto] = useState("");

  // Étape 8 — Pièce d'identité (facultatif)
  const [piece, setPiece] = useState("");
  const [pieceNumber, setPieceNumber] = useState("");

  // Étape 9 — Paiement obligatoire
  const [payMode, setPayMode] = useState<"wave" | "orange_money">("wave");
  const [payPayer, setPayPayer] = useState(user?.phone || "");
  const [payRef, setPayRef] = useState("");

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "error" | "info"; text: string } | null>(null);
  const [createdBadge, setCreatedBadge] = useState<PilgrimRecord | null>(null);
  const [badgeDownloaded, setBadgeDownloaded] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const clearFieldError = (name: string) =>
    setFieldErrors((c) => {
      if (!c[name]) return c;
      const n = { ...c };
      delete n[name];
      return n;
    });

  useEffect(() => {
    if (!parishId || !supabaseClient) {
      setCebs([]);
      return;
    }
    void supabaseClient
      .from("ceb")
      .select("id,parish_id,nom,is_active")
      .eq("parish_id", Number(parishId))
      .eq("is_active", true)
      .order("nom")
      .then(({ data }) => setCebs((data || []) as CebRecord[]));
  }, [parishId]);

  const effectivePel = activeCampaign ? resolvePilgrimageKey(activeCampaign.pel, activeCampaign.title) : "POPENGUINE";
  const formKind = PILGRIMAGES[effectivePel].form;
  const isPopenguine = effectivePel === "POPENGUINE";
  const isShortForm = formKind === "short";
  const isChildrenForm = formKind === "children";
  const supportsCasamanceRegions = isShortForm; // JMJ & Témento : Ziguinchor, Sédhiou, Kolda
  const isOutsideZiguinchor = supportsCasamanceRegions && region !== "Ziguinchor";
  const computedAge = activeCampaign && dob ? calculateAge(dob, activeCampaign.edition_year) : null;
  const isMinor = computedAge !== null && computedAge < 18;
  const isChildUnder12 = computedAge !== null && computedAge < 12;
  const allowsBoat = isPopenguine;
  const effectiveTransport: "bus" | "bateau" = allowsBoat ? transport : "bus";

  useEffect(() => {
    if (!supportsCasamanceRegions && region !== "Ziguinchor") {
      setRegion("Ziguinchor");
    }
  }, [supportsCasamanceRegions, region]);

  useEffect(() => {
    if (!allowsBoat && transport !== "bus") {
      setTransport("bus");
    }
  }, [allowsBoat, transport]);

  const visibleSteps = useMemo(() => {
    const base: Array<{ id: RegStepId; title: string; subtitle: string }> =
      isChildrenForm
        ? [
            { id: "perso", title: "Identité de l’enfant", subtitle: "Informations de l’enfant (5 à 18 ans)." },
            { id: "struct", title: "Paroisse & CEB", subtitle: "Paroisse et CEB de l’enfant (transport en bus)." },
            ...(isMinor ? [{ id: "tut" as const, title: "Autorisation parentale", subtitle: "Accord obligatoire du parent ou tuteur légal." }] : []),
            { id: "urg", title: "Contact d’urgence", subtitle: "Personne joignable en cas de besoin." },
            { id: "photo", title: "Photo du badge", subtitle: "Photo d’identité imprimée sur le badge officiel." },
            { id: "pay", title: "Paiement obligatoire", subtitle: "Wave ou Orange Money avant la confirmation." },
            { id: "recap", title: "Validation", subtitle: "Vérifiez vos informations avant de générer le badge." },
          ]
        : isShortForm
          ? [
              { id: "perso", title: "Identité", subtitle: "Inscription rapide : vos informations essentielles." },
              { id: "struct", title: "Votre paroisse", subtitle: "Paroisse et CEB d’origine (transport en bus)." },
              { id: "urg", title: "Contact d’urgence", subtitle: "Personne à prévenir pendant le pèlerinage." },
              { id: "photo", title: "Photo du badge", subtitle: "Photo d’identité imprimée sur votre badge officiel." },
              { id: "pay", title: "Paiement obligatoire", subtitle: "Règlement via Wave ou Orange Money." },
              { id: "recap", title: "Validation", subtitle: "Relisez votre dossier avant la génération du badge." },
            ]
          : [
              { id: "struct", title: "Structure ecclésiale", subtitle: "Choisissez votre doyenné, votre paroisse et votre CEB." },
              { id: "perso", title: "Informations personnelles", subtitle: "Votre identité et vos coordonnées." },
              { id: "transport", title: allowsBoat ? "Transport vers Dakar" : "Transport et options", subtitle: allowsBoat ? "Choix du bateau ou du bus et options logistiques." : "Transport en bus uniquement et options logistiques." },
              { id: "besoins", title: "Besoins particuliers", subtitle: "Assistance éventuelle et indications utiles." },
              { id: "urg", title: "Contact d’urgence", subtitle: "Personne à prévenir pendant le pèlerinage." },
              ...(isMinor ? [{ id: "tut" as const, title: "Autorisation du représentant légal", subtitle: "Obligatoire pour les pèlerins de moins de 18 ans." }] : []),
              { id: "photo", title: "Photo du badge", subtitle: "Votre photo figure sur votre badge officiel." },
              { id: "docs", title: allowsBoat && effectiveTransport === "bateau" ? "Pièce d’identité (obligatoire en bateau)" : "Pièce d’identité (facultatif)", subtitle: allowsBoat && effectiveTransport === "bateau" ? "Obligatoire pour l’embarquement en bateau vers Dakar." : "Informations réservées aux personnes habilitées." },
              { id: "pay", title: "Paiement obligatoire", subtitle: "Règlement via Wave ou Orange Money." },
              { id: "recap", title: "Confirmation", subtitle: "Relisez votre dossier avant l’envoi et la génération du badge." },
            ];
    return base;
  }, [isChildrenForm, isShortForm, isMinor, allowsBoat, effectiveTransport]);

  const currentIndex = Math.max(0, visibleSteps.findIndex((s) => s.id === stepId));
  const currentStep = visibleSteps[currentIndex] || visibleSteps[0];

  useEffect(() => {
    if (!visibleSteps.some((s) => s.id === stepId)) {
      setStepId(visibleSteps[0].id);
    }
  }, [visibleSteps, stepId]);

  const existing = activeCampaign
    ? records.find((r) => r.uid === user?.id && r.campaignId === activeCampaign.id && r.statut !== "annule" && r.statut !== "annulee")
    : null;
  const displayRecord = createdBadge || existing;

  if (!activeCampaign) {
    return (
      <div className="react-page react-content">
        <div className="react-page-title">
          <span className="react-eyebrow">INSCRIPTION</span>
          <h1>Inscriptions fermées</h1>
        </div>
        <section className="react-card react-narrow-card">
          <div className="react-notice info">
            Aucune campagne de pèlerinage n’est actuellement ouverte par l’administrateur. Vous ne pouvez pas soumettre d’inscription pour le moment.
          </div>
          <Link className="btn sec" to="/">Retour à l’accueil</Link>
        </section>
      </div>
    );
  }

  if (displayRecord) {
    return (
      <div className="react-page react-content">
        <div className="react-page-title">
          <span className="react-eyebrow">{createdBadge ? "INSCRIPTION VALIDÉE · BADGE GÉNÉRÉ" : "INSCRIPTION ENREGISTRÉE"}</span>
          <h1>Votre badge de pèlerin est prêt</h1>
        </div>
        <section className="react-card react-narrow-card" style={{ textAlign: "center" }}>
          <div className="react-notice ok" style={{ textAlign: "left" }}>
            {createdBadge ? (
              <>
                Inscription enregistrée pour <b>{activeCampaign.title}</b> (Code : <b>{displayRecord.code}</b>).{" "}
                {badgeDownloaded
                  ? "Votre badge officiel a été généré et téléchargé automatiquement en PDF."
                  : "Votre badge officiel est prêt ci-dessous : cliquez sur « Télécharger mon badge (PDF) » si le téléchargement automatique n’a pas démarré."}
              </>
            ) : (
              <>
                Vous êtes déjà inscrit pour <b>{activeCampaign.title}</b> (Code : <b>{displayRecord.code}</b>, Statut : <b>{canonicalPilgrimStatus(displayRecord.statut)}</b>). Les inscriptions en double sont bloquées.
              </>
            )}
          </div>
          <div style={{ margin: "1rem auto" }}>
            <PilgrimBadge record={displayRecord} campaign={activeCampaign} />
          </div>
          <div style={{ display: "flex", gap: "0.75rem", justifyContent: "center", flexWrap: "wrap", marginTop: "1rem" }}>
            <button
              className="btn"
              type="button"
              onClick={() => void downloadSingleBadgePdf(displayRecord, activeCampaign)}
            >
              {badgeDownloaded ? "Retélécharger mon badge (PDF)" : "Télécharger mon badge (PDF)"}
            </button>
            <Link className="btn sec" to="/pelerin/badge">Ouvrir « Mon badge »</Link>
            <Link className="btn sec" to="/pelerin/dashboard">Voir mon espace pèlerin</Link>
          </div>
        </section>
      </div>
    );
  }

  const totalAmount =
    activeCampaign.tar_badge
    + activeCampaign.tar_transport
    + (heb ? activeCampaign.tar_hebergement : 0)
    + (repas ? activeCampaign.tar_repas : 0);
  const activePaymentSlot = meta.pn.find((p) => p.op === payMode && isValidSenegalPhone(p.num) && !p.manual);
  const selectedParish = PARISHES.find((p) => p.id === Number(parishId));
  const filteredParishes = deanery ? PARISHES.filter((p) => p.deanery === deanery) : PARISHES;

  async function handleRegPhoto(file: File | undefined) {
    if (!file) return;
    try {
      const dataUrl = await compressBadgePhoto(file);
      setPhoto(dataUrl);
      clearFieldError("photo");
      setNotice(null);
    } catch (err) {
      setFieldErrors((c) => ({ ...c, photo: err instanceof Error ? err.message : "Photo invalide." }));
    }
  }

  function validateStep(id: RegStepId): boolean {
    const errs: Record<string, string> = {};
    const emailRe = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

    if (id === "struct") {
      if (isOutsideZiguinchor) {
        if (geoDio.trim().length < 2) errs.geoDio = "Indiquez votre diocèse ou doyenné.";
        if (geoParish.trim().length < 2) errs.geoParish = "Indiquez le nom de votre paroisse.";
        if (cebName.trim().length < 2) errs.cebName = "Saisissez le nom de votre CEB.";
      } else {
        if (!parishId) errs.parishId = "Choisissez votre paroisse.";
        if (cebName.trim().length < 2) errs.cebName = "Saisissez ou choisissez le nom de votre CEB.";
      }
    }

    if (id === "perso") {
      if (prenom.trim().length < 2) errs.prenom = "Le prénom est obligatoire (2 caractères minimum).";
      if (nom.trim().length < 2) errs.nom = "Le nom est obligatoire (2 caractères minimum).";
      if (!dob) {
        errs.dob = "La date de naissance est obligatoire.";
      } else {
        const a = calculateAge(dob, activeCampaign!.edition_year);
        if (a === null || a < 0 || a > 110) errs.dob = "Date de naissance invalide.";
        else if (isChildrenForm && (a < 5 || a > 18)) {
          errs.dob = `Ce pèlerinage accueille les enfants de 5 à 18 ans (âge calculé : ${a} ans).`;
        }
      }
      if (isChildrenForm) {
        const needsOwnPhone = computedAge !== null && computedAge >= 18;
        if (needsOwnPhone && !isValidSenegalPhone(tel)) {
          errs.tel = "Le téléphone est obligatoire pour un participant de 18 ans (ex : 77 123 45 67).";
        } else if (tel.trim() && !isValidSenegalPhone(tel)) {
          errs.tel = "Saisissez un numéro de téléphone sénégalais valide (ex : 77 123 45 67).";
        }
      } else if (isShortForm) {
        if (!isValidSenegalPhone(tel)) errs.tel = "Saisissez un numéro de téléphone sénégalais valide (ex : 77 123 45 67).";
      } else {
        if (!isValidSenegalPhone(tel)) errs.tel = "Saisissez un numéro de téléphone sénégalais valide (ex : 77 123 45 67).";
        if (wa.trim() && !isValidSenegalPhone(wa)) errs.wa = "Numéro WhatsApp invalide.";
        if (loc.trim().length < 2) errs.loc = "Indiquez votre quartier ou adresse.";
        if (email.trim() && !emailRe.test(email.trim())) errs.email = "Adresse e-mail invalide.";
      }
    }

    if (id === "docs" && allowsBoat && effectiveTransport === "bateau") {
      if (!piece) errs.piece = "Choisissez le type de pièce d’identité (obligatoire en bateau).";
      if (pieceNumber.trim().length < 4) errs.pieceNumber = "Saisissez le numéro de la pièce d’identité (obligatoire en bateau).";
    }

    if (id === "urg") {
      if (emergency.trim().length < 2) errs.emergency = "Le nom du contact d’urgence est obligatoire.";
      if (emergencyLink.trim().length < 2) errs.emergencyLink = "Précisez le lien avec le pèlerin.";
      if (!isValidSenegalPhone(emergencyPhone)) errs.emergencyPhone = "Saisissez un numéro de téléphone valide pour le contact d’urgence.";
    }

    if (id === "tut" && isMinor) {
      if (isChildUnder12 || PILGRIMAGES[activeCampaign!.pel].form === "children") {
        if (tpre.trim().length < 2) errs.tpre = "Prénom du représentant légal obligatoire.";
        if (tnom.trim().length < 2) errs.tnom = "Nom du représentant légal obligatoire.";
        if (!isValidSenegalPhone(ttel)) errs.ttel = "Téléphone du représentant légal invalide.";
        if (twa.trim() && !isValidSenegalPhone(twa)) errs.twa = "WhatsApp du représentant invalide.";
        if (tmail.trim() && !emailRe.test(tmail.trim())) errs.tmail = "E-mail du représentant invalide.";
        if (isChildUnder12) {
          if (tadr.trim().length < 2) errs.tadr = "Adresse du représentant légal obligatoire.";
          if (anom.trim().length < 2) errs.anom = "Nom de l’adulte accompagnateur obligatoire.";
          if (alien.trim().length < 2) errs.alien = "Lien de l’accompagnateur avec l’enfant obligatoire.";
          if (!isValidSenegalPhone(atel)) errs.atel = "Téléphone de l’accompagnateur invalide.";
          if (!cons2) errs.cons2 = "Confirmez la prise en charge de l’enfant par l’accompagnateur.";
        }
        if (!cons) errs.cons = "Le consentement du représentant légal est obligatoire.";
        if (sign.trim().length < 3 || (tnom.trim() && !sign.toLowerCase().includes(tnom.trim().toLowerCase()))) {
          errs.sign = "La signature électronique doit contenir le nom du représentant légal.";
        }
      } else {
        if (pnom.trim().length < 2) errs.pnom = "Nom du parent ou tuteur obligatoire.";
        if (!isValidSenegalPhone(ptel)) errs.ptel = "Téléphone du parent ou tuteur invalide.";
        if (!cons) errs.cons = "Le consentement du parent ou tuteur est obligatoire.";
      }
    }

    if (id === "photo") {
      if (!photo) errs.photo = "Ajoutez votre photo d’identité pour générer votre badge officiel.";
    }

    if (id === "pay") {
      if (payPayer.trim() && !isValidSenegalPhone(payPayer)) {
        errs.payPayer = "Numéro du payeur invalide (ex : 77 123 45 67).";
      }
      if (payRef.trim().length < 6) {
        errs.payRef = "Saisissez la référence Wave ou Orange Money (minimum 6 caractères).";
      }
    }

    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) {
      setNotice({ kind: "error", text: "Merci de corriger les champs signalés avant de continuer." });
      return false;
    }
    setNotice(null);
    return true;
  }

  function goNext() {
    if (!validateStep(currentStep.id)) return;
    const next = visibleSteps[currentIndex + 1];
    if (next) {
      setStepId(next.id);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  function goPrev() {
    setNotice(null);
    setFieldErrors({});
    const prev = visibleSteps[currentIndex - 1];
    if (prev) {
      setStepId(prev.id);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (currentStep.id !== "recap") {
      goNext();
      return;
    }
    if (!supabaseClient || !user || !activeCampaign) return;
    setNotice(null);

    // Re-validate critical steps before final insert
    for (const st of ["struct", "perso", "urg", ...(isMinor ? ["tut" as const] : []), "photo", "docs", "pay"] as RegStepId[]) {
      if (visibleSteps.some((s) => s.id === st) && !validateStep(st)) {
        setStepId(st);
        return;
      }
    }

    setBusy(true);
    try {
      const resolvedCeb = isOutsideZiguinchor
        ? { id: 0, nom: cebName.trim().replace(/\s+/g, " ") }
        : await ensureCebForParish(Number(parishId), cebName, cebs);
      const geoPayload = supportsCasamanceRegions
        ? {
            region,
            dio: region === "Ziguinchor" ? "Diocèse de Ziguinchor" : geoDio.trim(),
            parT: region === "Ziguinchor" ? "" : geoParish.trim(),
          }
        : undefined;
      const code = `${PILGRIMAGES[effectivePel].prefix}-${activeCampaign.edition_year}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
      const amount = Math.max(1, Math.round(totalAmount));
      const nowIso = new Date().toISOString();
      const contactPhone = normalizePhone(tel || ttel || emergencyPhone);
      const dpayPayload = {
        mode: payMode,
        ref: payRef.trim(),
        payer: normalizePhone(payPayer || contactPhone),
        amount,
        numberId: activePaymentSlot?.id || 0,
        number: activePaymentSlot?.num || "",
        date: nowIso,
        status: "pend" as const,
      };

      const tutPayload: Record<string, string | number | boolean> | undefined = isMinor
        ? isChildUnder12 || PILGRIMAGES[activeCampaign.pel].form === "children"
          ? {
              kind: "enfant",
              prenom: tpre.trim(),
              nom: tnom.trim().toUpperCase(),
              lien: tlien,
              tel: normalizePhone(ttel),
              wa: normalizePhone(twa),
              adr: tadr.trim(),
              email: tmail.trim().toLowerCase(),
              acc: anom.trim(),
              accLien: alien.trim(),
              accTel: normalizePhone(atel),
              consent: cons,
              consent2: cons2,
              sign: sign.trim(),
              date: nowIso,
            }
          : {
              kind: "mineur",
              nom: pnom.trim(),
              tel: normalizePhone(ptel),
              acc: acc.trim(),
              consent: cons,
              date: nowIso,
            }
        : undefined;

      const { error } = await supabaseClient.from("pilgrims").insert({
        code,
        user_id: user.id,
        campaign_id: activeCampaign.id,
        pel: effectivePel,
        ed: activeCampaign.edition_year,
        nom: nom.trim().toUpperCase(),
        prenom: prenom.trim(),
        sexe,
        dob,
        tel: contactPhone,
        wa: formKind === "long" && wa.trim() ? normalizePhone(wa) : "",
        loc: formKind === "long" ? loc.trim() : "",
        email: formKind === "long" ? (email || user.email || "").trim().toLowerCase() : (user.email || "").trim().toLowerCase(),
        parish_id: isOutsideZiguinchor ? null : Number(parishId),
        ceb_id: isOutsideZiguinchor ? null : resolvedCeb.id,
        ceb: resolvedCeb.nom,
        geo: geoPayload || null,
        groupe: formKind === "long" ? groupe.trim() : "",
        transport: effectiveTransport,
        heb: formKind === "long" ? heb : false,
        repas: formKind === "long" ? repas : false,
        mob: formKind === "long" ? mob : false,
        enf: formKind === "long" ? enf : false,
        allerg: formKind === "long" ? allerg.trim() : "",
        trait: formKind === "long" ? trait.trim() : "",
        cu: emergency.trim(),
        culien: emergencyLink.trim(),
        cutel: normalizePhone(emergencyPhone),
        cu2: emergency2.trim(),
        piece,
        piecen: pieceNumber.trim(),
        tut: tutPayload || null,
        photo: photo || null,
        paiement: payMode,
        dpay: dpayPayload,
        statut: "soumis",
        created_at: nowIso,
      });
      if (error) throw error;

      const createdRecord: PilgrimRecord = {
        code,
        uid: user.id,
        campaignId: activeCampaign.id,
        pel: effectivePel,
        ed: activeCampaign.edition_year,
        nom: nom.trim().toUpperCase(),
        prenom: prenom.trim(),
        sexe,
        dob,
        tel: contactPhone,
        wa: formKind === "long" && wa.trim() ? normalizePhone(wa) : undefined,
        loc: formKind === "long" && loc.trim() ? loc.trim() : undefined,
        email: (formKind === "long" ? email || user.email || "" : user.email || "").trim().toLowerCase(),
        par: isOutsideZiguinchor ? 0 : Number(parishId),
        cebId: isOutsideZiguinchor ? undefined : resolvedCeb.id,
        ceb: resolvedCeb.nom,
        geo: geoPayload,
        groupe: formKind === "long" && groupe.trim() ? groupe.trim() : undefined,
        transport: effectiveTransport,
        heb: formKind === "long" ? heb : false,
        repas: formKind === "long" ? repas : false,
        mob: formKind === "long" ? mob : false,
        enf: formKind === "long" ? enf : false,
        allerg: formKind === "long" && allerg.trim() ? allerg.trim() : undefined,
        trait: formKind === "long" && trait.trim() ? trait.trim() : undefined,
        cu: emergency.trim(),
        culien: emergencyLink.trim(),
        cutel: normalizePhone(emergencyPhone),
        cu2: emergency2.trim() || undefined,
        piece: piece || undefined,
        piecen: pieceNumber.trim() || undefined,
        tut: tutPayload,
        photo: photo || undefined,
        paiement: payMode,
        dpay: dpayPayload,
        statut: "soumis",
        at: nowIso,
      };

      setCreatedBadge(createdRecord);
      try {
        await downloadSingleBadgePdf(createdRecord, activeCampaign);
        setBadgeDownloaded(true);
      } catch {
        setBadgeDownloaded(false);
      }
      await syncMyRecords().catch(() => undefined);
    } catch (err) {
      setNotice({ kind: "error", text: getSupabaseErrorMessage(err, "Inscription impossible.") });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="react-page react-content">
      <div className="react-page-title">
        <span className="react-eyebrow">
          CAMPAGNE OUVERTE · {activeCampaign.title} · {isChildrenForm ? "FORMULAIRE ENFANTS (5–18 ANS)" : isShortForm ? "FORMULAIRE RAPIDE" : "FORMULAIRE COMPLET"}
        </span>
        <h1>Inscription au pèlerinage</h1>
        <p className="mu">
          Lieu : <b>{pilgrimageDestinationLabel(effectivePel)}</b> · Transport : <b>{allowsBoat ? "Bus ou Bateau" : "Bus uniquement"}</b>
          <br />
          Étape {currentIndex + 1} sur {visibleSteps.length} — Montant actuel : <b>{formatMoney(totalAmount)}</b>.
          Votre badge officiel sera généré dès la confirmation.
        </p>
      </div>

      {/* Stepper */}
      <nav className="react-stepper" aria-label="Étapes de l’inscription">
        {visibleSteps.map((s, idx) => {
          const isDone = idx < currentIndex;
          const isCurrent = idx === currentIndex;
          return (
            <button
              key={s.id}
              type="button"
              className={`react-step-dot${isDone ? " done" : ""}${isCurrent ? " current" : ""}`}
              disabled={idx > currentIndex}
              onClick={() => {
                if (idx < currentIndex) {
                  setNotice(null);
                  setFieldErrors({});
                  setStepId(s.id);
                }
              }}
              title={s.title}
              aria-current={isCurrent ? "step" : undefined}
            >
              <span>{isDone ? "✓" : idx + 1}</span>
              <small>{s.title}</small>
            </button>
          );
        })}
      </nav>

      <section className="react-card react-form-card">
        <div className="react-step-heading">
          <span className="react-eyebrow">ÉTAPE {currentIndex + 1} / {visibleSteps.length}</span>
          <h2>{currentStep.title}</h2>
          <p className="mu">{currentStep.subtitle}</p>
        </div>

        {notice && <div className={`react-notice ${notice.kind}`} role="alert">{notice.text}</div>}

        <form className="react-form" onSubmit={(e) => void submit(e)} noValidate>
          {currentStep.id === "struct" && (
            <>
              {supportsCasamanceRegions && (
                <div className="react-notice info" style={{ margin: 0 }}>
                  Ce pèlerinage se tient en <b>Casamance</b> ({pilgrimageDestinationLabel(effectivePel)}). Sélectionnez votre région d’origine.
                </div>
              )}
              {isChildrenForm && (
                <div className="react-notice info" style={{ margin: 0 }}>
                  Destination : <b>{pilgrimageDestinationLabel(effectivePel)}</b>. Choisissez la paroisse et la CEB de l’enfant dans le diocèse de Ziguinchor.
                </div>
              )}
              {supportsCasamanceRegions && (
                <label>
                  Région d’origine (Casamance) *
                  <select
                    value={region}
                    onChange={(e) => {
                      const nextRegion = e.target.value;
                      setRegion(nextRegion);
                      setParishId("");
                      setDeanery("");
                      setGeoDio("");
                      setGeoParish("");
                      setCebName("");
                      clearFieldError("parishId");
                      clearFieldError("geoDio");
                      clearFieldError("geoParish");
                      clearFieldError("cebName");
                    }}
                  >
                    {CASAMANCE_REGIONS.map((reg) => (
                      <option key={reg} value={reg}>Région de {reg}</option>
                    ))}
                  </select>
                </label>
              )}
              {isOutsideZiguinchor ? (
                <>
                  <div className="react-form-row">
                    <label>
                      Diocèse ou doyenné *
                      <input
                        required
                        value={geoDio}
                        aria-invalid={Boolean(fieldErrors.geoDio)}
                        onChange={(e) => { setGeoDio(e.target.value); clearFieldError("geoDio"); }}
                        placeholder={`Ex : Diocèse de ${region}`}
                      />
                    </label>
                    <label>
                      Paroisse *
                      <input
                        required
                        value={geoParish}
                        aria-invalid={Boolean(fieldErrors.geoParish)}
                        onChange={(e) => { setGeoParish(e.target.value); clearFieldError("geoParish"); }}
                        placeholder="Nom de votre paroisse"
                      />
                    </label>
                  </div>
                  {fieldErrors.geoDio && <p className="react-field-error" role="alert">{fieldErrors.geoDio}</p>}
                  {fieldErrors.geoParish && <p className="react-field-error" role="alert">{fieldErrors.geoParish}</p>}
                </>
              ) : (
                <>
                  <div className="react-form-row">
                    <label>
                      Diocèse
                      <input disabled value="Diocèse de Ziguinchor" />
                    </label>
                    <label>
                      Doyenné
                      <select
                        value={deanery}
                        onChange={(e) => {
                          setDeanery(e.target.value);
                          setParishId("");
                          setCebName("");
                        }}
                      >
                        <option value="">Tous les doyennés</option>
                        {DEANERIES.map((d) => (
                          <option key={d} value={d}>Doyenné de {d}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <label>
                    Paroisse * <span className="mu">({filteredParishes.length} paroisses)</span>
                    <select
                      required
                      value={parishId}
                      aria-invalid={Boolean(fieldErrors.parishId)}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        setParishId(nextId);
                        setCebName("");
                        const found = PARISHES.find((p) => p.id === Number(nextId));
                        if (found) setDeanery(found.deanery);
                        clearFieldError("parishId");
                        clearFieldError("cebName");
                      }}
                    >
                      <option value="">— Choisir votre paroisse —</option>
                      {DEANERIES.filter((d) => !deanery || d === deanery).map((d) => (
                        <optgroup key={d} label={`Doyenné de ${d}`}>
                          {PARISHES.filter((p) => p.deanery === d).map((p) => (
                            <option key={p.id} value={p.id}>{p.name} — {p.locality}</option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </label>
                  {fieldErrors.parishId && <p className="react-field-error" role="alert">{fieldErrors.parishId}</p>}
                </>
              )}
              <label>
                CEB (Communauté ecclésiale de base) *
                <input
                  type="text"
                  required
                  list={isOutsideZiguinchor ? undefined : "reg-ceb-suggestions"}
                  value={cebName}
                  aria-invalid={Boolean(fieldErrors.cebName)}
                  onChange={(e) => {
                    setCebName(e.target.value);
                    clearFieldError("cebName");
                  }}
                  placeholder={isOutsideZiguinchor ? "Saisissez le nom de votre CEB" : "Choisir ou saisir le nom de la CEB"}
                />
                {!isOutsideZiguinchor && (
                  <datalist id="reg-ceb-suggestions">
                    {cebs.map((c) => <option key={c.id} value={c.nom} />)}
                  </datalist>
                )}
              </label>
              {fieldErrors.cebName && <p className="react-field-error" role="alert">{fieldErrors.cebName}</p>}
              {formKind === "long" ? (
                <label>
                  Groupe, mouvement ou association (facultatif)
                  <input value={groupe} onChange={(e) => setGroupe(e.target.value)} placeholder="Ex : Chorale, CV-AV, JEC…" />
                </label>
              ) : (
                <div className="react-notice info" style={{ margin: 0 }}>
                  Transport : <b>Bus uniquement</b> (imposé pour ce pèlerinage).
                </div>
              )}
              <p className="react-field-hint">
                {isOutsideZiguinchor
                  ? `Inscription interdiocésaine enregistrée pour la région de ${region}.`
                  : "Choisissez directement votre paroisse : le doyenné est renseigné automatiquement."}
              </p>
            </>
          )}

          {currentStep.id === "perso" && (
            <>
              {isChildrenForm && (
                <div className="react-notice info" style={{ margin: 0 }}>
                  Le pèlerinage des enfants accueille les participants âgés de <b>5 à 18 ans</b>.
                </div>
              )}
              <div className="react-form-row">
                <label>
                  {isChildrenForm ? "Prénom de l’enfant *" : "Prénom *"}
                  <input required value={prenom} aria-invalid={Boolean(fieldErrors.prenom)} onChange={(e) => { setPrenom(e.target.value); clearFieldError("prenom"); }} placeholder={isChildrenForm ? "Ex : Awa" : "Ex : Marie"} />
                </label>
                <label>
                  {isChildrenForm ? "Nom de l’enfant *" : "Nom *"}
                  <input required value={nom} aria-invalid={Boolean(fieldErrors.nom)} onChange={(e) => { setNom(e.target.value); clearFieldError("nom"); }} placeholder="Ex : Diatta" />
                </label>
              </div>
              {fieldErrors.prenom && <p className="react-field-error" role="alert">{fieldErrors.prenom}</p>}
              {fieldErrors.nom && <p className="react-field-error" role="alert">{fieldErrors.nom}</p>}
              <div className="react-form-row">
                <label>
                  {isChildrenForm ? "Sexe (facultatif)" : isShortForm ? "Sexe (facultatif)" : "Sexe *"}
                  <select value={sexe} onChange={(e) => setSexe(e.target.value as "M" | "F")}>
                    <option value="M">{isChildrenForm ? "Garçon" : "Masculin"}</option>
                    <option value="F">{isChildrenForm ? "Fille" : "Féminin"}</option>
                  </select>
                </label>
                <label>
                  Date de naissance *
                  <input type="date" required value={dob} aria-invalid={Boolean(fieldErrors.dob)} onChange={(e) => { setDob(e.target.value); clearFieldError("dob"); }} />
                </label>
              </div>
              {fieldErrors.dob && <p className="react-field-error" role="alert">{fieldErrors.dob}</p>}
              <div className="react-notice info" style={{ margin: 0 }}>
                {computedAge !== null && computedAge >= 0 ? (
                  isChildrenForm ? (
                    <>
                      Âge calculé : <b>{computedAge} ans</b>
                      {computedAge < 18 && " — L’étape « Autorisation parentale » sera ajoutée automatiquement."}
                    </>
                  ) : (
                    <>
                      Tranche d’âge : <b>{ageBracketLabel(computedAge)}</b> ({computedAge} ans)
                      {computedAge < 18 && formKind === "long" && " — L’étape « Autorisation du représentant légal » sera ajoutée automatiquement."}
                    </>
                  )
                ) : (
                  isChildrenForm
                    ? "L’âge est calculé automatiquement à partir de la date de naissance (5 à 18 ans)."
                    : "La tranche d’âge est calculée automatiquement à partir de votre date de naissance."
                )}
              </div>
              {formKind === "long" ? (
                <>
                  <div className="react-form-row">
                    <label>
                      Téléphone *
                      <input required value={tel} aria-invalid={Boolean(fieldErrors.tel)} onChange={(e) => { setTel(e.target.value); clearFieldError("tel"); }} placeholder="77 123 45 67" />
                    </label>
                    <label>
                      WhatsApp (facultatif)
                      <input value={wa} aria-invalid={Boolean(fieldErrors.wa)} onChange={(e) => { setWa(e.target.value); clearFieldError("wa"); }} placeholder="77 123 45 67" />
                    </label>
                  </div>
                  {fieldErrors.tel && <p className="react-field-error" role="alert">{fieldErrors.tel}</p>}
                  {fieldErrors.wa && <p className="react-field-error" role="alert">{fieldErrors.wa}</p>}
                  <div className="react-form-row">
                    <label>
                      Quartier ou adresse *
                      <input required value={loc} aria-invalid={Boolean(fieldErrors.loc)} onChange={(e) => { setLoc(e.target.value); clearFieldError("loc"); }} placeholder="Ex : Néma, Ziguinchor" />
                    </label>
                    <label>
                      E-mail (facultatif)
                      <input type="email" value={email} aria-invalid={Boolean(fieldErrors.email)} onChange={(e) => { setEmail(e.target.value); clearFieldError("email"); }} placeholder="nom@exemple.com" />
                    </label>
                  </div>
                  {fieldErrors.loc && <p className="react-field-error" role="alert">{fieldErrors.loc}</p>}
                  {fieldErrors.email && <p className="react-field-error" role="alert">{fieldErrors.email}</p>}
                </>
              ) : (
                <>
                  <label>
                    {isChildrenForm ? "Téléphone (obligatoire si 18 ans)" : "Téléphone *"}
                    <input
                      required={!isChildrenForm || (computedAge !== null && computedAge >= 18)}
                      value={tel}
                      aria-invalid={Boolean(fieldErrors.tel)}
                      onChange={(e) => { setTel(e.target.value); clearFieldError("tel"); }}
                      placeholder="77 123 45 67"
                    />
                  </label>
                  {fieldErrors.tel && <p className="react-field-error" role="alert">{fieldErrors.tel}</p>}
                </>
              )}
            </>
          )}

          {currentStep.id === "transport" && (
            <>
              {allowsBoat ? (
                <label>
                  Moyen de transport pour se rendre à Dakar *
                  <select value={transport} onChange={(e) => setTransport(e.target.value as "bus" | "bateau")}>
                    <option value="bus">Bus</option>
                    <option value="bateau">Bateau</option>
                  </select>
                </label>
              ) : (
                <div className="react-notice info" style={{ margin: 0 }}>
                  Moyen de transport : <b>Bus uniquement</b> (imposé pour ce pèlerinage).
                </div>
              )}
              <div className="react-check-list">
                <label className="react-check">
                  <input type="checkbox" checked={heb} onChange={(e) => setHeb(e.target.checked)} />
                  <span>
                    J’ai besoin d’hébergement
                    {activeCampaign.tar_hebergement > 0 && ` (+ ${formatMoney(activeCampaign.tar_hebergement)})`}
                  </span>
                </label>
                <label className="react-check">
                  <input type="checkbox" checked={repas} onChange={(e) => setRepas(e.target.checked)} />
                  <span>
                    J’ai besoin de repas
                    {activeCampaign.tar_repas > 0 && ` (+ ${formatMoney(activeCampaign.tar_repas)})`}
                  </span>
                </label>
              </div>
            </>
          )}

          {currentStep.id === "besoins" && (
            <>
              <div className="react-check-list">
                <label className="react-check">
                  <input type="checkbox" checked={mob} onChange={(e) => setMob(e.target.checked)} />
                  <span>Assistance à la mobilité</span>
                </label>
                <label className="react-check">
                  <input type="checkbox" checked={enf} onChange={(e) => setEnf(e.target.checked)} />
                  <span>Enfant accompagné</span>
                </label>
              </div>
              <label>
                Allergies (facultatif, accès restreint)
                <input value={allerg} onChange={(e) => setAllerg(e.target.value)} placeholder="Ex : arachide, médicament…" />
              </label>
              <label>
                Traitement ou autre indication (facultatif)
                <textarea rows={2} value={trait} onChange={(e) => setTrait(e.target.value)} placeholder="Précisions utiles pour l’équipe médicale" />
              </label>
            </>
          )}

          {currentStep.id === "urg" && (
            <>
              <div className="react-form-row">
                <label>
                  Nom et prénom *
                  <input required value={emergency} aria-invalid={Boolean(fieldErrors.emergency)} onChange={(e) => { setEmergency(e.target.value); clearFieldError("emergency"); }} placeholder="Nom complet" />
                </label>
                <label>
                  Lien avec le pèlerin *
                  <input required value={emergencyLink} aria-invalid={Boolean(fieldErrors.emergencyLink)} onChange={(e) => { setEmergencyLink(e.target.value); clearFieldError("emergencyLink"); }} placeholder="Ex : Père, mère, conjoint…" />
                </label>
              </div>
              {fieldErrors.emergency && <p className="react-field-error" role="alert">{fieldErrors.emergency}</p>}
              {fieldErrors.emergencyLink && <p className="react-field-error" role="alert">{fieldErrors.emergencyLink}</p>}
              <div className="react-form-row">
                <label>
                  Téléphone *
                  <input required value={emergencyPhone} aria-invalid={Boolean(fieldErrors.emergencyPhone)} onChange={(e) => { setEmergencyPhone(e.target.value); clearFieldError("emergencyPhone"); }} placeholder="77 123 45 67" />
                </label>
                <label>
                  Second contact (facultatif)
                  <input value={emergency2} onChange={(e) => setEmergency2(e.target.value)} placeholder="Nom et téléphone" />
                </label>
              </div>
              {fieldErrors.emergencyPhone && <p className="react-field-error" role="alert">{fieldErrors.emergencyPhone}</p>}
            </>
          )}

          {currentStep.id === "tut" && (
            isChildUnder12 || PILGRIMAGES[activeCampaign.pel].form === "children" ? (
              <>
                <div className="react-notice info" style={{ margin: 0 }}>
                  {isChildUnder12
                    ? "Enfant de moins de 12 ans : une autorisation complète du représentant légal et la désignation d’un adulte accompagnateur sont obligatoires."
                    : "Participant de moins de 18 ans : l’autorisation d’un parent ou tuteur légal est obligatoire."}
                </div>
                <h3>Représentant légal (père, mère ou tuteur)</h3>
                <div className="react-form-row">
                  <label>Prénom *<input value={tpre} aria-invalid={Boolean(fieldErrors.tpre)} onChange={(e) => { setTpre(e.target.value); clearFieldError("tpre"); }} /></label>
                  <label>Nom *<input value={tnom} aria-invalid={Boolean(fieldErrors.tnom)} onChange={(e) => { setTnom(e.target.value); clearFieldError("tnom"); }} /></label>
                </div>
                {fieldErrors.tpre && <p className="react-field-error" role="alert">{fieldErrors.tpre}</p>}
                {fieldErrors.tnom && <p className="react-field-error" role="alert">{fieldErrors.tnom}</p>}
                <div className="react-form-row">
                  <label>Lien avec l’enfant *
                    <select value={tlien} onChange={(e) => setTlien(e.target.value)}>
                      {TUTOR_LINKS.map(([val, label]) => <option key={val} value={val}>{label}</option>)}
                    </select>
                  </label>
                  <label>Téléphone *<input value={ttel} aria-invalid={Boolean(fieldErrors.ttel)} onChange={(e) => { setTtel(e.target.value); clearFieldError("ttel"); }} placeholder="77 123 45 67" /></label>
                </div>
                {fieldErrors.ttel && <p className="react-field-error" role="alert">{fieldErrors.ttel}</p>}
                <div className="react-form-row">
                  <label>WhatsApp (facultatif)<input value={twa} onChange={(e) => { setTwa(e.target.value); clearFieldError("twa"); }} placeholder="77 123 45 67" /></label>
                  <label>E-mail (facultatif)<input type="email" value={tmail} onChange={(e) => { setTmail(e.target.value); clearFieldError("tmail"); }} /></label>
                </div>
                {fieldErrors.twa && <p className="react-field-error" role="alert">{fieldErrors.twa}</p>}
                {fieldErrors.tmail && <p className="react-field-error" role="alert">{fieldErrors.tmail}</p>}
                {isChildUnder12 && (
                  <>
                    <label>Adresse du représentant légal *<input value={tadr} aria-invalid={Boolean(fieldErrors.tadr)} onChange={(e) => { setTadr(e.target.value); clearFieldError("tadr"); }} /></label>
                    {fieldErrors.tadr && <p className="react-field-error" role="alert">{fieldErrors.tadr}</p>}
                    <h3>Adulte accompagnateur pendant le pèlerinage</h3>
                    <div className="react-form-row">
                      <label>Nom complet *<input value={anom} aria-invalid={Boolean(fieldErrors.anom)} onChange={(e) => { setAnom(e.target.value); clearFieldError("anom"); }} /></label>
                      <label>Lien avec l’enfant *<input value={alien} aria-invalid={Boolean(fieldErrors.alien)} onChange={(e) => { setAlien(e.target.value); clearFieldError("alien"); }} placeholder="Ex : oncle, catéchiste…" /></label>
                    </div>
                    {fieldErrors.anom && <p className="react-field-error" role="alert">{fieldErrors.anom}</p>}
                    {fieldErrors.alien && <p className="react-field-error" role="alert">{fieldErrors.alien}</p>}
                    <label>Téléphone de l’accompagnateur *<input value={atel} aria-invalid={Boolean(fieldErrors.atel)} onChange={(e) => { setAtel(e.target.value); clearFieldError("atel"); }} placeholder="77 123 45 67" /></label>
                    {fieldErrors.atel && <p className="react-field-error" role="alert">{fieldErrors.atel}</p>}
                  </>
                )}
                <h3>Accord et responsabilité</h3>
                <div className="react-check-list">
                  <label className="react-check">
                    <input type="checkbox" checked={cons} onChange={(e) => { setCons(e.target.checked); clearFieldError("cons"); }} />
                    <span>Je confirme être le représentant légal de l’enfant et j’autorise sa participation au pèlerinage.</span>
                  </label>
                  {isChildUnder12 && (
                    <label className="react-check">
                      <input type="checkbox" checked={cons2} onChange={(e) => { setCons2(e.target.checked); clearFieldError("cons2"); }} />
                      <span>J’atteste que les informations fournies sont exactes et je confie l’enfant à l’accompagnateur désigné.</span>
                    </label>
                  )}
                </div>
                {fieldErrors.cons && <p className="react-field-error" role="alert">{fieldErrors.cons}</p>}
                {fieldErrors.cons2 && <p className="react-field-error" role="alert">{fieldErrors.cons2}</p>}
                <label>Signature électronique : saisissez votre nom complet *
                  <input value={sign} aria-invalid={Boolean(fieldErrors.sign)} onChange={(e) => { setSign(e.target.value); clearFieldError("sign"); }} placeholder={tnom ? `Ex : ${tpre} ${tnom}` : "Nom complet du représentant"} />
                </label>
                {fieldErrors.sign && <p className="react-field-error" role="alert">{fieldErrors.sign}</p>}
              </>
            ) : (
              <>
                <div className="react-notice info" style={{ margin: 0 }}>
                  Participant de moins de 18 ans : l’autorisation d’un parent ou tuteur légal est obligatoire.
                </div>
                <label>Nom du parent ou tuteur *<input value={pnom} aria-invalid={Boolean(fieldErrors.pnom)} onChange={(e) => { setPnom(e.target.value); clearFieldError("pnom"); }} /></label>
                {fieldErrors.pnom && <p className="react-field-error" role="alert">{fieldErrors.pnom}</p>}
                <div className="react-form-row">
                  <label>Téléphone du parent *<input value={ptel} aria-invalid={Boolean(fieldErrors.ptel)} onChange={(e) => { setPtel(e.target.value); clearFieldError("ptel"); }} placeholder="77 123 45 67" /></label>
                  <label>Accompagnateur, si différent<input value={acc} onChange={(e) => setAcc(e.target.value)} /></label>
                </div>
                {fieldErrors.ptel && <p className="react-field-error" role="alert">{fieldErrors.ptel}</p>}
                <div className="react-check-list">
                  <label className="react-check">
                    <input type="checkbox" checked={cons} onChange={(e) => { setCons(e.target.checked); clearFieldError("cons"); }} />
                    <span>Le parent ou tuteur autorise explicitement la participation au pèlerinage.</span>
                  </label>
                </div>
                {fieldErrors.cons && <p className="react-field-error" role="alert">{fieldErrors.cons}</p>}
              </>
            )
          )}

          {currentStep.id === "photo" && (
            <>
              <div className="react-notice info" style={{ margin: 0 }}>
                Votre photo figure sur votre badge officiel : elle permet aux responsables de vérifier votre identité et protège contre l’usurpation. Visage de face, bien visible.
              </div>
              <div className="react-photo-step">
                {photo ? (
                  <img src={photo} alt="Aperçu du badge" className="react-photo-preview" style={{ marginTop: 0 }} />
                ) : (
                  <div className="react-photo-placeholder" aria-hidden="true">👤</div>
                )}
                <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", alignItems: "center" }}>
                  <label className="btn react-file-button" style={{ margin: 0 }}>
                    📷 Prendre une photo
                    <input
                      type="file"
                      accept="image/*"
                      capture="user"
                      onChange={(e) => {
                        void handleRegPhoto(e.target.files?.[0]);
                        e.target.value = "";
                      }}
                    />
                  </label>
                  <label className="btn sec react-file-button" style={{ margin: 0 }}>
                    🖼️ Choisir dans la galerie
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        void handleRegPhoto(e.target.files?.[0]);
                        e.target.value = "";
                      }}
                    />
                  </label>
                  {photo && (
                    <button type="button" className="react-text-button" onClick={() => setPhoto("")}>
                      Retirer la photo
                    </button>
                  )}
                </div>
              </div>
              {fieldErrors.photo && <p className="react-field-error" role="alert">{fieldErrors.photo}</p>}
            </>
          )}

          {currentStep.id === "docs" && (
            <>
              {allowsBoat && effectiveTransport === "bateau" && (
                <div className="react-notice info" style={{ margin: 0 }}>
                  Pour le trajet en <b>bateau</b> vers Popenguine, le type et le numéro de la pièce d’identité sont <b>obligatoires</b>.
                </div>
              )}
              <div className="react-form-row">
                <label>
                  {allowsBoat && effectiveTransport === "bateau" ? "Type de pièce d’identité *" : "Type de pièce d’identité"}
                  <select value={piece} aria-invalid={Boolean(fieldErrors.piece)} onChange={(e) => { setPiece(e.target.value); clearFieldError("piece"); }}>
                    <option value="">— Non renseigné —</option>
                    <option value="CNI">Carte nationale d’identité (CNI)</option>
                    <option value="Passeport">Passeport</option>
                    <option value="Extrait">Extrait de naissance</option>
                    <option value="Autre">Autre</option>
                  </select>
                </label>
                <label>
                  {allowsBoat && effectiveTransport === "bateau" ? "Numéro de la pièce *" : "Numéro de la pièce"}
                  <input value={pieceNumber} aria-invalid={Boolean(fieldErrors.pieceNumber)} onChange={(e) => { setPieceNumber(e.target.value); clearFieldError("pieceNumber"); }} placeholder={allowsBoat && effectiveTransport === "bateau" ? "Numéro obligatoire" : "Numéro facultatif"} />
                </label>
              </div>
              {fieldErrors.piece && <p className="react-field-error" role="alert">{fieldErrors.piece}</p>}
              {fieldErrors.pieceNumber && <p className="react-field-error" role="alert">{fieldErrors.pieceNumber}</p>}
              <p className="react-field-hint">Ces informations sont réservées aux personnes habilitées.</p>
            </>
          )}

          {currentStep.id === "pay" && (
            <>
              <div className="react-notice info" style={{ margin: 0 }}>
                Le paiement en ligne est <b>obligatoire</b> avant la clôture des inscriptions. Montant à régler :{" "}
                <b>{totalAmount > 0 ? formatMoney(totalAmount) : "à définir"}</b>. Votre inscription sera validée après confirmation de votre paiement par votre responsable.
              </div>
              <label>
                Choisissez Wave ou Orange Money *
                <select value={payMode} onChange={(e) => setPayMode(e.target.value as "wave" | "orange_money")}>
                  <option value="wave">Wave</option>
                  <option value="orange_money">Orange Money</option>
                </select>
              </label>
              {activePaymentSlot && (
                <div className="react-payment-number">
                  <b>Numéro {payMode === "wave" ? "Wave" : "Orange Money"} : {formatPhone(activePaymentSlot.num)}</b>
                  <p>{activePaymentSlot.label || "Trésorerie"} — Envoyez {formatMoney(totalAmount)}, puis saisissez la référence ci-dessous.</p>
                </div>
              )}
              <div className="react-form-row">
                <label>
                  Numéro avec lequel vous avez payé *
                  <input value={payPayer} aria-invalid={Boolean(fieldErrors.payPayer)} onChange={(e) => { setPayPayer(e.target.value); clearFieldError("payPayer"); }} placeholder="77 123 45 67" />
                </label>
                <label>
                  Référence (ID) de la transaction *
                  <input required minLength={6} maxLength={40} value={payRef} aria-invalid={Boolean(fieldErrors.payRef)} onChange={(e) => { setPayRef(e.target.value); clearFieldError("payRef"); }} placeholder="Ex : T250526.1234.A12345" />
                </label>
              </div>
              {fieldErrors.payPayer && <p className="react-field-error" role="alert">{fieldErrors.payPayer}</p>}
              {fieldErrors.payRef && <p className="react-field-error" role="alert">{fieldErrors.payRef}</p>}
              <p className="react-field-hint">Envoyez le montant au numéro affiché, puis saisissez la référence reçue par SMS ou dans l’application.</p>
            </>
          )}

          {currentStep.id === "recap" && (
            <>
              <div className="react-notice ok" style={{ margin: 0 }}>
                Vérifiez attentivement vos informations. Dès la confirmation, votre badge officiel sera généré et téléchargé automatiquement.
              </div>
              <table className="rc react-recap-table">
                <tbody>
                  <tr><td>Pèlerinage</td><td><b>{activeCampaign.title}</b> ({activeCampaign.edition_year})</td></tr>
                  <tr><td>Lieu</td><td>{pilgrimageDestinationLabel(effectivePel)}</td></tr>
                  {supportsCasamanceRegions && <tr><td>Région d’origine</td><td>Région de {region}</td></tr>}
                  <tr>
                    <td>Diocèse / Doyenné</td>
                    <td>{isOutsideZiguinchor ? (geoDio || "—") : `Diocèse de Ziguinchor · Doyenné de ${selectedParish?.deanery || deanery || "—"}`}</td>
                  </tr>
                  <tr>
                    <td>Paroisse / CEB</td>
                    <td>{isOutsideZiguinchor ? (geoParish || "—") : (selectedParish ? `${selectedParish.name} — ${selectedParish.locality}` : "—")} · <b>{cebName}</b></td>
                  </tr>
                  {formKind === "long" && groupe && <tr><td>Groupe / mouvement</td><td>{groupe}</td></tr>}
                  <tr><td>Prénom et nom</td><td><b>{prenom} {nom.toUpperCase()}</b></td></tr>
                  <tr><td>{isChildrenForm ? "Sexe & âge" : "Sexe & naissance"}</td><td>{sexe === "M" ? (isChildrenForm ? "Garçon" : "Masculin") : (isChildrenForm ? "Fille" : "Féminin")} · {dob}{computedAge !== null ? (isChildrenForm ? ` (${computedAge} ans)` : ` (${ageBracketLabel(computedAge)}, ${computedAge} ans)`) : ""}</td></tr>
                  {(tel || (formKind === "long" && wa)) && <tr><td>Téléphone{formKind === "long" ? " / WhatsApp" : ""}</td><td>{tel ? formatPhone(tel) : "—"}{formKind === "long" && wa ? ` · WA : ${formatPhone(wa)}` : ""}</td></tr>}
                  {formKind === "long" && <tr><td>Quartier / adresse</td><td>{loc || "—"}</td></tr>}
                  {formKind === "long" && email && <tr><td>E-mail</td><td>{email}</td></tr>}
                  <tr><td>Transport{formKind === "long" ? " & options" : ""}</td><td>{effectiveTransport === "bateau" ? "Bateau" : "Bus"}{formKind === "long" ? "" : " (imposé)"}{formKind === "long" && heb ? " · Hébergement" : ""}{formKind === "long" && repas ? " · Repas" : ""}</td></tr>
                  {formKind === "long" && (mob || enf || allerg || trait) && (
                    <tr>
                      <td>Besoins particuliers</td>
                      <td>{[mob ? "Assistance mobilité" : "", enf ? "Enfant accompagné" : "", allerg ? `Allergies : ${allerg}` : "", trait ? `Traitement : ${trait}` : ""].filter(Boolean).join(" · ")}</td>
                    </tr>
                  )}
                  <tr><td>Contact d’urgence</td><td>{emergency} ({emergencyLink}) · {formatPhone(emergencyPhone)}{emergency2 ? ` · ${emergency2}` : ""}</td></tr>
                  {isMinor && (
                    <tr>
                      <td>Représentant légal</td>
                      <td>{isChildUnder12 ? `${tpre} ${tnom} · ${formatPhone(ttel)} · Accompagnateur : ${anom} (${formatPhone(atel)})` : `${pnom} · ${formatPhone(ptel)}`}</td>
                    </tr>
                  )}
                  <tr><td>Photo du badge</td><td>{photo ? "Ajoutée ✓" : "Non ajoutée"}</td></tr>
                  {(piece || pieceNumber) && <tr><td>Pièce d’identité</td><td>{[piece, pieceNumber].filter(Boolean).join(" — ")}</td></tr>}
                  <tr><td>Paiement</td><td>{payMode === "wave" ? "Wave" : "Orange Money"} · Réf. <b>{payRef}</b> · {formatMoney(totalAmount)}</td></tr>
                </tbody>
              </table>
            </>
          )}

          <div className="react-step-actions">
            {currentIndex > 0 && (
              <button className="btn sec" type="button" disabled={busy} onClick={goPrev}>
                Retour
              </button>
            )}
            <button className="btn" type="submit" disabled={busy}>
              {currentStep.id === "recap"
                ? (busy ? "Enregistrement & génération du badge…" : "Confirmer l’inscription")
                : "Continuer"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

export function PelerinBadgePage() {
  const { user, records, meta, campaigns, syncMyRecords, reloadCampaigns } = useApp();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "error" | "info"; text: string } | null>(null);

  useEffect(() => {
    if (user) {
      void syncMyRecords().catch(() => undefined);
      void reloadCampaigns().catch(() => undefined);
    }
  }, [user, syncMyRecords, reloadCampaigns]);

  const confirmedPaymentCodes = useMemo(() => {
    const set = new Set<string>();
    meta.pay.forEach((p) => {
      if (p.montant > 0 && !p.ann && !p.rev && p.verif !== false) {
        set.add(p.code);
      }
    });
    return set;
  }, [meta.pay]);

  const isPaymentConfirmed = (r: PilgrimRecord) =>
    r.dpay?.status === "ok"
    || r.dpay?.status === "auto"
    || confirmedPaymentCodes.has(r.code);

  const isRegistrationValidated = (r: PilgrimRecord) =>
    r.statut === "valide" || r.statut === "validee";

  const myActiveBadges = useMemo(
    () =>
      records
        .filter(
          (r) =>
            r.uid === user?.id
            && r.statut !== "annule"
            && r.statut !== "annulee"
            && r.statut !== "refuse",
        )
        .sort((a, b) => b.at.localeCompare(a.at)),
    [records, user?.id],
  );

  async function handleDownloadBadge(record: PilgrimRecord) {
    setBusy(true);
    setNotice(null);
    try {
      const campaign = campaigns.find((c) => c.id === record.campaignId)
        || campaigns.find((c) => c.pel === record.pel && c.edition_year === record.ed);
      await downloadSingleBadgePdf(record, campaign);
      setNotice({ kind: "ok", text: `Badge PDF téléchargé pour ${record.code}.` });
    } catch (err) {
      setNotice({ kind: "error", text: err instanceof Error ? err.message : "Impossible de générer le badge PDF." });
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdatePhoto(code: string, file: File | undefined) {
    if (!file || !supabaseClient) return;
    setBusy(true);
    setNotice(null);
    try {
      const dataUrl = await compressBadgePhoto(file);
      const { error } = await supabaseClient.rpc("update_my_pilgrim_photo", {
        p_code: code,
        p_photo: dataUrl,
      });
      if (error) throw error;
      await syncMyRecords();
      setNotice({ kind: "ok", text: "Votre photo de badge a été mise à jour." });
    } catch (err) {
      setNotice({ kind: "error", text: err instanceof Error ? err.message : "Impossible d’enregistrer la photo." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="react-page react-content">
      <div className="react-page-title">
        <span className="react-eyebrow">MON BADGE</span>
        <h1>Mon badge de pèlerin</h1>
        <p className="mu">Votre badge officiel est généré uniquement après confirmation de votre paiement et validation de votre inscription par l’administration.</p>
      </div>

      {notice && <div className={`react-notice ${notice.kind}`} role="status">{notice.text}</div>}

      {!myActiveBadges.length ? (
        <section className="react-card react-narrow-card" style={{ textAlign: "center" }}>
          <p className="mu">Vous n’avez pas encore de dossier actif. Une fois votre inscription soumise, votre badge sera généré dès que le paiement sera confirmé et l’inscription validée par l’administration.</p>
          <div style={{ display: "flex", gap: "0.75rem", justifyContent: "center", flexWrap: "wrap", marginTop: "1rem" }}>
            <Link className="btn" to="/pelerin/inscription">S’inscrire au pèlerinage</Link>
            <Link className="btn sec" to="/pelerin/dashboard">Mon suivi</Link>
          </div>
        </section>
      ) : (
        <div className="react-list" style={{ gap: "16px" }}>
          {myActiveBadges.map((record) => {
            const parishName = PARISHES.find((p) => p.id === record.par)?.name || `Paroisse #${record.par}`;
            const campaign = campaigns.find((c) => c.id === record.campaignId)
              || campaigns.find((c) => c.pel === record.pel && c.edition_year === record.ed);
            const effectivePel = resolvePilgrimageKey(record.pel, campaign?.title);
            const displayCode = formatBadgeReference(record.code, effectivePel);
            const paidOk = isPaymentConfirmed(record);
            const validatedOk = isRegistrationValidated(record);
            const badgeReady = paidOk && validatedOk;

            if (!badgeReady) {
              return (
                <section className="react-card" key={record.code}>
                  <div style={{ display: "grid", gap: "0.75rem" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
                      <div>
                        <span className="react-badge">Badge en attente de validation</span>
                        <h2 style={{ margin: "0.5rem 0 0.2rem" }}>{record.prenom} {record.nom}</h2>
                        <p className="mu">
                          <b>Réf. :</b> {displayCode} · <b>Pèlerinage :</b> {PILGRIMAGES[effectivePel]?.shortName} {record.ed} · <b>Paroisse :</b> {parishName}
                        </p>
                      </div>
                      <Link className="btn sec sm" to="/pelerin/dashboard">Voir mon suivi</Link>
                    </div>
                    <div className="react-notice info" style={{ margin: 0 }}>
                      Votre badge n’est pas encore disponible : il sera généré automatiquement dès que ces deux étapes seront confirmées par l’administration.
                    </div>
                    <ul style={{ margin: 0, paddingLeft: "1.2rem", display: "grid", gap: "0.35rem" }}>
                      <li>
                        <b>{paidOk ? "✓" : "○"} Paiement confirmé :</b>{" "}
                        {paidOk
                          ? "confirmé"
                          : record.dpay?.status === "rej"
                            ? "rejeté — vérifiez votre suivi pour corriger"
                            : "en attente de vérification par le responsable / administrateur"}
                      </li>
                      <li>
                        <b>{validatedOk ? "✓" : "○"} Inscription validée :</b>{" "}
                        {validatedOk ? "validée" : `statut actuel : ${canonicalPilgrimStatus(record.statut)}`}
                      </li>
                    </ul>
                    <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
                      <label className="btn sec react-file-button" style={{ margin: 0 }}>
                        {record.photo ? "Changer ma photo" : "Ajouter ma photo pour le badge"}
                        <input
                          type="file"
                          accept="image/*"
                          disabled={busy}
                          onChange={(e) => {
                            void handleUpdatePhoto(record.code, e.target.files?.[0]);
                            e.currentTarget.value = "";
                          }}
                        />
                      </label>
                    </div>
                  </div>
                </section>
              );
            }

            return (
              <section className="react-card" key={record.code}>
                <div className="react-badge-pelerin-grid" style={{ alignItems: "center" }}>
                  <div className="react-badge-pelerin-preview">
                    <PilgrimBadge record={record} campaign={campaign} />
                  </div>
                  <div style={{ display: "grid", gap: "0.75rem", flex: "1 1 220px", minWidth: 0 }}>
                    <div>
                      <span className="react-badge">{canonicalPilgrimStatus(record.statut)}</span>
                      <h2 style={{ margin: "0.5rem 0 0.25rem" }}>{record.prenom} {record.nom}</h2>
                      <p className="mu"><b>Code :</b> {displayCode} · <b>Pèlerinage :</b> {PILGRIMAGES[effectivePel]?.shortName} {record.ed}</p>
                      <p className="mu"><b>Paroisse :</b> {parishName} · <b>CEB :</b> {record.ceb || "—"} · <b>Transport :</b> {record.transport === "bateau" ? "Bateau" : "Bus"}</p>
                    </div>
                    <p className="mu">
                      L’administrateur dispose aussi de votre badge dans les planches d’impression A4 afin de le tirer et le découper en badge physique.
                    </p>
                    <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
                      <button
                        className="btn"
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDownloadBadge(record)}
                      >
                        Télécharger mon badge (PDF)
                      </button>
                      <label className="btn sec react-file-button" style={{ margin: 0 }}>
                        {record.photo ? "Changer ma photo" : "Ajouter une photo"}
                        <input
                          type="file"
                          accept="image/*"
                          disabled={busy}
                          onChange={(e) => {
                            void handleUpdatePhoto(record.code, e.target.files?.[0]);
                            e.target.value = "";
                          }}
                        />
                      </label>
                      <Link className="btn sec" to="/pelerin/dashboard">Mon suivi</Link>
                    </div>
                  </div>
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
