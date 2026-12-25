import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useApp } from "../AppContext";
import {
  PARISHES,
  PILGRIMAGES,
  formatMoney,
  formatPhone,
  isValidSenegalPhone,
  normalizePhone,
  type CebRecord,
  type PilgrimRecord,
} from "../domain";
import { ensureCebForParish, supabaseClient } from "../supabaseClient";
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
      setNotice({ kind: "ok", text: "Votre paiement Wave / Orange Money a été déclaré. Votre responsable de CEB le vérifiera après réception." });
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
        <p className="mu">Consultez l’état de votre inscription au pèlerinage de Popenguine, gérez votre photo de badge et suivez vos paiements Wave / Orange Money.</p>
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
                    <div style={{ display: "grid", gap: "0.75rem", flex: "1 1 280px", alignContent: "start" }}>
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
  const { user, updateMyProfile } = useApp();
  const [prenom, setPrenom] = useState(user?.prenom || "");
  const [nom, setNom] = useState(user?.nomFamille || "");
  const [phone, setPhone] = useState(user?.phone || "");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  async function submit(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    const nextErrors: Record<string, string> = {};
    if (!prenom.trim()) nextErrors.prenom = "Le prénom est obligatoire.";
    if (!nom.trim()) nextErrors.nom = "Le nom est obligatoire.";
    if (!isValidSenegalPhone(phone)) nextErrors.phone = "Saisissez un numéro de téléphone sénégalais valide (ex : 77 123 45 67).";
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    setBusy(true);
    try {
      await updateMyProfile({ prenom, nom, phone: normalizePhone(phone) });
      setNotice({ kind: "ok", text: "Vos informations personnelles ont été mises à jour." });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Mise à jour impossible.";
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
      <div className="react-page-title">
        <span className="react-eyebrow">ESPACE PÈLERIN</span>
        <h1>Mon profil personnel</h1>
        <p className="mu">Seules vos informations personnelles peuvent être modifiées. Votre rôle et vos accès sont protégés.</p>
      </div>
      <section className="react-card react-narrow-card">
        {notice && <div className={`react-notice ${notice.kind}`}>{notice.text}</div>}
        <form className="react-form" onSubmit={(e) => void submit(e)} noValidate>
          <label>E-mail<input disabled value={user?.email || ""} /></label>
          <div className="react-form-row">
            <label>Prénom *
              <input required value={prenom} aria-invalid={Boolean(fieldErrors.prenom)} aria-describedby={fieldErrors.prenom ? "profile-prenom-error" : undefined} onChange={(e) => { setPrenom(e.target.value); setFieldErrors((c) => ({ ...c, prenom: "" })); }} />
            </label>
            <label>Nom *
              <input required value={nom} aria-invalid={Boolean(fieldErrors.nom)} aria-describedby={fieldErrors.nom ? "profile-nom-error" : undefined} onChange={(e) => { setNom(e.target.value); setFieldErrors((c) => ({ ...c, nom: "" })); }} />
            </label>
          </div>
          {fieldErrors.prenom && <p id="profile-prenom-error" className="react-field-error" role="alert">{fieldErrors.prenom}</p>}
          {fieldErrors.nom && <p id="profile-nom-error" className="react-field-error" role="alert">{fieldErrors.nom}</p>}
          <label>Téléphone *
            <input required value={phone} aria-invalid={Boolean(fieldErrors.phone)} aria-describedby={fieldErrors.phone ? "profile-phone-error" : "profile-phone-hint"} onChange={(e) => { setPhone(e.target.value); setFieldErrors((c) => ({ ...c, phone: "" })); }} placeholder="77 123 45 67" />
          </label>
          {fieldErrors.phone ? <p id="profile-phone-error" className="react-field-error" role="alert">{fieldErrors.phone}</p> : <p id="profile-phone-hint" className="react-field-hint">Format sénégalais, ex. 77 123 45 67.</p>}
          <div style={{ display: "flex", gap: "0.75rem" }}>
            <button className="btn" disabled={busy}>{busy ? "Enregistrement…" : "Enregistrer"}</button>
            <Link className="btn sec" to="/">Retour à l’accueil</Link>
          </div>
        </form>
      </section>
    </div>
  );
}

