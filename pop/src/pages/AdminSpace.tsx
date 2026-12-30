import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useApp, toPaymentRecord } from "../AppContext";
import {
  PARISHES,
  PILGRIMAGES,
  formatMoney,
  formatPhone,
  resolvePilgrimageKey,
  type CampaignStatus,
  type CebRecord,
  type PaymentRecord,
  type PilgrimRecord,
  type PilgrimageCampaign,
  type PilgrimageKey,
  type ResponsableRequest,
} from "../domain";
import { getSupabaseErrorMessage, supabaseClient } from "../supabaseClient";
import {
  canonicalPilgrimStatus,
  exportPilgrimsCsv,
  exportPilgrimsExcel,
  exportPilgrimsPdf,
  formatAuditTitle,
} from "./exportUtils";
import { AdminChartsSection } from "./DashboardCharts";
import { CampaignFilterBar, useCampaignScope } from "./campaignFilter";

function ModalCard({
  eyebrow,
  title,
  variant = "primary",
  busy = false,
  onClose,
  children,
}: {
  eyebrow: string;
  title: string;
  variant?: "primary" | "ok" | "danger";
  busy?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busy, onClose]);

  const titleId = `modal-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <div
      className="react-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div className={`react-modal react-modal--${variant}`}>
        <div className="react-modal-head">
          <div>
            <span className="react-eyebrow">{eyebrow}</span>
            <h2 id={titleId}>{title}</h2>
          </div>
          <button
            type="button"
            className="react-modal-close"
            aria-label="Fermer"
            disabled={busy}
            onClick={onClose}
          >
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function recordMatchesCampaign(record: PilgrimRecord, campaign: PilgrimageCampaign): boolean {
  if (record.campaignId != null) return record.campaignId === campaign.id;
  return record.pel === campaign.pel && record.ed === campaign.edition_year;
}

function campaignStatusLabel(status: CampaignStatus): string {
  if (status === "ouvert") return "Ouverte";
  if (status === "ferme") return "Fermée";
  if (status === "termine") return "Archivée / Terminée";
  return "Brouillon";
}

export function AdminDashboardPage() {
  const { records, campaigns, activeCampaign, syncFromSupabase, reloadCampaigns } = useApp();
  const [counts, setCounts] = useState({ responsables: 0, cebs: 0, pendingRequests: 0 });
  const [cebs, setCebs] = useState<CebRecord[]>([]);
  const [recentEvents, setRecentEvents] = useState<Array<{ id: number; action: string; entity_type: string; entity_id: string; created_at: string }>>([]);
  const [selectedCampaignKey, setSelectedCampaignKey] = useState<string>("auto");

  useEffect(() => {
    void syncFromSupabase().catch(() => undefined);
    void reloadCampaigns().catch(() => undefined);
    if (!supabaseClient) return;
    void Promise.all([
      supabaseClient.from("staff_profiles").select("user_id", { count: "exact", head: true }).eq("role", "responsable_ceb").eq("status", "active"),
      supabaseClient.from("ceb").select("id,parish_id,nom,is_active").order("nom"),
      supabaseClient.from("ceb_responsable_requests").select("id", { count: "exact", head: true }).eq("status", "pending"),
      supabaseClient.from("audit_events").select("id,action,entity_type,entity_id,created_at").order("created_at", { ascending: false }).limit(8),
    ]).then(([respRes, cebRes, reqRes, auditRes]) => {
      const cebList = (cebRes.data || []) as CebRecord[];
      setCebs(cebList);
      setCounts({
        responsables: respRes.count || 0,
        cebs: cebList.length,
        pendingRequests: reqRes.count || 0,
      });
      setRecentEvents((auditRes.data || []) as typeof recentEvents);
    });
  }, [syncFromSupabase, reloadCampaigns]);

  const openCampaigns = useMemo(
    () => campaigns.filter((c) => c.status === "ouvert"),
    [campaigns],
  );
  const archivedCampaigns = useMemo(
    () => campaigns.filter((c) => c.status !== "ouvert"),
    [campaigns],
  );

  // Par défaut : affiche uniquement la campagne ouverte.
  // Si aucune campagne n'est ouverte, le tableau de bord reste propre (0 inscription en cours)
  // tout en permettant de consulter les campagnes archivées via le sélecteur.
  const activeCampaignView = useMemo(() => {
    if (selectedCampaignKey === "all") return null;
    if (selectedCampaignKey === "none") return null;
    if (selectedCampaignKey === "auto") return activeCampaign || openCampaigns[0] || null;
    const id = Number(selectedCampaignKey);
    return campaigns.find((c) => c.id === id) || activeCampaign || openCampaigns[0] || null;
  }, [selectedCampaignKey, activeCampaign, openCampaigns, campaigns]);

  const effectiveSelectValue =
    selectedCampaignKey === "auto"
      ? (activeCampaignView ? String(activeCampaignView.id) : "none")
      : selectedCampaignKey;

  const isAllMode = selectedCampaignKey === "all";
  const isNoOpenMode = effectiveSelectValue === "none";

  const scopedRecords = useMemo(() => {
    if (isAllMode) return records;
    if (!activeCampaignView) return [];
    return records.filter((r) => recordMatchesCampaign(r, activeCampaignView));
  }, [records, activeCampaignView, isAllMode]);

  const stats = useMemo(() => {
    const total = scopedRecords.length;
    const pending = scopedRecords.filter((r) => ["en_attente", "soumis", "a_corriger", "verifie_ceb"].includes(r.statut)).length;
    const validated = scopedRecords.filter((r) => r.statut === "valide" || r.statut === "validee").length;
    const rejected = scopedRecords.filter((r) => r.statut === "refuse" || r.statut === "annule" || r.statut === "annulee").length;
    const pendingPayments = scopedRecords.filter((r) => r.dpay?.status === "pend" || r.dpay?.status === "verifie_ceb");
    const pendingPaymentsAmount = pendingPayments.reduce((sum, r) => sum + (r.dpay?.amount || 0), 0);
    return { total, pending, validated, rejected, pendingPaymentsCount: pendingPayments.length, pendingPaymentsAmount };
  }, [scopedRecords]);

  const activePelKey = activeCampaignView
    ? resolvePilgrimageKey(activeCampaignView.pel, activeCampaignView.title)
    : null;
  const activePelConfig = activePelKey ? PILGRIMAGES[activePelKey] : null;

  return (
    <div className="react-page react-content">
      <div className="react-page-title">
        <span className="react-eyebrow">ESPACE ADMINISTRATEUR</span>
        <h1>Tableau de bord</h1>
        <p className="mu">
          {isAllMode
            ? "Vue cumulée de toutes les campagnes (en cours et archivées)."
            : activeCampaignView
              ? `Données isolées de la campagne : ${activeCampaignView.title} (${activePelConfig?.shortName || activeCampaignView.pel} ${activeCampaignView.edition_year}).`
              : "Aucune campagne ouverte actuellement. Les données des pèlerinages passés restent conservées dans les archives."}
        </p>
      </div>

      <section className="react-card" style={{ display: "flex", flexWrap: "wrap", gap: "0.9rem", alignItems: "flex-end", justifyContent: "space-between" }}>
        <label style={{ flex: "1 1 260px", maxWidth: 460, margin: 0 }}>
          <span>Campagne affichée dans le tableau de bord</span>
          <select
            value={effectiveSelectValue}
            onChange={(e) => setSelectedCampaignKey(e.target.value)}
          >
            {openCampaigns.length === 0 && (
              <option value="none">Aucune campagne ouverte (vue à 0)</option>
            )}
            {openCampaigns.length > 0 && (
              <optgroup label="Campagne(s) ouverte(s) en cours">
                {openCampaigns.map((c) => {
                  const pel = resolvePilgrimageKey(c.pel, c.title);
                  return (
                    <option key={c.id} value={String(c.id)}>
                      {c.title} — {PILGRIMAGES[pel].shortName} {c.edition_year} (Ouverte)
                    </option>
                  );
                })}
              </optgroup>
            )}
            {archivedCampaigns.length > 0 && (
              <optgroup label="Archives / campagnes passées (conservées)">
                {archivedCampaigns.map((c) => {
                  const pel = resolvePilgrimageKey(c.pel, c.title);
                  return (
                    <option key={c.id} value={String(c.id)}>
                      {c.title} — {PILGRIMAGES[pel].shortName} {c.edition_year} ({campaignStatusLabel(c.status)})
                    </option>
                  );
                })}
              </optgroup>
            )}
            <optgroup label="Vue globale">
              <option value="all">Toutes les campagnes cumulées ({records.length} dossiers)</option>
            </optgroup>
          </select>
        </label>

        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
          {activeCampaignView && (
            <span className="react-badge">
              {campaignStatusLabel(activeCampaignView.status)} · {activePelConfig?.shortName} {activeCampaignView.edition_year}
            </span>
          )}
          {selectedCampaignKey !== "auto" && openCampaigns.length > 0 && (
            <button type="button" className="btn sm sec" onClick={() => setSelectedCampaignKey("auto")}>
              Revenir à la campagne ouverte
            </button>
          )}
          <Link className="btn sm sec" to="/admin/campagnes">Gérer les campagnes</Link>
        </div>
      </section>

      {isNoOpenMode && (
        <div className="react-notice info">
          Aucune campagne n’est actuellement ouverte : les compteurs ci-dessous sont à <b>0</b> pour ne pas mélanger les anciens pèlerinages. Choisissez une campagne passée dans le sélecteur ci-dessus pour consulter ses archives.
        </div>
      )}

      {stats.pendingPaymentsCount > 0 && (
        <div className="react-card react-alert-banner">
          <div>
            <b>{stats.pendingPaymentsCount} paiement(s) Wave / Orange Money en attente de validation</b>
            <p className="mu" style={{ margin: "4px 0 0" }}>
              Montant déclaré à vérifier : <b>{formatMoney(stats.pendingPaymentsAmount)}</b>. Confirmez la réception sur votre compte Wave / OM pour valider les inscriptions.
            </p>
          </div>
          <Link className="btn sm" to="/admin/paiements">Valider les paiements reçus →</Link>
        </div>
      )}

      <div className="react-kpi-grid">
        <div className="react-kpi"><span>Total inscriptions</span><b>{stats.total}</b></div>
        <div className="react-kpi"><span>En attente</span><b>{stats.pending}</b></div>
        <div className="react-kpi"><span>Validées</span><b>{stats.validated}</b></div>
        <div className="react-kpi"><span>Rejetées / Annulées</span><b>{stats.rejected}</b></div>
        <div className="react-kpi"><span>Paiements à valider</span><b>{stats.pendingPaymentsCount}</b></div>
        <div className="react-kpi"><span>Responsables actifs</span><b>{counts.responsables}</b></div>
        <div className="react-kpi"><span>Demandes en attente</span><b>{counts.pendingRequests}</b></div>
        <div className="react-kpi"><span>CEB enregistrées</span><b>{counts.cebs}</b></div>
        <div className="react-kpi"><span>Campagnes ouvertes</span><b>{openCampaigns.length}</b></div>
      </div>

      <AdminChartsSection records={scopedRecords} cebs={cebs} />

      <div className="react-grid-2">
        <section className="react-card">
          <h2>Actions d’administration</h2>
          <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
            <Link className="btn" to="/admin/paiements">Paiements Wave / OM</Link>
            <Link className="btn sec" to="/admin/campagnes">Gérer les campagnes</Link>
            <Link className="btn sec" to="/admin/responsables">Demandes responsables</Link>
            <Link className="btn sec" to="/admin/cebs">Gérer les CEB</Link>
            <Link className="btn sec" to="/admin/pelerins">Tous les pèlerins & exports</Link>
            <Link className="btn sec" to="/admin/badges">Badges des pèlerins</Link>
          </div>
        </section>

        <section className="react-card">
          <h2>Activité récente</h2>
          {recentEvents.length === 0 ? <p className="mu">Aucun événement récent.</p> : (
            <div className="react-list">
              {recentEvents.map((ev) => (
                <div className="react-admin-row" key={ev.id}>
                  <div><b>{formatAuditTitle(ev.action, ev.entity_type, ev.entity_id)}</b></div>
                  <span className="mu">{new Date(ev.created_at).toLocaleString("fr-FR")}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export function AdminCampaignsPage() {
  const { user, campaigns, reloadCampaigns } = useApp();
  const [pel, setPel] = useState<PilgrimageKey>("POPENGUINE");
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [title, setTitle] = useState("Pèlerinage de Popenguine");
  const [description, setDescription] = useState("");
  const [importantDates, setImportantDates] = useState("");
  const [regStart, setRegStart] = useState("");
  const [regEnd, setRegEnd] = useState("");
  const [tarBadge, setTarBadge] = useState("1000");
  const [tarTransport, setTarTransport] = useState("5000");
  const [tarHeb, setTarHeb] = useState("0");
  const [tarRepas, setTarRepas] = useState("0");
  const [status, setStatus] = useState<CampaignStatus>("brouillon");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [editingCampaign, setEditingCampaign] = useState<PilgrimageCampaign | null>(null);
  const [editPel, setEditPel] = useState<PilgrimageKey>("POPENGUINE");
  const [editTitle, setEditTitle] = useState("");
  const [editDates, setEditDates] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editError, setEditError] = useState("");

  function handleNewCampaignPelChange(nextPel: PilgrimageKey) {
    const previousDefault = PILGRIMAGES[pel].name;
    setPel(nextPel);
    if (
      !title.trim()
      || title.trim() === previousDefault
      || title.trim() === "Pèlerinage de Popenguine"
      || Object.values(PILGRIMAGES).some((p) => p.name === title.trim())
    ) {
      setTitle(PILGRIMAGES[nextPel].name);
    }
  }

  function openEditCampaign(c: PilgrimageCampaign) {
    setEditingCampaign(c);
    setEditPel(c.pel);
    setEditTitle(c.title);
    setEditDates(c.important_dates || "");
    setEditDescription(c.description || "");
    setEditError("");
  }

  async function saveCampaignEdit(event: FormEvent) {
    event.preventDefault();
    if (!supabaseClient || !editingCampaign) return;
    if (!editTitle.trim()) {
      setEditError("Le nom de la campagne est obligatoire.");
      return;
    }
    setBusy(true);
    setNotice(null);
    setEditError("");
    try {
      const { error } = await supabaseClient
        .from("pilgrimage_campaigns")
        .update({
          pel: editPel,
          title: editTitle.trim(),
          important_dates: editDates.trim(),
          description: editDescription.trim(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", editingCampaign.id);
      if (error) throw error;
      setEditingCampaign(null);
      await reloadCampaigns();
      setNotice({ kind: "ok", text: `Campagne « ${editTitle.trim()} » mise à jour (${PILGRIMAGES[editPel].shortName}).` });
    } catch (err) {
      setEditError(getSupabaseErrorMessage(err, "Mise à jour de la campagne impossible."));
    } finally {
      setBusy(false);
    }
  }

  async function createCampaign(e: FormEvent) {
    e.preventDefault();
    if (!supabaseClient || !user) return;
    setBusy(true);
    setNotice(null);
    try {
      const { error } = await supabaseClient.from("pilgrimage_campaigns").insert({
        pel,
        edition_year: Number(year),
        title: title.trim(),
        description: description.trim(),
        important_dates: importantDates.trim(),
        registration_start: regStart ? new Date(regStart).toISOString() : null,
        registration_end: regEnd ? new Date(regEnd).toISOString() : null,
        tar_badge: Number(tarBadge) || 0,
        tar_transport: Number(tarTransport) || 0,
        tar_hebergement: Number(tarHeb) || 0,
        tar_repas: Number(tarRepas) || 0,
        status,
        created_by: user.id,
      });
      if (error) throw error;
      await reloadCampaigns();
      setNotice({ kind: "ok", text: `Campagne « ${title} » créée avec le statut ${status}.` });
    } catch (err) {
      setNotice({ kind: "error", text: getSupabaseErrorMessage(err, "Création de la campagne impossible.") });
    } finally {
      setBusy(false);
    }
  }

  async function changeStatus(campaign: PilgrimageCampaign, nextStatus: CampaignStatus) {
    if (!supabaseClient) return;
    setBusy(true);
    setNotice(null);
    try {
      const { error } = await supabaseClient
        .from("pilgrimage_campaigns")
        .update({ status: nextStatus, updated_at: new Date().toISOString() })
        .eq("id", campaign.id);
      if (error) throw error;
      await reloadCampaigns();
      setNotice({ kind: "ok", text: `Campagne « ${campaign.title} » passée au statut : ${nextStatus}.` });
    } catch (err) {
      setNotice({ kind: "error", text: getSupabaseErrorMessage(err, "Mise à jour de la campagne impossible.") });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="react-page react-content">
      <div className="react-page-title">
        <span className="react-eyebrow">CAMPAGNES DE PÈLERINAGE</span>
        <h1>Gestion des campagnes</h1>
        <p className="mu">Aucun pèlerinage n’est ouvert par défaut. Seul l’administrateur crée, ouvre, ferme ou clôture les campagnes.</p>
      </div>
      {notice && <div className={`react-notice ${notice.kind}`}>{notice.text}</div>}

      <section className="react-card">
        <h2>Nouvelle campagne de pèlerinage</h2>
        <form className="react-form" onSubmit={(e) => void createCampaign(e)}>
          <div className="react-form-row-3">
            <label>Pèlerinage
              <select value={pel} onChange={(e) => handleNewCampaignPelChange(e.target.value as PilgrimageKey)}>
                {Object.values(PILGRIMAGES).map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
              </select>
            </label>
            <label>Année d’édition<input type="number" min="2020" max="2099" required value={year} onChange={(e) => setYear(e.target.value)} /></label>
            <label>Statut initial
              <select value={status} onChange={(e) => setStatus(e.target.value as CampaignStatus)}>
                <option value="brouillon">Brouillon (non visible)</option>
                <option value="ouvert">Ouvert (inscriptions actives)</option>
                <option value="ferme">Fermé</option>
              </select>
            </label>
          </div>
          <label>Nom de la campagne *<input required value={title} onChange={(e) => setTitle(e.target.value)} /></label>
          <label>Description<textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
          <label>Dates importantes<input value={importantDates} onChange={(e) => setImportantDates(e.target.value)} placeholder="Ex : Départ 22 mai · Retour 25 mai" /></label>
          <div className="react-form-row">
            <label>Ouverture inscriptions<input type="datetime-local" value={regStart} onChange={(e) => setRegStart(e.target.value)} /></label>
            <label>Clôture inscriptions<input type="datetime-local" value={regEnd} onChange={(e) => setRegEnd(e.target.value)} /></label>
          </div>
          <div className="react-form-row-4">
            <label>Tarif Badge (FCFA)<input type="number" min="0" value={tarBadge} onChange={(e) => setTarBadge(e.target.value)} /></label>
            <label>Tarif Transport (FCFA)<input type="number" min="0" value={tarTransport} onChange={(e) => setTarTransport(e.target.value)} /></label>
            <label>Hébergement (FCFA)<input type="number" min="0" value={tarHeb} onChange={(e) => setTarHeb(e.target.value)} /></label>
            <label>Repas (FCFA)<input type="number" min="0" value={tarRepas} onChange={(e) => setTarRepas(e.target.value)} /></label>
          </div>
          <button className="btn" disabled={busy}>{busy ? "Création…" : "Créer la campagne"}</button>
        </form>
      </section>

      <section className="react-card">
        <h2>Historique & campagnes enregistrées ({campaigns.length})</h2>
        <div className="react-list">
          {campaigns.map((c) => {
            const total = c.tar_badge + c.tar_transport + c.tar_hebergement + c.tar_repas;
            return (
              <div className="react-admin-row" key={c.id} style={{ flexWrap: "wrap", gap: "0.75rem" }}>
                <div style={{ flex: "1 1 220px", minWidth: 0 }}>
                  <b>{c.title}</b> <span className="mu">({PILGRIMAGES[c.pel]?.shortName} {c.edition_year})</span>
                  <p className="mu">Participation : {formatMoney(total)} · {c.important_dates || "Dates non précisées"}</p>
                </div>
                <div className="react-row-actions">
                  <span className="react-badge">{c.status.toUpperCase()}</span>
                  <button className="btn sm sec" type="button" disabled={busy} onClick={() => openEditCampaign(c)}>Modifier</button>
                  {c.status !== "ouvert" && c.status !== "termine" && (
                    <button className="btn sm" disabled={busy} onClick={() => void changeStatus(c, "ouvert")}>Ouvrir</button>
                  )}
                  {c.status === "ouvert" && (
                    <button className="btn sm sec" disabled={busy} onClick={() => void changeStatus(c, "ferme")}>Fermer</button>
                  )}
                  {c.status !== "termine" && (
                    <button className="btn sm sec" disabled={busy} onClick={() => void changeStatus(c, "termine")}>Terminer</button>
                  )}
                </div>
              </div>
            );
          })}
          {!campaigns.length && <p className="mu">Aucune campagne créée.</p>}
        </div>
      </section>

      {editingCampaign && (
        <ModalCard
          eyebrow="MODIFICATION DE CAMPAGNE"
          title={editingCampaign.title}
          busy={busy}
          onClose={() => setEditingCampaign(null)}
        >
          <form className="react-form" onSubmit={(e) => void saveCampaignEdit(e)}>
            {editError && <div className="react-notice error">{editError}</div>}
            <label>
              Type de pèlerinage
              <select value={editPel} onChange={(e) => setEditPel(e.target.value as PilgrimageKey)}>
                {Object.values(PILGRIMAGES).map((p) => (
                  <option key={p.code} value={p.code}>{p.name}</option>
                ))}
              </select>
            </label>
            <label>
              Nom de la campagne *
              <input required value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
            </label>
            <label>
              Dates importantes
              <input
                value={editDates}
                onChange={(e) => setEditDates(e.target.value)}
                placeholder="Ex : Départ 22 mai · Retour 25 mai"
              />
            </label>
            <label>
              Description / thème (affiché sur le badge)
              <textarea rows={2} value={editDescription} onChange={(e) => setEditDescription(e.target.value)} />
            </label>
            <div className="react-row-actions">
              <button type="submit" className="btn" disabled={busy}>
                {busy ? "Enregistrement…" : "Enregistrer"}
              </button>
              <button type="button" className="btn sec" disabled={busy} onClick={() => setEditingCampaign(null)}>
                Annuler
              </button>
            </div>
          </form>
        </ModalCard>
      )}
    </div>
  );
}

export function AdminResponsablesPage() {
  const { listStaffProfiles, updateStaffProfile } = useApp();
  const [profiles, setProfiles] = useState<Awaited<ReturnType<typeof listStaffProfiles>>>([]);
  const [requests, setRequests] = useState<ResponsableRequest[]>([]);
  const [cebs, setCebs] = useState<CebRecord[]>([]);
  const [assignments, setAssignments] = useState<Array<{ id: number; user_id: string; ceb_id: number; status: string }>>([]);
  const [cebChoiceByReq, setCebChoiceByReq] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [rejectingReq, setRejectingReq] = useState<ResponsableRequest | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [rejectError, setRejectError] = useState("");

  async function loadAll() {
    if (!supabaseClient) return;
    const [profList, reqRes, cebRes, assignRes] = await Promise.all([
      listStaffProfiles(),
      supabaseClient.from("ceb_responsable_requests").select("*").order("created_at", { ascending: false }),
      supabaseClient.from("ceb").select("id,parish_id,nom,is_active").order("nom"),
      supabaseClient.from("ceb_responsables").select("id,user_id,ceb_id,status").eq("status", "active"),
    ]);
    setProfiles(profList);
    setRequests((reqRes.data || []) as ResponsableRequest[]);
    setCebs((cebRes.data || []) as CebRecord[]);
    setAssignments((assignRes.data || []) as typeof assignments);
  }

  useEffect(() => {
    void loadAll().catch((err) => setNotice({ kind: "error", text: getSupabaseErrorMessage(err, "Chargement impossible.") }));
  }, []);

  async function approveResponsable(req: ResponsableRequest) {
    if (!supabaseClient) return;
    const chosenCebId = Number(cebChoiceByReq[req.id] || req.requested_ceb_id || 0);
    if (!chosenCebId) {
      setNotice({ kind: "error", text: "Associez une CEB active avant d’approuver la demande." });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const { error: revError } = await supabaseClient.rpc("review_responsable_request", {
        p_request_id: req.id,
        p_decision: "approved",
        p_ceb_id: chosenCebId,
        p_reason: "",
      });
      if (revError) throw revError;
      await loadAll();
      setNotice({ kind: "ok", text: "Demande approuvée : le compte Responsable est maintenant actif. Il verra la confirmation dès sa connexion." });
    } catch (err) {
      setNotice({ kind: "error", text: err && typeof err === "object" && "message" in err ? String((err as { message: unknown }).message) : "Approbation impossible." });
    } finally {
      setBusy(false);
    }
  }

  function openRejectModal(req: ResponsableRequest) {
    setRejectingReq(req);
    setRejectReason("");
    setRejectError("");
  }

  function closeRejectModal() {
    setRejectingReq(null);
    setRejectReason("");
    setRejectError("");
  }

  async function submitRejectRequest(event: FormEvent) {
    event.preventDefault();
    if (!supabaseClient || !rejectingReq) return;
    const reason = rejectReason.trim();
    if (reason.length < 4) {
      setRejectError("Indiquez un motif d’au moins 4 caractères.");
      return;
    }
    setBusy(true);
    setNotice(null);
    setRejectError("");
    try {
      const { error } = await supabaseClient.rpc("review_responsable_request", {
        p_request_id: rejectingReq.id,
        p_decision: "rejected",
        p_ceb_id: null,
        p_reason: reason,
      });
      if (error) throw error;
      closeRejectModal();
      await loadAll();
      setNotice({ kind: "ok", text: "Demande rejetée." });
    } catch (err) {
      setRejectError(getSupabaseErrorMessage(err, "Rejet impossible."));
    } finally {
      setBusy(false);
    }
  }

  async function toggleResponsableStatus(p: typeof profiles[number]) {
    setBusy(true);
    try {
      const nextStatus = p.status === "active" ? "disabled" : "active";
      await updateStaffProfile(p.user_id, p.role, p.parish_id, nextStatus);
      await loadAll();
      setNotice({ kind: "ok", text: `Compte ${nextStatus === "active" ? "réactivé" : "désactivé"}.` });
    } catch (err) {
      setNotice({ kind: "error", text: getSupabaseErrorMessage(err, "Mise à jour impossible.") });
    } finally {
      setBusy(false);
    }
  }

  const responsables = profiles.filter((p) => p.role === "responsable_ceb");

  return (
    <div className="react-page react-content">
      <div className="react-page-title">
        <span className="react-eyebrow">RESPONSABLES</span>
        <h1>Validation et comptes responsables</h1>
        <p className="mu">Consultez les informations de chaque demandeur pour vérifier qu’il s’agit bien d’un responsable avant d’approuver son compte.</p>
      </div>

      {notice && <div className={`react-notice ${notice.kind}`}>{notice.text}</div>}

      <section className="react-card">
        <h2>Demandes de compte Responsable ({requests.length})</h2>
        <div className="react-list">
          {requests.map((req) => {
            const prof = profiles.find((p) => p.user_id === req.user_id);
            const parishName = PARISHES.find((p) => p.id === req.parish_id)?.name || (req.parish_id ? `Paroisse #${req.parish_id}` : "Non précisée");
            const cebName = cebs.find((c) => c.id === req.requested_ceb_id)?.nom || "Non précisée";
            const statusLabel = req.status === "pending" ? "En attente de vérification" : req.status === "approved" ? "Approuvée" : "Rejetée";
            return (
              <div className="react-admin-row" key={req.id} style={{ flexWrap: "wrap", gap: "1rem", alignItems: "flex-start" }}>
                <div style={{ flex: "1 1 220px", minWidth: 0 }}>
                  <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap", marginBottom: "0.35rem" }}>
                    <b>{prof?.display_name || [prof?.prenom, prof?.nom].filter(Boolean).join(" ") || prof?.email || req.user_id}</b>
                    <span className="react-badge">{statusLabel}</span>
                  </div>
                  <p className="mu"><b>E-mail :</b> {prof?.email || "—"} · <b>Téléphone :</b> {prof?.phone ? formatPhone(prof.phone) : "—"}</p>
                  <p className="mu"><b>Paroisse :</b> {parishName} · <b>CEB demandée :</b> {cebName}</p>
                  <p className="mu"><b>Fonction / Motif :</b> {req.motif || "—"} · <b>Demande du :</b> {new Date(req.created_at).toLocaleDateString("fr-FR")}</p>
                  {req.status === "rejected" && req.rejection_reason && (
                    <p className="mu" style={{ color: "var(--ko)" }}><b>Motif du rejet :</b> {req.rejection_reason}</p>
                  )}
                </div>
                {req.status === "pending" && (
                  <div className="react-row-actions" style={{ flex: "1 1 260px", maxWidth: "100%" }}>
                    <select
                      className="react-resp-select"
                      value={cebChoiceByReq[req.id] ?? String(req.requested_ceb_id || "")}
                      onChange={(e) => setCebChoiceByReq({ ...cebChoiceByReq, [req.id]: e.target.value })}
                    >
                      <option value="">Associer une CEB</option>
                      {cebs.filter((c) => c.is_active).map((c) => (
                        <option key={c.id} value={c.id}>{c.nom} ({PARISHES.find((p) => p.id === c.parish_id)?.name})</option>
                      ))}
                    </select>
                    <button className="btn sm" disabled={busy} onClick={() => void approveResponsable(req)}>
                      Approuver le compte
                    </button>
                    <button className="btn sm sec" disabled={busy} onClick={() => openRejectModal(req)}>
                      Rejeter
                    </button>
                  </div>
                )}
              </div>
            );
          })}
          {!requests.length && <p className="mu">Aucune demande enregistrée.</p>}
        </div>
      </section>

      <section className="react-card">
        <h2>Comptes responsables ({responsables.length})</h2>
        <div className="react-list">
          {responsables.map((p) => {
            const cebList = assignments
              .filter((a) => a.user_id === p.user_id)
              .map((a) => cebs.find((c) => c.id === a.ceb_id)?.nom || `CEB #${a.ceb_id}`)
              .join(", ");
            return (
              <div className="react-admin-row" key={p.user_id}>
                <div>
                  <b>{p.display_name || p.email}</b>
                  <p className="mu">{p.email} · {p.phone ? formatPhone(p.phone) : "—"} · CEB : {cebList || "Aucune"} · Statut : <b>{p.status}</b></p>
                </div>
                <button className="btn sm sec" disabled={busy} onClick={() => void toggleResponsableStatus(p)}>
                  {p.status === "active" ? "Désactiver" : "Réactiver"}
                </button>
              </div>
            );
          })}
          {!responsables.length && <p className="mu">Aucun responsable enregistré.</p>}
        </div>
      </section>

      {rejectingReq && (
        <ModalCard
          eyebrow="REJET DE LA DEMANDE"
          title="Motif du rejet"
          variant="danger"
          busy={busy}
          onClose={closeRejectModal}
        >
          <p className="mu">Ce motif sera enregistré et visible par le demandeur.</p>
          <form className="react-form" onSubmit={(e) => void submitRejectRequest(e)}>
            <label>
              Motif *
              <textarea
                rows={3}
                autoFocus
                required
                value={rejectReason}
                placeholder="Précisez la raison du refus (min. 4 caractères)…"
                onChange={(e) => { setRejectReason(e.target.value); setRejectError(""); }}
              />
            </label>
            {rejectError && <p className="react-field-error" role="alert">{rejectError}</p>}
            <div className="react-modal-actions">
              <button type="button" className="btn sec" disabled={busy} onClick={closeRejectModal}>Annuler</button>
              <button type="submit" className="btn danger" disabled={busy}>{busy ? "Enregistrement…" : "Confirmer le rejet"}</button>
            </div>
          </form>
        </ModalCard>
      )}
    </div>
  );
}

