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
import { supabaseClient } from "../supabaseClient";
import { canonicalPilgrimStatus } from "./exportUtils";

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
  const { user, records, activeCampaign, meta, syncMyRecords, reloadCampaigns } = useApp();
  const [busy, setBusy] = useState(false);
  const [payOpenCode, setPayOpenCode] = useState<string | null>(null);
  const [payMode, setPayMode] = useState<"wave" | "orange_money">("wave");
  const [payRef, setPayRef] = useState("");
  const [payPayer, setPayPayer] = useState("");
  const [notice, setNotice] = useState<{ kind: "ok" | "error" | "info"; text: string } | null>(null);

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
    setBusy(true);
    setNotice(null);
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
      setNotice({ kind: "ok", text: "Votre paiement Wave / Orange Money a été déclaré. Votre responsable de CEB le vérifiera après réception." });
    } catch (err) {
      setNotice({ kind: "error", text: err instanceof Error ? err.message : "Déclaration de paiement impossible." });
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
              const needsPayment = !r.dpay || r.dpay.status === "rej";
              return (
                <div className="react-admin-row" key={r.code} style={{ alignItems: "flex-start", flexDirection: "column", gap: "0.9rem" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", width: "100%", flexWrap: "wrap", gap: "1rem", alignItems: "center" }}>
                    <div style={{ display: "flex", gap: "1rem", alignItems: "center" }}>
                      {r.photo ? (
                        <img
                          src={r.photo}
                          alt={`Badge ${r.prenom} ${r.nom}`}
                          style={{ width: 64, height: 64, borderRadius: 12, objectFit: "cover", border: "2px solid var(--bd)", flexShrink: 0 }}
                        />
                      ) : (
                        <div style={{ width: 64, height: 64, borderRadius: 12, border: "1px dashed var(--bd)", display: "grid", placeItems: "center", fontSize: 11, color: "var(--mu)", textAlign: "center", padding: 4, flexShrink: 0 }}>
                          Pas de photo
                        </div>
                      )}
                      <div>
                        <b>{r.code} · {PILGRIMAGES[r.pel]?.shortName} {r.ed}</b>
                        <p className="mu">CEB : {r.ceb || "—"} ({parishName}) · Transport : {r.transport}</p>
                        {r.motif && <p className="mu" style={{ color: "var(--ko)" }}>Message CEB : {r.motif}</p>}
                      </div>
                    </div>
                    <div style={{ textAlign: "right" }}>
                      <span className="react-badge">{canonicalPilgrimStatus(r.statut)}</span>
                      <p className="mu" style={{ marginTop: "0.35rem" }}>
                        Paiement : {r.dpay ? `${r.dpay.mode === "wave" ? "Wave" : "Orange Money"} (${r.dpay.status === "ok" ? "Confirmé" : r.dpay.status === "rej" ? "Rejeté" : "En attente de vérification"})` : "Non déclaré"}
                      </p>
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", alignItems: "center" }}>
                    {r.statut !== "annule" && r.statut !== "annulee" && r.statut !== "refuse" && (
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
                    {needsPayment && r.statut !== "annule" && r.statut !== "refuse" && (
                      <button className="btn sm" type="button" onClick={() => setPayOpenCode(payOpenCode === r.code ? null : r.code)}>
                        {payOpenCode === r.code ? "Fermer" : "Déclarer un paiement Wave / Orange Money"}
                      </button>
                    )}
                  </div>
                  {needsPayment && payOpenCode === r.code && r.statut !== "annule" && r.statut !== "refuse" && (
                    <form className="react-form" style={{ width: "100%", marginTop: "0.25rem" }} onSubmit={(e) => void submitPaymentDeclaration(e, r)}>
                      <div className="react-form-row">
                        <label>Opérateur *
                          <select value={payMode} onChange={(e) => setPayMode(e.target.value as "wave" | "orange_money")}>
                            <option value="wave">Wave</option>
                            <option value="orange_money">Orange Money</option>
                          </select>
                        </label>
                        <label>Référence de transaction *
                          <input required minLength={6} maxLength={40} value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="Ex : TXN-123456" />
                        </label>
                      </div>
                      <label>Numéro du payeur
                        <input value={payPayer} onChange={(e) => setPayPayer(e.target.value)} placeholder="77 000 00 00" />
                      </label>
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

  async function submit(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    if (!isValidSenegalPhone(phone)) {
      setNotice({ kind: "error", text: "Saisissez un numéro de téléphone sénégalais valide." });
      return;
    }
    setBusy(true);
    try {
      await updateMyProfile({ prenom, nom, phone: normalizePhone(phone) });
      setNotice({ kind: "ok", text: "Vos informations personnelles ont été mises à jour." });
    } catch (err) {
      setNotice({ kind: "error", text: err instanceof Error ? err.message : "Mise à jour impossible." });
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
        <form className="react-form" onSubmit={(e) => void submit(e)}>
          <label>E-mail<input disabled value={user?.email || ""} /></label>
          <div className="react-form-row">
            <label>Prénom *<input required value={prenom} onChange={(e) => setPrenom(e.target.value)} /></label>
            <label>Nom *<input required value={nom} onChange={(e) => setNom(e.target.value)} /></label>
          </div>
          <label>Téléphone *<input required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="77 123 45 67" /></label>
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
  const [cebId, setCebId] = useState("");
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

  if (existing) {
    return (
      <div className="react-page react-content">
        <div className="react-page-title">
          <span className="react-eyebrow">INSCRIPTION</span>
          <h1>Inscription déjà enregistrée</h1>
        </div>
        <section className="react-card react-narrow-card">
          <div className="react-notice ok">
            Vous êtes déjà inscrit pour <b>{activeCampaign.title}</b> (Code : <b>{existing.code}</b>, Statut : <b>{canonicalPilgrimStatus(existing.statut)}</b>). Les inscriptions en double sont bloquées.
          </div>
          <Link className="btn" to="/pelerin/dashboard">Voir mon inscription</Link>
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
    } catch (err) {
      setNotice({ kind: "error", text: err instanceof Error ? err.message : "Photo invalide." });
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!supabaseClient || !user || !activeCampaign) return;
    setNotice(null);
    if (!isValidSenegalPhone(tel)) return setNotice({ kind: "error", text: "Numéro de téléphone invalide." });
    if (!cebId || !parishId) return setNotice({ kind: "error", text: "Sélectionnez votre paroisse et votre CEB." });
    if (!photo) return setNotice({ kind: "error", text: "Ajoutez votre photo d’identité pour votre badge officiel." });
    if (payRef.trim().length < 6) return setNotice({ kind: "error", text: "Saisissez la référence Wave ou Orange Money (minimum 6 caractères)." });

    setBusy(true);
    try {
      const selectedCeb = cebs.find((c) => c.id === Number(cebId));
      const code = `${PILGRIMAGES[activeCampaign.pel].prefix}-${activeCampaign.edition_year}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
      const amount = totalAmount > 0 ? totalAmount : 1;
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
        ceb_id: Number(cebId),
        ceb: selectedCeb?.nom || "",
        transport,
        cu: emergency.trim(),
        cutel: normalizePhone(emergencyPhone),
        piece,
        piecen: pieceNumber.trim(),
        photo: photo || null,
        paiement: payMode,
        dpay: {
          mode: payMode,
          ref: payRef.trim(),
          payer: normalizePhone(payPayer || tel),
          amount,
          numberId: activePaymentSlot?.id || 0,
          number: activePaymentSlot?.num || "",
          date: new Date().toISOString(),
          status: "pend",
        },
        statut: "soumis",
        created_at: new Date().toISOString(),
      });
      if (error) throw error;
      await syncMyRecords();
      setNotice({ kind: "ok", text: `Inscription enregistrée (${code}) ! Elle apparaît désormais dans la liste de votre CEB pour vérification du paiement et validation.` });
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
        <form className="react-form" onSubmit={(e) => void submit(e)}>
          <div className="react-form-row">
            <label>Paroisse *
              <select required value={parishId} onChange={(e) => { setParishId(e.target.value); setCebId(""); }}>
                <option value="">Choisir une paroisse</option>
                {PARISHES.map((p) => <option key={p.id} value={p.id}>{p.name} — {p.locality}</option>)}
              </select>
            </label>
            <label>CEB (Communauté) *
              <select required value={cebId} onChange={(e) => setCebId(e.target.value)} disabled={!parishId}>
                <option value="">Choisir votre CEB</option>
                {cebs.map((c) => <option key={c.id} value={c.id}>{c.nom}</option>)}
              </select>
            </label>
          </div>
          <div className="react-form-row">
            <label>Prénom *<input required value={prenom} onChange={(e) => setPrenom(e.target.value)} /></label>
            <label>Nom *<input required value={nom} onChange={(e) => setNom(e.target.value)} /></label>
          </div>
          <div className="react-form-row">
            <label>Date de naissance *<input type="date" required value={dob} onChange={(e) => setDob(e.target.value)} /></label>
            <label>Sexe *
              <select value={sexe} onChange={(e) => setSexe(e.target.value as "M" | "F")}>
                <option value="M">Masculin</option>
                <option value="F">Féminin</option>
              </select>
            </label>
            <label>Téléphone *<input required value={tel} onChange={(e) => setTel(e.target.value)} /></label>
          </div>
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
            <label>Téléphone d’urgence<input value={emergencyPhone} onChange={(e) => setEmergencyPhone(e.target.value)} placeholder="77 000 00 00" /></label>
          </div>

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
              <input required minLength={6} maxLength={40} value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="Ex : TXN-987654" />
            </label>
            <label>Numéro payeur
              <input value={payPayer} onChange={(e) => setPayPayer(e.target.value)} placeholder="77 000 00 00" />
            </label>
          </div>
          <button className="btn" disabled={busy}>{busy ? "Enregistrement…" : "Soumettre mon inscription"}</button>
        </form>
      </section>
    </div>
  );
}