export function PelerinRegistrationPage() {
  const { user, activeCampaign, records, meta, syncMyRecords } = useApp();
  const [cebs, setCebs] = useState<CebRecord[]>([]);
  const [parishId, setParishId] = useState("");
  const [cebName, setCebName] = useState("");
  const [prenom, setPrenom] = useState(user?.prenom || "");
  const [nom, setNom] = useState(user?.nomFamille || "");
  const [dob, setDob] = useState("");
  const [sexe, setSexe] = useState<"M" | "F">("M");
  const [tel, setTel] = useState(user?.phone || "");
  const [transport, setTransport] = useState<"bus" | "bateau">("bus");
  const [emergency, setEmergency] = useState("");
  const [emergencyPhone, setEmergencyPhone] = useState("");
  const [piece, setPiece] = useState("CNI");
  const [pieceNumber, setPieceNumber] = useState("");
  const [photo, setPhoto] = useState("");
  const [payMode, setPayMode] = useState<"wave" | "orange_money">("wave");
  const [payRef, setPayRef] = useState("");
  const [payPayer, setPayPayer] = useState(user?.phone || "");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "error" | "info"; text: string } | null>(null);
  const [createdBadge, setCreatedBadge] = useState<PilgrimRecord | null>(null);
  const [badgeDownloaded, setBadgeDownloaded] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const clearFieldError = (name: string) => setFieldErrors((c) => { if (!c[name]) return c; const n = { ...c }; delete n[name]; return n; });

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

  const totalAmount = activeCampaign.tar_badge + activeCampaign.tar_transport + activeCampaign.tar_hebergement + activeCampaign.tar_repas;
  const activePaymentSlot = meta.pn.find((p) => p.op === payMode && isValidSenegalPhone(p.num) && !p.manual);

  async function handleRegPhoto(file: File | undefined) {
    if (!file) return;
    try {
      const dataUrl = await compressBadgePhoto(file);
      setPhoto(dataUrl);
      clearFieldError("photo");
    } catch (err) {
      setFieldErrors((c) => ({ ...c, photo: err instanceof Error ? err.message : "Photo invalide." }));
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!supabaseClient || !user || !activeCampaign) return;
    setNotice(null);
    if (!isValidSenegalPhone(tel)) return setNotice({ kind: "error", text: "Numéro de téléphone invalide." });
    if (!parishId || cebName.trim().length < 2) {
      setFieldErrors((c) => ({
        ...c,
        ...(parishId ? {} : { parishId: "Choisissez votre paroisse." }),
        ...(cebName.trim().length >= 2 ? {} : { cebName: "Saisissez le nom de votre CEB." }),
      }));
      return setNotice({ kind: "error", text: "Sélectionnez votre paroisse et saisissez votre CEB." });
    }
    if (!photo) return setNotice({ kind: "error", text: "Ajoutez votre photo d’identité pour votre badge officiel." });
    if (payRef.trim().length < 6) return setNotice({ kind: "error", text: "Saisissez la référence Wave ou Orange Money (minimum 6 caractères)." });

    setBusy(true);
    try {
      const resolvedCeb = await ensureCebForParish(Number(parishId), cebName, cebs);
      const code = `${PILGRIMAGES[activeCampaign.pel].prefix}-${activeCampaign.edition_year}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
      const amount = totalAmount > 0 ? totalAmount : 1;
      const nowIso = new Date().toISOString();
      const dpayPayload = {
        mode: payMode,
        ref: payRef.trim(),
        payer: normalizePhone(payPayer || tel),
        amount,
        numberId: activePaymentSlot?.id || 0,
        number: activePaymentSlot?.num || "",
        date: nowIso,
        status: "pend" as const,
      };
      const { error } = await supabaseClient.from("pilgrims").insert({
        code,
        user_id: user.id,
        campaign_id: activeCampaign.id,
        pel: activeCampaign.pel,
        ed: activeCampaign.edition_year,
        nom: nom.trim().toUpperCase(),
        prenom: prenom.trim(),
        sexe,
        dob,
        tel: normalizePhone(tel),
        email: user.email || "",
        parish_id: Number(parishId),
        ceb_id: resolvedCeb.id,
        ceb: resolvedCeb.nom,
        transport,
        cu: emergency.trim(),
        cutel: normalizePhone(emergencyPhone),
        piece,
        piecen: pieceNumber.trim(),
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
        pel: activeCampaign.pel,
        ed: activeCampaign.edition_year,
        nom: nom.trim().toUpperCase(),
        prenom: prenom.trim(),
        sexe,
        dob,
        tel: normalizePhone(tel),
        email: user.email || "",
        par: Number(parishId),
        cebId: resolvedCeb.id,
        ceb: resolvedCeb.nom,
        transport,
        cu: emergency.trim(),
        cutel: normalizePhone(emergencyPhone),
        piece,
        piecen: pieceNumber.trim(),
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
      setNotice({ kind: "error", text: err instanceof Error ? err.message : "Inscription impossible." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="react-page react-content">
      <div className="react-page-title">
        <span className="react-eyebrow">CAMPAGNE OUVERTE · {activeCampaign.title}</span>
        <h1>Formulaire d’inscription au pèlerinage</h1>
        <p className="mu">Montant à régler par Wave ou Orange Money : <b>{formatMoney(totalAmount)}</b>. Votre responsable CEB validera votre inscription après réception du paiement.</p>
      </div>

      <section className="react-card">
        {notice && <div className={`react-notice ${notice.kind}`}>{notice.text}</div>}
        <p className="mu" style={{ marginTop: 0, fontSize: 13 }}>Les champs marqués d’un * sont obligatoires.</p>
        <form className="react-form" onSubmit={(e) => void submit(e)} noValidate>
          <div className="react-form-row">
            <label>Paroisse *
              <select required value={parishId} aria-invalid={Boolean(fieldErrors.parishId)} aria-describedby={fieldErrors.parishId ? "reg-parish-error" : undefined} onChange={(e) => { setParishId(e.target.value); clearFieldError("parishId"); clearFieldError("cebName"); }}>
                <option value="">Choisir une paroisse</option>
                {PARISHES.map((p) => <option key={p.id} value={p.id}>{p.name} — {p.locality}</option>)}
              </select>
            </label>
            <label>CEB (Communauté) *
              <input
                type="text"
                required
                list="reg-ceb-suggestions"
                value={cebName}
                aria-invalid={Boolean(fieldErrors.cebName)}
                aria-describedby={fieldErrors.cebName ? "reg-ceb-error" : undefined}
                onChange={(e) => { setCebName(e.target.value); clearFieldError("cebName"); }}
                placeholder="Saisissez votre CEB (ex : Saint Michel)"
              />
              <datalist id="reg-ceb-suggestions">
                {cebs.map((c) => <option key={c.id} value={c.nom} />)}
              </datalist>
            </label>
          </div>
          {fieldErrors.parishId && <p id="reg-parish-error" className="react-field-error" role="alert">{fieldErrors.parishId}</p>}
          {fieldErrors.cebName && <p id="reg-ceb-error" className="react-field-error" role="alert">{fieldErrors.cebName}</p>}
          <div className="react-form-row">
            <label>Prénom *<input required value={prenom} aria-invalid={Boolean(fieldErrors.prenom)} aria-describedby={fieldErrors.prenom ? "reg-prenom-error" : undefined} onChange={(e) => { setPrenom(e.target.value); clearFieldError("prenom"); }} /></label>
            <label>Nom *<input required value={nom} aria-invalid={Boolean(fieldErrors.nom)} aria-describedby={fieldErrors.nom ? "reg-nom-error" : undefined} onChange={(e) => { setNom(e.target.value); clearFieldError("nom"); }} /></label>
          </div>
          {fieldErrors.prenom && <p id="reg-prenom-error" className="react-field-error" role="alert">{fieldErrors.prenom}</p>}
          {fieldErrors.nom && <p id="reg-nom-error" className="react-field-error" role="alert">{fieldErrors.nom}</p>}
          <div className="react-form-row">
            <label>Date de naissance *<input type="date" required value={dob} aria-invalid={Boolean(fieldErrors.dob)} aria-describedby={fieldErrors.dob ? "reg-dob-error" : undefined} onChange={(e) => { setDob(e.target.value); clearFieldError("dob"); }} /></label>
            <label>Sexe *
              <select value={sexe} onChange={(e) => setSexe(e.target.value as "M" | "F")}>
                <option value="M">Masculin</option>
                <option value="F">Féminin</option>
              </select>
            </label>
            <label>Téléphone *<input required value={tel} aria-invalid={Boolean(fieldErrors.tel)} aria-describedby={fieldErrors.tel ? "reg-tel-error" : undefined} onChange={(e) => { setTel(e.target.value); clearFieldError("tel"); }} placeholder="77 123 45 67" /></label>
          </div>
          {fieldErrors.dob && <p id="reg-dob-error" className="react-field-error" role="alert">{fieldErrors.dob}</p>}
          {fieldErrors.tel && <p id="reg-tel-error" className="react-field-error" role="alert">{fieldErrors.tel}</p>}
          <div className="react-form-row">
            <label>Transport *
              <select value={transport} onChange={(e) => setTransport(e.target.value as "bus" | "bateau")}>
                <option value="bus">Bus</option>
                <option value="bateau">Bateau</option>
              </select>
            </label>
            <label>Pièce d’identité
              <select value={piece} onChange={(e) => setPiece(e.target.value)}>
                <option value="CNI">CNI</option>
                <option value="Passeport">Passeport</option>
                <option value="Extrait">Extrait de naissance</option>
              </select>
            </label>
            <label>Numéro de pièce<input value={pieceNumber} onChange={(e) => setPieceNumber(e.target.value)} /></label>
          </div>
          <div className="react-form-row">
            <label>Contact d’urgence<input value={emergency} onChange={(e) => setEmergency(e.target.value)} placeholder="Nom complet" /></label>
            <label>Téléphone d’urgence<input value={emergencyPhone} aria-invalid={Boolean(fieldErrors.emergencyPhone)} aria-describedby={fieldErrors.emergencyPhone ? "reg-emergency-phone-error" : undefined} onChange={(e) => { setEmergencyPhone(e.target.value); clearFieldError("emergencyPhone"); }} placeholder="77 000 00 00" /></label>
          </div>
          {fieldErrors.emergencyPhone && <p id="reg-emergency-phone-error" className="react-field-error" role="alert">{fieldErrors.emergencyPhone}</p>}

          <div className="react-subsection">
            <h3>Photo pour le badge officiel *</h3>
            <p className="mu">Choisissez une photo portrait claire. Elle sera imprimée sur votre badge de pèlerin.</p>
            <div style={{ display: "flex", gap: "1rem", alignItems: "center", flexWrap: "wrap" }}>
              {photo && <img src={photo} alt="Aperçu du badge" className="react-photo-preview" style={{ marginTop: 0 }} />}
              <label className="btn sec react-file-button" style={{ width: "fit-content" }}>
                {photo ? "Changer la photo" : "Choisir une photo"}
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    void handleRegPhoto(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
            {fieldErrors.photo && <p className="react-field-error" role="alert">{fieldErrors.photo}</p>}
          </div>

          <hr />
          <h3>Paiement Mobile Money (Wave ou Orange Money)</h3>
          {activePaymentSlot && (
            <p className="mu">Envoyez <b>{formatMoney(totalAmount)}</b> au numéro {payMode === "wave" ? "Wave" : "Orange Money"} : <b>{formatPhone(activePaymentSlot.num)}</b> ({activePaymentSlot.label || "Trésorerie"}).</p>
          )}
          <div className="react-form-row">
            <label>Moyen de paiement *
              <select value={payMode} onChange={(e) => setPayMode(e.target.value as "wave" | "orange_money")}>
                <option value="wave">Wave</option>
                <option value="orange_money">Orange Money</option>
              </select>
            </label>
            <label>Référence de transaction *
              <input required minLength={6} maxLength={40} value={payRef} aria-invalid={Boolean(fieldErrors.payRef)} aria-describedby={fieldErrors.payRef ? "reg-payref-error" : undefined} onChange={(e) => { setPayRef(e.target.value); clearFieldError("payRef"); }} placeholder="Ex : TXN-987654" />
            </label>
            <label>Numéro payeur
              <input value={payPayer} aria-invalid={Boolean(fieldErrors.payPayer)} aria-describedby={fieldErrors.payPayer ? "reg-paypayer-error" : undefined} onChange={(e) => { setPayPayer(e.target.value); clearFieldError("payPayer"); }} placeholder="77 000 00 00" />
            </label>
          </div>
          {fieldErrors.payRef && <p id="reg-payref-error" className="react-field-error" role="alert">{fieldErrors.payRef}</p>}
          {fieldErrors.payPayer && <p id="reg-paypayer-error" className="react-field-error" role="alert">{fieldErrors.payPayer}</p>}
          <button className="btn" disabled={busy}>{busy ? "Enregistrement…" : "Soumettre mon inscription"}</button>
        </form>
      </section>    </div>
  );
}

export function PelerinBadgePage() {
  const { user, records, campaigns, syncMyRecords, reloadCampaigns } = useApp();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "error" | "info"; text: string } | null>(null);

  useEffect(() => {
    if (user) {
      void syncMyRecords().catch(() => undefined);
      void reloadCampaigns().catch(() => undefined);
    }
  }, [user, syncMyRecords, reloadCampaigns]);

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
        <p className="mu">Retrouvez ici votre badge officiel généré dès votre inscription, prêt à être téléchargé ou présenté.</p>
      </div>

      {notice && <div className={`react-notice ${notice.kind}`} role="status">{notice.text}</div>}

      {!myActiveBadges.length ? (
        <section className="react-card react-narrow-card" style={{ textAlign: "center" }}>
          <p className="mu">Vous n’avez pas encore de badge actif. Votre badge est généré automatiquement dès que vous validez votre inscription.</p>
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
            return (
              <section className="react-card" key={record.code}>
                <div className="react-badge-pelerin-grid" style={{ alignItems: "center" }}>
                  <div className="react-badge-pelerin-preview">
                    <PilgrimBadge record={record} campaign={campaign} />
                  </div>
                  <div style={{ display: "grid", gap: "0.75rem", flex: "1 1 280px" }}>
                    <div>
                      <span className="react-badge">{canonicalPilgrimStatus(record.statut)}</span>
                      <h2 style={{ margin: "0.5rem 0 0.25rem" }}>{record.prenom} {record.nom}</h2>
                      <p className="mu"><b>Code :</b> {record.code} · <b>Pèlerinage :</b> {PILGRIMAGES[record.pel]?.shortName} {record.ed}</p>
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