export function AdminCebsPage() {
  const { records, syncFromSupabase, listStaffProfiles } = useApp();
  const [cebs, setCebs] = useState<CebRecord[]>([]);
  const [assignments, setAssignments] = useState<Array<{ user_id: string; ceb_id: number; status: string }>>([]);
  const [profiles, setProfiles] = useState<Awaited<ReturnType<typeof listStaffProfiles>>>([]);
  const [parishFilter, setParishFilter] = useState("");
  const [cebSelectId, setCebSelectId] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [pilgrimSearch, setPilgrimSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [renamingCeb, setRenamingCeb] = useState<CebRecord | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [renameError, setRenameError] = useState("");

  async function loadCebs() {
    if (!supabaseClient) return;
    const [cebRes, assignRes, profList] = await Promise.all([
      supabaseClient.from("ceb").select("id,parish_id,nom,is_active").order("parish_id").order("nom"),
      supabaseClient.from("ceb_responsables").select("user_id,ceb_id,status").eq("status", "active"),
      listStaffProfiles().catch(() => []),
    ]);
    if (cebRes.error) throw cebRes.error;
    setCebs((cebRes.data || []) as CebRecord[]);
    setAssignments((assignRes.data || []) as Array<{ user_id: string; ceb_id: number; status: string }>);
    setProfiles(profList);
  }

  useEffect(() => {
    void syncFromSupabase().catch(() => undefined);
    void loadCebs().catch((err) => setNotice({ kind: "error", text: getSupabaseErrorMessage(err, "Chargement impossible.") }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncFromSupabase]);

  const pilgrimsByCebId = useMemo(() => {
    const map = new Map<number, PilgrimRecord[]>();
    const byParishAndName = new Map<string, number>();
    cebs.forEach((c) => {
      byParishAndName.set(`${c.parish_id}:${c.nom.trim().toLowerCase()}`, c.id);
    });
    records.forEach((r) => {
      const targetId = r.cebId || byParishAndName.get(`${r.par}:${(r.ceb || "").trim().toLowerCase()}`);
      if (!targetId) return;
      const list = map.get(targetId) || [];
      list.push(r);
      map.set(targetId, list);
    });
    return map;
  }, [records, cebs]);

  const responsablesByCebId = useMemo(() => {
    const map = new Map<number, string[]>();
    assignments.forEach((a) => {
      const prof = profiles.find((p) => p.user_id === a.user_id);
      const label = prof?.display_name || [prof?.prenom, prof?.nom].filter(Boolean).join(" ") || prof?.email || "Responsable";
      const list = map.get(a.ceb_id) || [];
      if (!list.includes(label)) list.push(label);
      map.set(a.ceb_id, list);
    });
    return map;
  }, [assignments, profiles]);

  const cebsForParishDropdown = useMemo(() => {
    if (!parishFilter) return cebs;
    return cebs.filter((c) => String(c.parish_id) === parishFilter);
  }, [cebs, parishFilter]);

  const filteredCebs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return cebs.filter((c) => {
      if (parishFilter && String(c.parish_id) !== parishFilter) return false;
      if (cebSelectId && String(c.id) !== cebSelectId) return false;
      if (statusFilter === "active" && !c.is_active) return false;
      if (statusFilter === "inactive" && c.is_active) return false;
      if (q) {
        const parish = PARISHES.find((p) => p.id === c.parish_id);
        const haystack = `${c.nom} ${parish?.name || ""} ${parish?.locality || ""} ${parish?.deanery || ""}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [cebs, parishFilter, cebSelectId, statusFilter, search]);

  const selectedCeb = useMemo(
    () => (cebSelectId ? cebs.find((c) => String(c.id) === cebSelectId) || null : null),
    [cebs, cebSelectId],
  );

  const selectedCebPilgrims = useMemo(() => {
    if (!selectedCeb) return [];
    const list = pilgrimsByCebId.get(selectedCeb.id) || [];
    const q = pilgrimSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter((r) =>
      `${r.prenom} ${r.nom} ${r.code} ${r.tel} ${r.dpay?.ref || ""}`.toLowerCase().includes(q),
    );
  }, [selectedCeb, pilgrimsByCebId, pilgrimSearch]);

  const selectedCebStats = useMemo(() => {
    if (!selectedCeb) return { total: 0, validated: 0, pending: 0, paid: 0 };
    const all = pilgrimsByCebId.get(selectedCeb.id) || [];
    return {
      total: all.length,
      validated: all.filter((r) => r.statut === "valide" || r.statut === "validee").length,
      pending: all.filter((r) => ["en_attente", "soumis", "a_corriger", "verifie_ceb"].includes(r.statut)).length,
      paid: all.filter((r) => r.dpay?.status === "ok" || r.dpay?.status === "auto").length,
    };
  }, [selectedCeb, pilgrimsByCebId]);

  function selectParish(nextParish: string) {
    setParishFilter(nextParish);
    if (cebSelectId && nextParish) {
      const stillMatches = cebs.some((c) => String(c.id) === cebSelectId && String(c.parish_id) === nextParish);
      if (!stillMatches) {
        setCebSelectId("");
        setPilgrimSearch("");
      }
    }
  }

  function resetFilters() {
    setParishFilter("");
    setCebSelectId("");
    setSearch("");
    setStatusFilter("all");
    setPilgrimSearch("");
  }

  async function toggleCeb(ceb: CebRecord) {
    if (!supabaseClient) return;
    setBusy(true);
    setNotice(null);
    try {
      const { error } = await supabaseClient.from("ceb").update({ is_active: !ceb.is_active }).eq("id", ceb.id);
      if (error) throw error;
      await loadCebs();
      setNotice({ kind: "ok", text: `CEB « ${ceb.nom} » ${!ceb.is_active ? "activée" : "désactivée"}.` });
    } catch (err) {
      setNotice({ kind: "error", text: getSupabaseErrorMessage(err, "Modification de la CEB impossible.") });
    } finally {
      setBusy(false);
    }
  }

  function openRenameModal(ceb: CebRecord) {
    setRenamingCeb(ceb);
    setRenameValue(ceb.nom);
    setRenameError("");
  }

  function closeRenameModal() {
    setRenamingCeb(null);
    setRenameValue("");
    setRenameError("");
  }

  async function submitRenameCeb(event: FormEvent) {
    event.preventDefault();
    if (!supabaseClient || !renamingCeb) return;
    const trimmed = renameValue.trim();
    if (!trimmed) {
      setRenameError("Saisissez un nom de CEB.");
      return;
    }
    if (trimmed === renamingCeb.nom) {
      setRenameError("Le nouveau nom est identique au nom actuel.");
      return;
    }
    setBusy(true);
    setNotice(null);
    setRenameError("");
    try {
      const { error } = await supabaseClient.from("ceb").update({ nom: trimmed }).eq("id", renamingCeb.id);
      if (error) throw error;
      const oldName = renamingCeb.nom;
      closeRenameModal();
      await loadCebs();
      setNotice({ kind: "ok", text: `CEB « ${oldName} » renommée en « ${trimmed} ».` });
    } catch (err) {
      setRenameError(getSupabaseErrorMessage(err, "Impossible de renommer cette CEB."));
    } finally {
      setBusy(false);
    }
  }

  const hasFilters = Boolean(parishFilter || cebSelectId || search.trim() || statusFilter !== "all");

  return (
    <div className="react-page react-content">
      <div className="react-page-title">
        <span className="react-eyebrow">COMMUNAUTÉS ECCLÉSIALES DE BASE</span>
        <h1>Recherche par paroisse et CEB</h1>
        <p className="mu">Les CEB sont enregistrées directement par les pèlerins et responsables. Choisissez une paroisse puis une CEB pour consulter les inscrits.</p>
      </div>
      {notice && <div className={`react-notice ${notice.kind}`}>{notice.text}</div>}

      <section className="react-card">
        <div className="react-admin-row" style={{ marginBottom: "0.75rem", padding: 0, border: 0 }}>
          <h2 style={{ margin: 0 }}>Rechercher une paroisse et une CEB</h2>
          {hasFilters && (
            <button type="button" className="btn sm sec" onClick={resetFilters}>Réinitialiser</button>
          )}
        </div>
        <div className="react-form">
          <div className="react-form-row">
            <label>Paroisse
              <select value={parishFilter} onChange={(e) => selectParish(e.target.value)}>
                <option value="">Toutes les paroisses</option>
                {PARISHES.map((p) => (
                  <option key={p.id} value={p.id}>{p.name} — {p.locality}</option>
                ))}
              </select>
            </label>
            <label>CEB
              <select
                value={cebSelectId}
                onChange={(e) => {
                  setCebSelectId(e.target.value);
                  setPilgrimSearch("");
                }}
              >
                <option value="">Toutes les CEB ({cebsForParishDropdown.length})</option>
                {cebsForParishDropdown.map((c) => {
                  const count = (pilgrimsByCebId.get(c.id) || []).length;
                  const parishName = PARISHES.find((p) => p.id === c.parish_id)?.name || "";
                  return (
                    <option key={c.id} value={c.id}>
                      {c.nom}{parishFilter ? "" : ` · ${parishName}`} ({count})
                    </option>
                  );
                })}
              </select>
            </label>
          </div>
          <div className="react-form-row">
            <label>Recherche rapide
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Nom de la CEB, paroisse ou localité…"
              />
            </label>
            <label>Statut de la CEB
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as "all" | "active" | "inactive")}>
                <option value="all">Toutes ({cebs.length})</option>
                <option value="active">Actives ({cebs.filter((c) => c.is_active).length})</option>
                <option value="inactive">Désactivées ({cebs.filter((c) => !c.is_active).length})</option>
              </select>
            </label>
          </div>
        </div>
      </section>

      {selectedCeb && (
        <section className="react-card react-ceb-detail">
          <div className="react-admin-row" style={{ flexWrap: "wrap", gap: "0.75rem", padding: 0, border: 0 }}>
            <div>
              <span className="react-eyebrow">
                {PARISHES.find((p) => p.id === selectedCeb.parish_id)?.name || `Paroisse #${selectedCeb.parish_id}`}
                {" · "}
                {PARISHES.find((p) => p.id === selectedCeb.parish_id)?.locality || ""}
              </span>
              <h2 style={{ margin: "4px 0 2px" }}>Inscrits de la CEB « {selectedCeb.nom} »</h2>
              <p className="mu" style={{ margin: 0 }}>
                Responsable(s) : {(responsablesByCebId.get(selectedCeb.id) || []).join(", ") || "Aucun responsable assigné"}
              </p>
            </div>
            <div className="react-row-actions">
              <button
                type="button"
                className="btn sm sec"
                disabled={!selectedCebPilgrims.length}
                onClick={() => void exportPilgrimsPdf(selectedCebPilgrims, `Inscrits — CEB ${selectedCeb.nom}`, `ceb-${selectedCeb.nom.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`)}
              >
                Export PDF
              </button>
              <button
                type="button"
                className="btn sm sec"
                disabled={!selectedCebPilgrims.length}
                onClick={() => void exportPilgrimsExcel(selectedCebPilgrims, `ceb-${selectedCeb.nom.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`, selectedCeb.nom)}
              >
                Export Excel
              </button>
              <button
                type="button"
                className="btn sm sec"
                disabled={!selectedCebPilgrims.length}
                onClick={() => exportPilgrimsCsv(selectedCebPilgrims, `ceb-${selectedCeb.nom.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`)}
              >
                Export CSV
              </button>
              <button type="button" className="btn sm sec" onClick={() => { setCebSelectId(""); setPilgrimSearch(""); }}>
                Fermer
              </button>
            </div>
          </div>

          <div className="react-ceb-stats">
            <div className="react-kpi"><span>Total inscrits</span><b>{selectedCebStats.total}</b></div>
            <div className="react-kpi"><span>Validés</span><b>{selectedCebStats.validated}</b></div>
            <div className="react-kpi"><span>En attente</span><b>{selectedCebStats.pending}</b></div>
            <div className="react-kpi"><span>Paiements confirmés</span><b>{selectedCebStats.paid}</b></div>
          </div>

          <div className="react-form" style={{ marginBottom: "0.75rem" }}>
            <input
              value={pilgrimSearch}
              onChange={(e) => setPilgrimSearch(e.target.value)}
              placeholder="Filtrer les inscrits par nom, prénom, code, téléphone ou référence…"
            />
          </div>

          <div className="react-list">
            {selectedCebPilgrims.map((r) => (
              <div className="react-admin-row" key={r.code} style={{ flexWrap: "wrap", gap: "0.5rem" }}>
                <div style={{ flex: "1 1 240px", minWidth: 0 }}>
                  <b>{r.prenom} {r.nom}</b> <span className="mu">· {r.code}</span>
                  <p className="mu" style={{ margin: "2px 0 0" }}>
                    Tél : {formatPhone(r.tel)} · Paiement : {paymentModeLabel(r.dpay?.mode || r.paiement)} ({paymentStatusLabel(r.dpay?.status)})
                    {r.dpay?.ref ? ` · Réf : ${r.dpay.ref}` : ""}
                  </p>
                </div>
                <span className="react-badge">{canonicalPilgrimStatus(r.statut)}</span>
              </div>
            ))}
            {!selectedCebPilgrims.length && (
              <p className="mu">
                {selectedCebStats.total > 0
                  ? "Aucun inscrit ne correspond à votre recherche."
                  : "Aucun pèlerin inscrit dans cette CEB pour le moment."}
              </p>
            )}
          </div>
        </section>
      )}

      <section className="react-card">
        <h2>Liste des CEB ({filteredCebs.length})</h2>
        <div className="react-list">
          {filteredCebs.map((c) => {
            const count = (pilgrimsByCebId.get(c.id) || []).length;
            const parish = PARISHES.find((p) => p.id === c.parish_id);
            const parishName = parish ? `${parish.name} — ${parish.locality}` : `Paroisse #${c.parish_id}`;
            const respList = responsablesByCebId.get(c.id) || [];
            const isSelected = String(c.id) === cebSelectId;
            return (
              <div className={`react-admin-row react-ceb-row${isSelected ? " selected" : ""}`} key={c.id} style={{ flexWrap: "wrap", gap: "0.5rem" }}>
                <div style={{ flex: "1 1 220px", minWidth: 0 }}>
                  <b>{c.nom}</b> <span className="mu">· {parishName}</span>
                  <p className="mu" style={{ margin: "2px 0 0" }}>
                    {count} pèlerin(s) inscrit(s) · {c.is_active ? "Active" : "Désactivée"}
                    {respList.length > 0 ? ` · Responsable(s) : ${respList.join(", ")}` : " · Aucun responsable"}
                  </p>
                </div>
                <div className="react-row-actions">
                  <button
                    type="button"
                    className={`btn sm${isSelected ? "" : " sec"}`}
                    onClick={() => {
                      setCebSelectId(String(c.id));
                      setPilgrimSearch("");
                    }}
                  >
                    {isSelected ? "Liste affichée" : `Voir les inscrits (${count})`}
                  </button>
                  <button type="button" className="btn sm sec" disabled={busy} onClick={() => openRenameModal(c)}>Renommer</button>
                  <button type="button" className="btn sm sec" disabled={busy} onClick={() => void toggleCeb(c)}>
                    {c.is_active ? "Désactiver" : "Activer"}
                  </button>
                </div>
              </div>
            );
          })}
          {!filteredCebs.length && (
            <p className="mu">Aucune CEB ne correspond à votre recherche.</p>
          )}
        </div>
      </section>

      {renamingCeb && (
        <ModalCard
          eyebrow="MODIFICATION DE LA CEB"
          title="Renommer la CEB"
          variant="primary"
          busy={busy}
          onClose={closeRenameModal}
        >
          <p className="mu">
            Paroisse : <b>{PARISHES.find((p) => p.id === renamingCeb.parish_id)?.name || `Paroisse #${renamingCeb.parish_id}`}</b> · Nom actuel : <b>{renamingCeb.nom}</b>
          </p>
          <form className="react-form" onSubmit={(e) => void submitRenameCeb(e)}>
            <label>
              Nouveau nom *
              <input
                autoFocus
                required
                value={renameValue}
                placeholder="Ex : Saint Michel"
                onChange={(e) => { setRenameValue(e.target.value); setRenameError(""); }}
              />
            </label>
            {renameError && <p className="react-field-error" role="alert">{renameError}</p>}
            <div className="react-modal-actions">
              <button type="button" className="btn sec" disabled={busy} onClick={closeRenameModal}>Annuler</button>
              <button type="submit" className="btn" disabled={busy}>{busy ? "Enregistrement…" : "Enregistrer"}</button>
            </div>
          </form>
        </ModalCard>
      )}
    </div>
  );
}

function paymentModeLabel(mode: string | undefined): string {
  if (mode === "wave") return "Wave";
  if (mode === "orange_money") return "Orange Money";
  if (mode === "especes") return "Espèces";
  if (mode === "virement") return "Virement";
  return mode || "—";
}

function paymentStatusLabel(status: string | undefined): string {
  if (status === "ok" || status === "auto") return "Confirmé";
  if (status === "verifie_ceb") return "Pré-vérifié CEB";
  if (status === "rej") return "Rejeté";
  if (status === "pend") return "En attente";
  return "Non déclaré";
}

export function AdminGlobalPilgrimsPage() {
  const { user, records, campaigns, activeCampaign, meta, setMeta, setRecords, syncFromSupabase } = useApp();
  const campaignScope = useCampaignScope(records, campaigns, activeCampaign);
  const { scopedRecords } = campaignScope;
  const [cebs, setCebs] = useState<CebRecord[]>([]);
  const [search, setSearch] = useState("");
  const [cebFilter, setCebFilter] = useState("");
  const [busyCode, setBusyCode] = useState("");
  const [notice, setNotice] = useState<{ kind: "ok" | "error" | "info"; text: string } | null>(null);
  const [confirmPayRecord, setConfirmPayRecord] = useState<PilgrimRecord | null>(null);
  const [rejectPayRecord, setRejectPayRecord] = useState<PilgrimRecord | null>(null);
  const [rejectPayReason, setRejectPayReason] = useState("");
  const [rejectPayError, setRejectPayError] = useState("");
  const [confirmRegRecord, setConfirmRegRecord] = useState<{ record: PilgrimRecord; due: number; amount: number } | null>(null);

  useEffect(() => {
    void syncFromSupabase().catch(() => undefined);
    if (supabaseClient) {
      void supabaseClient.from("ceb").select("id,parish_id,nom,is_active").order("nom")
        .then(({ data }) => setCebs((data || []) as CebRecord[]));
    }
  }, [syncFromSupabase]);

  const paidByCode = useMemo(() => {
    const map = new Map<string, number>();
    meta.pay.forEach((p) => {
      if (p.montant > 0 && !p.ann && !p.rev && p.verif !== false) {
        map.set(p.code, (map.get(p.code) || 0) + p.montant);
      }
    });
    return map;
  }, [meta.pay]);

  const paidCodes = useMemo(() => new Set(paidByCode.keys()), [paidByCode]);

  function getDueForRecord(record: PilgrimRecord): number {
    const campaign = record.campaignId
      ? campaigns.find((c) => c.id === record.campaignId)
      : campaigns.find((c) => c.pel === record.pel && c.edition_year === record.ed);
    if (campaign) {
      return (
        campaign.tar_badge
        + campaign.tar_transport
        + (record.heb ? campaign.tar_hebergement : 0)
        + (record.repas ? campaign.tar_repas : 0)
      );
    }
    const tariff = meta.tarP[record.pel] || meta.tar;
    return (
      (Number(tariff.badge) || 0)
      + (Number(tariff.transport) || 0)
      + (record.heb ? Number(tariff.hebergement) || 0 : 0)
      + (record.repas ? Number(tariff.repas) || 0 : 0)
    );
  }

  function handleValidatePayment(record: PilgrimRecord) {
    if (!supabaseClient || !record.dpay) return;
    setConfirmPayRecord(record);
  }

  async function confirmValidatePayment() {
    const record = confirmPayRecord;
    if (!supabaseClient || !record?.dpay) return;
    const opLabel = paymentModeLabel(record.dpay.mode);

    setBusyCode(record.code);
    setNotice(null);
    try {
      const { error } = await supabaseClient.rpc("review_payment_declaration", {
        p_code: record.code,
        p_decision: "ok",
        p_reason: "",
      });
      if (error) throw error;
      const declaration = { ...record.dpay, status: "ok" as const, reason: undefined };
      let nextStatus = record.statut;
      let warning = "";

      const { data: rows, error: payErr } = await supabaseClient.from("payments").select("*").eq("code", record.code);
      if (!payErr && rows) {
        const payments = rows
          .map((row, index) => toPaymentRecord(row as Record<string, unknown>, index + meta.seq))
          .filter((p): p is PaymentRecord => Boolean(p));
        setMeta((current) => ({
          ...current,
          pay: [...current.pay.filter((p) => p.code !== record.code), ...payments],
        }));
      }

      if (record.statut !== "valide" && record.statut !== "validee") {
        const { error: valErr } = await supabaseClient.rpc("transition_pilgrim_status", {
          p_code: record.code,
          p_status: "valide",
          p_motif: "",
        });
        if (valErr) warning = getSupabaseErrorMessage(valErr, "Inscription à valider manuellement.");
        else nextStatus = "valide";
      }

      setRecords((current) =>
        current.map((item) =>
          item.code === record.code ? { ...item, dpay: declaration, statut: nextStatus } : item,
        ),
      );
      setConfirmPayRecord(null);
      setNotice(
        warning
          ? { kind: "info", text: `Paiement ${opLabel} confirmé pour ${record.prenom} ${record.nom}. ${warning}` }
          : { kind: "ok", text: `Paiement ${opLabel} confirmé et inscription de ${record.prenom} ${record.nom} validée !` },
      );
    } catch (err) {
      setConfirmPayRecord(null);
      setNotice({ kind: "error", text: getSupabaseErrorMessage(err, "Validation du paiement impossible.") });
    } finally {
      setBusyCode("");
    }
  }

  function handleRejectPayment(record: PilgrimRecord) {
    if (!supabaseClient || !record.dpay) return;
    setRejectPayRecord(record);
    setRejectPayReason("");
    setRejectPayError("");
  }

  async function submitRejectPayment(event: FormEvent) {
    event.preventDefault();
    const record = rejectPayRecord;
    if (!supabaseClient || !record?.dpay) return;
    const opLabel = paymentModeLabel(record.dpay.mode);
    const reason = rejectPayReason.trim();
    if (reason.length < 4) {
      setRejectPayError("Le motif du rejet doit contenir au moins 4 caractères.");
      return;
    }
    setBusyCode(record.code);
    setNotice(null);
    setRejectPayError("");
    try {
      const { error } = await supabaseClient.rpc("review_payment_declaration", {
        p_code: record.code,
        p_decision: "rej",
        p_reason: reason,
      });
      if (error) throw error;
      const declaration = { ...record.dpay, status: "rej" as const, reason };
      setRecords((current) =>
        current.map((item) =>
          item.code === record.code ? { ...item, dpay: declaration } : item,
        ),
      );
      setRejectPayRecord(null);
      setRejectPayReason("");
      setNotice({ kind: "ok", text: `Paiement ${opLabel} de ${record.prenom} ${record.nom} rejeté.` });
    } catch (err) {
      setRejectPayError(getSupabaseErrorMessage(err, "Rejet du paiement impossible."));
    } finally {
      setBusyCode("");
    }
  }

  async function performValidateRegistration(record: PilgrimRecord, recordCashAmount?: number) {
    if (!supabaseClient) return;
    setBusyCode(record.code);
    setNotice(null);
    try {
      if (recordCashAmount != null && user?.role === "admin") {
        const nowIso = new Date().toISOString();
        const mode = record.dpay?.mode || (record.paiement === "wave" || record.paiement === "orange_money" ? record.paiement : "wave");
        const ref = record.dpay?.ref || `ADMIN-${record.code}-${Date.now().toString().slice(-6)}`;
        const { data: savedPayment, error: payErr } = await supabaseClient
          .from("payments")
          .insert({
            code: record.code,
            paid_at: nowIso,
            type: "inscription",
            montant: recordCashAmount,
            mode,
            ref,
            note: "Paiement confirmé par l’administrateur lors de la validation.",
            by_user: user.nom || user.id,
            vby: user.nom || user.id,
            auto: false,
            verif: true,
            ann: false,
          })
          .select("id")
          .single();
        if (payErr) throw payErr;

        setMeta((current) => ({
          ...current,
          seq: current.seq + 1,
          pay: [
            ...current.pay,
            {
              id: current.seq + 1,
              dbId: Number(savedPayment?.id) || undefined,
              code: record.code,
              date: nowIso,
              type: "inscription",
              montant: recordCashAmount,
              mode,
              ref,
              by: user.nom || user.id,
              vby: user.nom || user.id,
              verif: true,
            },
          ],
        }));
      }

      const { error } = await supabaseClient.rpc("transition_pilgrim_status", {
        p_code: record.code,
        p_status: "valide",
        p_motif: "",
      });
      if (error) throw error;
      setRecords((current) =>
        current.map((item) => (item.code === record.code ? { ...item, statut: "valide" } : item)),
      );
      setConfirmRegRecord(null);
      setNotice({ kind: "ok", text: `Inscription de ${record.prenom} ${record.nom} validée.` });
    } catch (err) {
      setConfirmRegRecord(null);
      setNotice({ kind: "error", text: getSupabaseErrorMessage(err, "Validation de l’inscription impossible.") });
    } finally {
      setBusyCode("");
    }
  }

  function handleValidateRegistration(record: PilgrimRecord) {
    if (!supabaseClient) return;
    const due = getDueForRecord(record);
    const paid = paidByCode.get(record.code) || 0;
    if (paid === 0 && due > 0 && user?.role === "admin") {
      const amount = record.dpay?.status === "ok" && record.dpay.amount > 0 ? record.dpay.amount : due;
      setConfirmRegRecord({ record, due, amount });
      return;
    }
    void performValidateRegistration(record);
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedRecords.filter((r) => {
      if (cebFilter && String(r.cebId || "") !== cebFilter) return false;
      if (q && !`${r.nom} ${r.prenom} ${r.code} ${r.tel} ${r.ceb || ""} ${r.dpay?.ref || ""}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [scopedRecords, search, cebFilter]);

  const pendingPayments = useMemo(
    () => filtered.filter((r) => r.dpay?.status === "pend" || r.dpay?.status === "verifie_ceb"),
    [filtered],
  );

  const pendingSet = useMemo(
    () => new Set(pendingPayments.map((r) => r.code)),
    [pendingPayments],
  );

  const validatedPayments = useMemo(
    () =>
      filtered.filter(
        (r) =>
          !pendingSet.has(r.code)
          && (
            r.dpay?.status === "ok"
            || r.dpay?.status === "auto"
            || paidCodes.has(r.code)
            || r.statut === "valide"
            || r.statut === "validee"
          ),
      ),
    [filtered, paidCodes, pendingSet],
  );

  const otherRecords = useMemo(() => {
    const validatedSet = new Set(validatedPayments.map((r) => r.code));
    return filtered.filter((r) => !pendingSet.has(r.code) && !validatedSet.has(r.code));
  }, [filtered, pendingSet, validatedPayments]);

  const canReview = user?.role === "admin";

  return (
    <div className="react-page react-content">
      <div className="react-page-title">
        <span className="react-eyebrow">PÈLERINS &amp; EXPORTS</span>
        <h1>Pèlerins &amp; validation des inscriptions</h1>
        <p className="mu">Vérifiez les informations Wave / Orange Money affichées sur chaque ligne, validez directement l’inscription en un clic et exportez vos listes.</p>
      </div>

      {notice && <div className={`react-notice ${notice.kind}`} role="status">{notice.text}</div>}

      <CampaignFilterBar
        label="Campagne affichée"
        value={campaignScope.effectiveSelectValue}
        onChange={campaignScope.setSelectedCampaignKey}
        onResetToOpen={() => campaignScope.setSelectedCampaignKey("auto")}
        selectedCampaignKey={campaignScope.selectedCampaignKey}
        openCampaigns={campaignScope.openCampaigns}
        archivedCampaigns={campaignScope.archivedCampaigns}
        activeCampaignView={campaignScope.activeCampaignView}
        totalRecordsCount={records.length}
        isNoOpenMode={campaignScope.isNoOpenMode}
      />

      <section className="react-card">
        <div className="react-form-row">
          <label>Rechercher<input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Nom, prénom, code, tél, réf. Wave/OM…" /></label>
          <label>CEB
            <select value={cebFilter} onChange={(e) => setCebFilter(e.target.value)}>
              <option value="">Toutes les CEB</option>
              {cebs.map((c) => <option key={c.id} value={c.id}>{c.nom}</option>)}
            </select>
          </label>
        </div>

        <div className="react-toolbar">
          <button className="btn sm" type="button" onClick={() => void exportPilgrimsExcel(filtered, "export-global-pelerins", "Global")}>Export Excel (.xlsx)</button>
          <button className="btn sm sec" type="button" onClick={() => void exportPilgrimsPdf(filtered, "Liste globale des pèlerins", "export-global-pelerins")}>Export PDF</button>
          <button className="btn sm sec" type="button" onClick={() => exportPilgrimsCsv(filtered, "export-global-pelerins")}>Export CSV</button>
          <span className="mu react-toolbar-count">{filtered.length} dossier(s) au total</span>
        </div>
      </section>

      <section className="react-card">
        <h2>En attente de validation ({pendingPayments.length})</h2>
        {!pendingPayments.length ? (
          <p className="mu">Aucun paiement Wave / Orange Money en attente.</p>
        ) : (
          <div className="react-list">
            {pendingPayments.map((r) => (
              <div className="react-admin-row" key={r.code} style={{ flexWrap: "wrap", gap: "0.75rem" }}>
                <div style={{ flex: "1 1 220px", minWidth: 0 }}>
                  <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
                    <b>{r.prenom} {r.nom}</b>
                    <span className="mu">({r.code})</span>
                    {r.dpay?.status === "verifie_ceb" && (
                      <span className="react-badge">Pré-vérifié CEB</span>
                    )}
                  </div>
                  <p className="mu">
                    CEB : {r.ceb || "—"} · Tél : {formatPhone(r.tel)} ·{" "}
                    <b>{paymentModeLabel(r.dpay?.mode)}</b> : <b>{formatMoney(r.dpay?.amount || 0)}</b> · Réf. : <b>{r.dpay?.ref || "—"}</b>
                    {r.dpay?.payer ? ` · Payeur : ${formatPhone(r.dpay.payer)}` : ""}
                  </p>
                </div>
                <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
                  {canReview ? (
                    <>
                      <button
                        className="btn sm"
                        type="button"
                        disabled={busyCode === r.code}
                        onClick={() => void handleValidatePayment(r)}
                      >
                        {busyCode === r.code ? "Validation…" : "Valider l’inscription"}
                      </button>
                      <button
                        className="btn sm sec"
                        type="button"
                        disabled={busyCode === r.code}
                        onClick={() => void handleRejectPayment(r)}
                      >
                        Rejeter
                      </button>
                    </>
                  ) : (
                    <span className="react-badge">{paymentStatusLabel(r.dpay?.status)}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="react-card">
        <h2>Inscriptions &amp; paiements validés ({validatedPayments.length})</h2>
        {!validatedPayments.length ? (
          <p className="mu">Aucun paiement ou inscription validé pour le moment.</p>
        ) : (
          <div className="react-list">
            {validatedPayments.map((r) => {
              const isRegValidated = r.statut === "valide" || r.statut === "validee";
              const due = getDueForRecord(r);
              const paid = paidByCode.get(r.code) || 0;
              return (
                <div className="react-admin-row" key={r.code} style={{ flexWrap: "wrap", gap: "0.75rem" }}>
                  <div style={{ flex: "1 1 220px", minWidth: 0 }}>
                    <b>{r.prenom} {r.nom}</b> <span className="mu">({r.code})</span>
                    <p className="mu">
                      CEB : {r.ceb || "—"} · Tél : {formatPhone(r.tel)} ·{" "}
                      <b>{paymentModeLabel(r.dpay?.mode || r.paiement)}</b>
                      {paid > 0 ? ` · Encaissé : ${formatMoney(paid)}` : r.dpay?.amount ? ` : ${formatMoney(r.dpay.amount)}` : ""}
                      {due > 0 ? ` / Attendu : ${formatMoney(due)}` : ""}
                      {r.dpay?.ref ? ` · Réf. : ${r.dpay.ref}` : ""}
                    </p>
                  </div>
                  <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
                    <span className="react-badge" style={{ background: "color-mix(in srgb, var(--ok) 15%, var(--card))", color: "var(--ok)" }}>
                      {isRegValidated ? "Inscription validée" : "Paiement validé"}
                    </span>
                    {canReview && !isRegValidated && r.statut !== "refuse" && r.statut !== "annule" && r.statut !== "annulee" && (
                      <button
                        className="btn sm"
                        type="button"
                        disabled={busyCode === r.code}
                        onClick={() => void handleValidateRegistration(r)}
                      >
                        {busyCode === r.code ? "Validation…" : "Valider l’inscription"}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {otherRecords.length > 0 && (
        <section className="react-card">
          <h2>Autres dossiers — sans paiement déclaré / rejetés ({otherRecords.length})</h2>
          <div className="react-list">
            {otherRecords.map((r) => {
              const isClosed = r.statut === "refuse" || r.statut === "annule" || r.statut === "annulee";
              const rejectionReason = r.dpay?.status === "rej" ? r.dpay.reason : r.motif;
              return (
                <div className="react-admin-row" key={r.code} style={{ flexWrap: "wrap", gap: "0.75rem" }}>
                  <div style={{ flex: "1 1 220px", minWidth: 0 }}>
                    <b>{r.prenom} {r.nom}</b> <span className="mu">({r.code})</span>
                    <p className="mu">
                      CEB : {r.ceb || "—"} · Tél : {formatPhone(r.tel)} · Paiement : {paymentModeLabel(r.dpay?.mode || r.paiement)} ({paymentStatusLabel(r.dpay?.status)})
                    </p>
                    {rejectionReason && (
                      <p className="mu" style={{ color: "var(--ko)" }}>Motif : {rejectionReason}</p>
                    )}
                  </div>
                  <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
                    {canReview && !isClosed && r.dpay?.status !== "rej" ? (
                      <button
                        className="btn sm"
                        type="button"
                        disabled={busyCode === r.code}
                        onClick={() => void handleValidateRegistration(r)}
                      >
                        {busyCode === r.code ? "Validation…" : "Valider l’inscription"}
                      </button>
                    ) : (
                      <span className="react-badge">{canonicalPilgrimStatus(r.statut)}</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {confirmPayRecord && confirmPayRecord.dpay && (
        <ModalCard
          eyebrow="CONFIRMATION DE PAIEMENT"
          title={`Confirmer le paiement ${paymentModeLabel(confirmPayRecord.dpay.mode)}`}
          variant="ok"
          busy={busyCode === confirmPayRecord.code}
          onClose={() => setConfirmPayRecord(null)}
        >
          <p className="mu">Cette action confirmera la réception du paiement et validera l’inscription.</p>
          <div className="react-modal-summary">
            <div><span>Pèlerin</span><b>{confirmPayRecord.prenom} {confirmPayRecord.nom} ({confirmPayRecord.code})</b></div>
            <div><span>Montant</span><b>{formatMoney(confirmPayRecord.dpay.amount || 0)}</b></div>
            <div><span>Référence</span><b>{confirmPayRecord.dpay.ref}</b></div>
            <div><span>Payeur</span><b>{confirmPayRecord.dpay.payer ? formatPhone(confirmPayRecord.dpay.payer) : formatPhone(confirmPayRecord.tel)}</b></div>
          </div>
          <div className="react-modal-actions">
            <button type="button" className="btn sec" disabled={busyCode === confirmPayRecord.code} onClick={() => setConfirmPayRecord(null)}>Annuler</button>
            <button type="button" className="btn" disabled={busyCode === confirmPayRecord.code} onClick={() => void confirmValidatePayment()}>
              {busyCode === confirmPayRecord.code ? "Validation…" : "Confirmer et valider"}
            </button>
          </div>
        </ModalCard>
      )}

      {rejectPayRecord && rejectPayRecord.dpay && (
        <ModalCard
          eyebrow="REJET DE PAIEMENT"
          title={`Rejeter le paiement ${paymentModeLabel(rejectPayRecord.dpay.mode)}`}
          variant="danger"
          busy={busyCode === rejectPayRecord.code}
          onClose={() => { setRejectPayRecord(null); setRejectPayReason(""); setRejectPayError(""); }}
        >
          <p className="mu">Pèlerin : <b>{rejectPayRecord.prenom} {rejectPayRecord.nom}</b> ({rejectPayRecord.code})</p>
          <form className="react-form" onSubmit={(e) => void submitRejectPayment(e)}>
            <label>
              Motif du rejet *
              <textarea
                rows={3}
                autoFocus
                required
                value={rejectPayReason}
                placeholder="Précisez la raison du rejet (min. 4 caractères)…"
                onChange={(e) => { setRejectPayReason(e.target.value); setRejectPayError(""); }}
              />
            </label>
            {rejectPayError && <p className="react-field-error" role="alert">{rejectPayError}</p>}
            <div className="react-modal-actions">
              <button type="button" className="btn sec" disabled={busyCode === rejectPayRecord.code} onClick={() => { setRejectPayRecord(null); setRejectPayReason(""); setRejectPayError(""); }}>Annuler</button>
              <button type="submit" className="btn danger" disabled={busyCode === rejectPayRecord.code}>
                {busyCode === rejectPayRecord.code ? "Enregistrement…" : "Confirmer le rejet"}
              </button>
            </div>
          </form>
        </ModalCard>
      )}

      {confirmRegRecord && (
        <ModalCard
          eyebrow="VALIDATION & ENCAISSEMENT"
          title="Enregistrer le paiement reçu"
          variant="primary"
          busy={busyCode === confirmRegRecord.record.code}
          onClose={() => setConfirmRegRecord(null)}
        >
          <p className="mu">Aucun encaissement n’est encore enregistré en caisse pour ce dossier.</p>
          <div className="react-modal-summary">
            <div><span>Pèlerin</span><b>{confirmRegRecord.record.prenom} {confirmRegRecord.record.nom} ({confirmRegRecord.record.code})</b></div>
            <div><span>Montant attendu</span><b>{formatMoney(confirmRegRecord.due)}</b></div>
            <div><span>Montant à encaisser</span><b>{formatMoney(confirmRegRecord.amount)}</b></div>
          </div>
          <p className="mu">Confirmez-vous avoir bien reçu ce montant (Wave / Orange Money / Espèces) ? L’inscription sera validée dans la foulée.</p>
          <div className="react-modal-actions">
            <button type="button" className="btn sec" disabled={busyCode === confirmRegRecord.record.code} onClick={() => setConfirmRegRecord(null)}>Annuler</button>
            <button type="button" className="btn" disabled={busyCode === confirmRegRecord.record.code} onClick={() => void performValidateRegistration(confirmRegRecord.record, confirmRegRecord.amount)}>
              {busyCode === confirmRegRecord.record.code ? "Validation…" : "Enregistrer et valider"}
            </button>
          </div>
        </ModalCard>
      )}
    </div>
  );
}
