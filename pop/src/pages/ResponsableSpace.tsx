import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useApp } from "../AppContext";
import {
  formatMoney,
  formatPhone,
  type PilgrimRecord,
  type ResponsableRequest,
} from "../domain";
import { getSupabaseErrorMessage, supabaseClient } from "../supabaseClient";
import {
  canonicalPilgrimStatus,
  exportPilgrimsCsv,
  exportPilgrimsExcel,
  exportPilgrimsPdf,
} from "./exportUtils";
import { CampaignFilterBar, useCampaignScope } from "./campaignFilter";

export function ResponsableActivationPage() {
  const navigate = useNavigate();
  const { user, refreshSessionProfile } = useApp();
  const [request, setRequest] = useState<ResponsableRequest | null>(null);
  const [cebName, setCebName] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "error" | "info"; text: string } | null>(null);

  useEffect(() => {
    if (!supabaseClient || !user) return;
    void (async () => {
      const { data } = await supabaseClient
        .from("ceb_responsable_requests")
        .select("*")
        .eq("user_id", user.id)
        .maybeSingle();
      if (data) {
        const req = data as ResponsableRequest;
        setRequest(req);
        if (req.requested_ceb_id) {
          const { data: cebData } = await supabaseClient
            .from("ceb")
            .select("nom")
            .eq("id", req.requested_ceb_id)
            .maybeSingle();
          if (cebData?.nom) setCebName(String(cebData.nom));
        }
      }
    })();
  }, [user]);

  async function checkActivation() {
    setBusy(true);
    setNotice(null);
    try {
      const refreshed = await refreshSessionProfile();
      if (refreshed?.role === "responsable_ceb" && refreshed.status === "active") {
        navigate("/responsable/dashboard", { replace: true });
      } else {
        setNotice({ kind: "info", text: "Votre demande est toujours en attente d’approbation par l’administrateur." });
      }
    } catch (err) {
      setNotice({ kind: "error", text: getSupabaseErrorMessage(err, "Vérification impossible.") });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="react-page react-content">
      <div className="react-page-title">
        <span className="react-eyebrow">ESPACE RESPONSABLE</span>
        <h1>Compte en attente de validation</h1>
        <p className="mu">Votre demande est en cours de vérification par l’administrateur. Dès qu’il l’approuvera, vous aurez accès à votre tableau de bord.</p>
      </div>
      <section className="react-card react-narrow-card">
        {notice && <div className={`react-notice ${notice.kind}`}>{notice.text}</div>}
        {request ? (
          <div className="react-notice info" style={{ marginBottom: "1rem" }}>
            <p><b>Statut de la demande :</b> {request.status === "pending" ? "En attente de validation par l’administrateur" : request.status === "approved" ? "Approuvée" : "Refusée"}</p>
            {cebName && <p><b>CEB demandée :</b> {cebName}</p>}
            {request.status === "rejected" && request.rejection_reason && (
              <p style={{ color: "#b91c1c" }}><b>Motif :</b> {request.rejection_reason}</p>
            )}
          </div>
        ) : (
          <div className="react-notice info" style={{ marginBottom: "1rem" }}>
            Votre compte est en attente de validation par l’administrateur.
          </div>
        )}
        <button className="btn" type="button" disabled={busy} onClick={() => void checkActivation()}>
          {busy ? "Vérification…" : "Actualiser mon statut"}
        </button>
      </section>
    </div>
  );
}

function useMyCebRecords() {
  const { user, records, syncFromSupabase } = useApp();
  useEffect(() => {
    if (user?.role === "responsable_ceb" && user.status === "active") {
      void syncFromSupabase().catch(() => undefined);
    }
  }, [user, syncFromSupabase]);

  const cebRecords = useMemo(() => {
    if (!user?.cebIds?.length) return [];
    return records.filter((r) => r.cebId && user.cebIds?.includes(r.cebId));
  }, [records, user?.cebIds]);

  return { cebRecords, cebLabel: user?.cebNames?.join(", ") || `CEB #${user?.cebIds?.join(", #") || "—"}` };
}

export function ResponsableDashboardPage() {
  const { campaigns, activeCampaign } = useApp();
  const { cebRecords, cebLabel } = useMyCebRecords();
  const campaignScope = useCampaignScope(cebRecords, campaigns, activeCampaign);
  const { scopedRecords } = campaignScope;

  const stats = useMemo(() => {
    const total = scopedRecords.length;
    const pending = scopedRecords.filter((r) => ["en_attente", "soumis", "a_corriger", "verifie_ceb"].includes(r.statut)).length;
    const validated = scopedRecords.filter((r) => r.statut === "valide" || r.statut === "validee").length;
    const rejected = scopedRecords.filter((r) => r.statut === "refuse" || r.statut === "annule" || r.statut === "annulee").length;
    const paidConfirmed = scopedRecords.filter((r) => r.dpay?.status === "ok").length;
    const paidPending = scopedRecords.filter((r) => r.dpay?.status === "pend").length;
    const totalPaidAmount = scopedRecords
      .filter((r) => r.dpay?.status === "ok")
      .reduce((sum, r) => sum + (r.dpay?.amount || 0), 0);
    return { total, pending, validated, rejected, paidConfirmed, paidPending, totalPaidAmount };
  }, [scopedRecords]);

  return (
    <div className="react-page react-content">
      <div className="react-page-title">
        <span className="react-eyebrow">TABLEAU DE BORD RESPONSABLE</span>
        <h1>{cebLabel}</h1>
        <p className="mu">Gestion exclusive des pèlerins et paiements Wave / Orange Money de votre communauté.</p>
      </div>

      <CampaignFilterBar
        label="Campagne affichée"
        value={campaignScope.effectiveSelectValue}
        onChange={campaignScope.setSelectedCampaignKey}
        onResetToOpen={() => campaignScope.setSelectedCampaignKey("auto")}
        selectedCampaignKey={campaignScope.selectedCampaignKey}
        openCampaigns={campaignScope.openCampaigns}
        archivedCampaigns={campaignScope.archivedCampaigns}
        activeCampaignView={campaignScope.activeCampaignView}
        totalRecordsCount={cebRecords.length}
        isNoOpenMode={campaignScope.isNoOpenMode}
      />

      <div className="react-kpi-grid">
        <div className="react-kpi"><span>Total pèlerins CEB</span><b>{stats.total}</b></div>
        <div className="react-kpi"><span>En attente</span><b>{stats.pending}</b></div>
        <div className="react-kpi"><span>Validées</span><b>{stats.validated}</b></div>
        <div className="react-kpi"><span>Rejetées / Annulées</span><b>{stats.rejected}</b></div>
        <div className="react-kpi"><span>Paiements Wave/OM reçus</span><b>{stats.paidConfirmed}</b></div>
        <div className="react-kpi"><span>Paiements à vérifier</span><b>{stats.paidPending}</b></div>
        <div className="react-kpi"><span>Total encaissé</span><b>{formatMoney(stats.totalPaidAmount)}</b></div>
      </div>

      <div className="react-grid-2">
        <section className="react-card">
          <h2>Actions rapides</h2>
          <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
            <Link className="btn" to="/responsable/pelerins">Gérer les pèlerins & paiements</Link>
            <Link className="btn sec" to="/responsable/exports">Télécharger les listes (Excel / PDF / CSV)</Link>
          </div>
        </section>

        <section className="react-card">
          <h2>Participation par campagne</h2>
          {campaigns.length === 0 ? (
            <p className="mu">Aucune campagne enregistrée.</p>
          ) : (
            <div className="react-list">
              {campaigns.map((c) => {
                const count = cebRecords.filter((r) => r.campaignId === c.id || (!r.campaignId && r.pel === c.pel && r.ed === c.edition_year)).length;
                return (
                  <div className="react-admin-row" key={c.id}>
                    <div><b>{c.title}</b><p className="mu">Statut : {c.status}</p></div>
                    <b>{count} inscrit(s)</b>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function RespModalCard({
  eyebrow,
  title,
  variant = "primary",
  busy = false,
  wide = false,
  onClose,
  children,
}: {
  eyebrow: string;
  title: string;
  variant?: "primary" | "ok" | "danger";
  busy?: boolean;
  wide?: boolean;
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

  const titleId = `resp-modal-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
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
      <div className={`react-modal react-modal--${variant}${wide ? " react-modal--wide" : ""}`}>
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

function statusTone(label: string): "ok" | "ko" | "wa" | "info" {
  if (label === "Validée") return "ok";
  if (label === "Rejetée" || label === "Annulée") return "ko";
  if (label === "Vérifiée CEB") return "info";
  return "wa";
}

function paymentStatusInfo(record: PilgrimRecord): { label: string; tone: "ok" | "ko" | "wa" | "muted" } {
  if (!record.dpay) return { label: "Non déclaré", tone: "muted" };
  if (record.dpay.status === "ok" || record.dpay.status === "auto") return { label: "Confirmé", tone: "ok" };
  if (record.dpay.status === "rej") return { label: "Rejeté", tone: "ko" };
  return { label: "À vérifier", tone: "wa" };
}

function paymentModeText(record: PilgrimRecord): string {
  const mode = record.dpay?.mode || record.paiement;
  if (mode === "wave") return "Wave";
  if (mode === "orange_money") return "Orange Money";
  if (mode === "especes") return "Espèces";
  return mode || "—";
}

export function ResponsablePilgrimsPage() {
  const { campaigns, activeCampaign, syncFromSupabase } = useApp();
  const { cebRecords, cebLabel } = useMyCebRecords();
  const campaignScope = useCampaignScope(cebRecords, campaigns, activeCampaign);
  const { scopedRecords } = campaignScope;
  const [search, setSearch] = useState("");
  const [quickFilter, setQuickFilter] = useState<"all" | "pay_pending" | "En attente" | "Validée" | "À corriger" | "Rejetée">("all");
  const [payFilter, setPayFilter] = useState<"all" | "wave" | "orange_money" | "none">("all");
  const [selectedCode, setSelectedCode] = useState<string | null>(null);
  const [editing, setEditing] = useState<PilgrimRecord | null>(null);
  const [editFields, setEditFields] = useState({ nom: "", prenom: "", tel: "", transport: "bus" as "bus" | "bateau", groupe: "" });
  const [reason, setReason] = useState("");
  const [modalError, setModalError] = useState("");
  const [editError, setEditError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const selected = useMemo(
    () => (selectedCode ? scopedRecords.find((r) => r.code === selectedCode) || null : null),
    [scopedRecords, selectedCode],
  );

  const stats = useMemo(() => {
    const total = scopedRecords.length;
    const payPending = scopedRecords.filter((r) => r.dpay?.status === "pend").length;
    const waiting = scopedRecords.filter((r) => canonicalPilgrimStatus(r.statut) === "En attente").length;
    const validated = scopedRecords.filter((r) => canonicalPilgrimStatus(r.statut) === "Validée").length;
    const toFix = scopedRecords.filter((r) => canonicalPilgrimStatus(r.statut) === "À corriger").length;
    const rejected = scopedRecords.filter((r) => canonicalPilgrimStatus(r.statut) === "Rejetée").length;
    const confirmedAmount = scopedRecords
      .filter((r) => r.dpay?.status === "ok" || r.dpay?.status === "auto")
      .reduce((sum, r) => sum + (r.dpay?.amount || 0), 0);
    return { total, payPending, waiting, validated, toFix, rejected, confirmedAmount };
  }, [scopedRecords]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedRecords
      .filter((r) => {
        const statusLabel = canonicalPilgrimStatus(r.statut);
        if (quickFilter === "pay_pending" && r.dpay?.status !== "pend") return false;
        if (quickFilter !== "all" && quickFilter !== "pay_pending" && statusLabel !== quickFilter) return false;
        if (payFilter === "wave" && r.dpay?.mode !== "wave" && r.paiement !== "wave") return false;
        if (payFilter === "orange_money" && r.dpay?.mode !== "orange_money" && r.paiement !== "orange_money") return false;
        if (payFilter === "none" && r.dpay) return false;
        if (q && !`${r.nom} ${r.prenom} ${r.code} ${r.tel} ${r.dpay?.ref || ""}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .slice()
      .sort((a, b) => {
        const byNom = (a.nom || "").localeCompare(b.nom || "", "fr", { sensitivity: "base" });
        if (byNom !== 0) return byNom;
        return (a.prenom || "").localeCompare(b.prenom || "", "fr", { sensitivity: "base" });
      });
  }, [scopedRecords, search, quickFilter, payFilter]);

  function openDetail(r: PilgrimRecord) {
    setSelectedCode(r.code);
    setReason("");
    setModalError("");
  }

  function closeDetail() {
    setSelectedCode(null);
    setReason("");
    setModalError("");
  }

  function openEdit(r: PilgrimRecord) {
    setEditing(r);
    setEditFields({
      nom: r.nom,
      prenom: r.prenom,
      tel: r.tel,
      transport: r.pel === "POPENGUINE" ? r.transport : "bus",
      groupe: r.groupe || "",
    });
    setEditError("");
  }

  function resetFilters() {
    setSearch("");
    setQuickFilter("all");
    setPayFilter("all");
  }

  async function handlePaymentDecision(code: string, decision: "ok" | "rej") {
    if (!supabaseClient) return;
    if (decision === "rej" && reason.trim().length < 4) {
      setModalError("Indiquez le motif du rejet du paiement (min. 4 caractères).");
      return;
    }
    setBusy(true);
    setNotice(null);
    setModalError("");
    try {
      const { error } = await supabaseClient.rpc("review_payment_declaration", {
        p_code: code,
        p_decision: decision,
        p_reason: decision === "rej" ? reason.trim() : "",
      });
      if (error) throw error;
      await syncFromSupabase();
      setReason("");
      setNotice({
        kind: "ok",
        text: decision === "ok"
          ? "Paiement confirmé comme reçu. Vous pouvez maintenant valider l’inscription."
          : "Paiement rejeté et motif enregistré.",
      });
    } catch (err) {
      setModalError(getSupabaseErrorMessage(err, "Action sur le paiement impossible."));
    } finally {
      setBusy(false);
    }
  }

  async function handleStatusTransition(code: string, status: "valide" | "refuse" | "a_corriger") {
    if (!supabaseClient) return;
    if ((status === "refuse" || status === "a_corriger") && reason.trim().length < 5) {
      setModalError("Saisissez un motif clair (min. 5 caractères) avant de rejeter ou demander une correction.");
      return;
    }
    setBusy(true);
    setNotice(null);
    setModalError("");
    try {
      const { error } = await supabaseClient.rpc("transition_pilgrim_status", {
        p_code: code,
        p_status: status,
        p_motif: reason.trim(),
      });
      if (error) throw error;
      await syncFromSupabase();
      closeDetail();
      setNotice({
        kind: "ok",
        text: status === "valide"
          ? "Inscription validée avec succès."
          : status === "refuse"
            ? "Inscription rejetée."
            : "Demande de correction envoyée au pèlerin.",
      });
    } catch (err) {
      setModalError(getSupabaseErrorMessage(err, "Mise à jour du statut impossible."));
    } finally {
      setBusy(false);
    }
  }

  async function saveEdit(e: FormEvent) {
    e.preventDefault();
    if (!supabaseClient || !editing) return;
    setBusy(true);
    setNotice(null);
    setEditError("");
    try {
      const { error } = await supabaseClient.rpc("update_pilgrim_by_ceb", {
        p_code: editing.code,
        p_fields: {
          ...editFields,
          transport: editing.pel === "POPENGUINE" ? editFields.transport : "bus",
        },
      });
      if (error) throw error;
      await syncFromSupabase();
      setEditing(null);
      setNotice({ kind: "ok", text: "Informations du pèlerin mises à jour." });
    } catch (err) {
      setEditError(getSupabaseErrorMessage(err, "Modification impossible."));
    } finally {
      setBusy(false);
    }
  }

  const hasFilters = Boolean(search.trim() || quickFilter !== "all" || payFilter !== "all");
  const filterTabs: Array<{ id: typeof quickFilter; label: string; count: number }> = [
    { id: "all", label: "Tous", count: stats.total },
    { id: "pay_pending", label: "Paiements à vérifier", count: stats.payPending },
    { id: "En attente", label: "En attente", count: stats.waiting },
    { id: "Validée", label: "Validées", count: stats.validated },
    { id: "À corriger", label: "À corriger", count: stats.toFix },
    { id: "Rejetée", label: "Rejetées", count: stats.rejected },
  ];

  return (
    <div className="react-page react-content">
      <div className="react-page-title react-resp-header">
        <div>
          <span className="react-eyebrow">GESTION DES PÈLERINS · {cebLabel}</span>
          <h1>Pèlerins et paiements</h1>
          <p className="mu">Contrôlez les paiements Wave / Orange Money reçus puis validez les inscriptions de votre communauté.</p>
        </div>
        <div className="react-row-actions">
          <Link className="btn sec sm" to="/responsable/exports">Exporter la liste</Link>
        </div>
      </div>

      <CampaignFilterBar
        label="Campagne affichée"
        value={campaignScope.effectiveSelectValue}
        onChange={campaignScope.setSelectedCampaignKey}
        onResetToOpen={() => campaignScope.setSelectedCampaignKey("auto")}
        selectedCampaignKey={campaignScope.selectedCampaignKey}
        openCampaigns={campaignScope.openCampaigns}
        archivedCampaigns={campaignScope.archivedCampaigns}
        activeCampaignView={campaignScope.activeCampaignView}
        totalRecordsCount={cebRecords.length}
        isNoOpenMode={campaignScope.isNoOpenMode}
      />

      {notice && <div className={`react-notice ${notice.kind}`}>{notice.text}</div>}

      <div className="react-resp-kpis">
        <div className="react-kpi">
          <span>Total pèlerins</span>
          <b>{stats.total}</b>
        </div>
        <div className={`react-kpi${stats.payPending > 0 ? " react-kpi--attention" : ""}`}>
          <span>Paiements à vérifier</span>
          <b>{stats.payPending}</b>
        </div>
        <div className="react-kpi">
          <span>Inscriptions validées</span>
          <b>{stats.validated}</b>
        </div>
        <div className="react-kpi">
          <span>Montant confirmé</span>
          <b className="react-kpi-money">{formatMoney(stats.confirmedAmount)}</b>
        </div>
      </div>

      <section className="react-card react-resp-panel">
        <div className="react-resp-tabs" role="tablist" aria-label="Filtrer par état">
          {filterTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={quickFilter === tab.id}
              className={`react-resp-tab${quickFilter === tab.id ? " active" : ""}${tab.id === "pay_pending" && tab.count > 0 ? " alert" : ""}`}
              onClick={() => setQuickFilter(tab.id)}
            >
              <span>{tab.label}</span>
              <b>{tab.count}</b>
            </button>
          ))}
        </div>

        <div className="react-resp-toolbar">
          <input
            className="react-resp-search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher par nom, prénom, code, téléphone ou référence…"
          />
          <select value={payFilter} onChange={(e) => setPayFilter(e.target.value as typeof payFilter)} aria-label="Filtrer par mode de paiement">
            <option value="all">Tous les paiements</option>
            <option value="wave">Wave</option>
            <option value="orange_money">Orange Money</option>
            <option value="none">Sans déclaration</option>
          </select>
          {hasFilters && (
            <button type="button" className="btn sm sec" onClick={resetFilters}>Réinitialiser</button>
          )}
        </div>

        <div className="react-resp-meta">
          <span><b>{filtered.length}</b> dossier(s) affiché(s) sur {cebRecords.length}</span>
          <span className="mu">Tri alphabétique par nom</span>
        </div>

        {filtered.length > 0 ? (
          <div className="react-resp-table-wrap">
            <table className="react-resp-table">
              <thead>
                <tr>
                  <th>Pèlerin</th>
                  <th>Contact & transport</th>
                  <th>Paiement</th>
                  <th>Statut</th>
                  <th className="align-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((r) => {
                  const statusLabel = canonicalPilgrimStatus(r.statut);
                  const payInfo = paymentStatusInfo(r);
                  const registeredDate = r.at && !Number.isNaN(new Date(r.at).getTime())
                    ? new Date(r.at).toLocaleDateString("fr-FR")
                    : "—";
                  return (
                    <tr key={r.code}>
                      <td data-label="Pèlerin">
                        <div className="react-resp-person">
                          <b>{(r.nom || "").toUpperCase()} {r.prenom}</b>
                          <small>{r.code} · {registeredDate}</small>
                        </div>
                      </td>
                      <td data-label="Contact & transport">
                        <div className="react-resp-person">
                          <span>{formatPhone(r.tel)}</span>
                          <small>{r.transport === "bateau" ? "Bateau" : "Bus"}{r.groupe ? ` · ${r.groupe}` : ""}</small>
                        </div>
                      </td>
                      <td data-label="Paiement">
                        <div className="react-resp-paycell">
                          <div className="react-resp-paytop">
                            <span className="react-resp-paymode">{paymentModeText(r)}</span>
                            <span className={`react-pill react-pill--${payInfo.tone}`}>{payInfo.label}</span>
                          </div>
                          {r.dpay ? (
                            <small>{formatMoney(r.dpay.amount)} · Réf. {r.dpay.ref}</small>
                          ) : (
                            <small>Aucune référence transmise</small>
                          )}
                        </div>
                      </td>
                      <td data-label="Statut">
                        <span className={`react-pill react-pill--${statusTone(statusLabel)}`}>{statusLabel}</span>
                      </td>
                      <td data-label="Actions" className="align-right">
                        <div className="react-resp-row-actions">
                          <button className={`btn sm${r.dpay?.status === "pend" ? "" : " sec"}`} type="button" onClick={() => openDetail(r)}>
                            {r.dpay?.status === "pend" ? "Vérifier" : "Gérer"}
                          </button>
                          <button className="btn sm sec" type="button" onClick={() => openEdit(r)}>Modifier</button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="react-resp-empty">
            <b>Aucun dossier trouvé</b>
            <p className="mu">
              {hasFilters
                ? "Essayez de modifier vos filtres ou votre recherche."
                : "Aucun pèlerin n’est encore inscrit dans votre CEB."}
            </p>
            {hasFilters && (
              <button type="button" className="btn sm sec" onClick={resetFilters}>Effacer les filtres</button>
            )}
          </div>
        )}
      </section>

      {selected && (
        <RespModalCard
          eyebrow={`DOSSIER · ${selected.code}`}
          title={`${(selected.nom || "").toUpperCase()} ${selected.prenom}`}
          variant={statusTone(canonicalPilgrimStatus(selected.statut)) === "ok" ? "ok" : statusTone(canonicalPilgrimStatus(selected.statut)) === "ko" ? "danger" : "primary"}
          busy={busy}
          wide
          onClose={closeDetail}
        >
          <div className="react-resp-modal-badges">
            <span className={`react-pill react-pill--${statusTone(canonicalPilgrimStatus(selected.statut))}`}>
              Inscription : {canonicalPilgrimStatus(selected.statut)}
            </span>
            <span className={`react-pill react-pill--${paymentStatusInfo(selected).tone}`}>
              Paiement : {paymentStatusInfo(selected).label}
            </span>
          </div>

          <div className="react-resp-modal-grid">
            <div className="react-modal-summary">
              <span className="react-resp-box-title">Informations du pèlerin</span>
              <div><span>Téléphone</span><b>{formatPhone(selected.tel)}</b></div>
              <div><span>Naissance</span><b>{selected.dob || "—"}</b></div>
              <div><span>Transport</span><b>{selected.transport === "bateau" ? "Bateau" : "Bus"}</b></div>
              <div><span>Pièce d’identité</span><b>{[selected.piece, selected.piecen].filter(Boolean).join(" ") || "—"}</b></div>
              <div><span>Urgence</span><b>{selected.cu || "—"}{selected.cutel ? ` (${formatPhone(selected.cutel)})` : ""}</b></div>
            </div>

            <div className="react-modal-summary">
              <span className="react-resp-box-title">Déclaration de paiement</span>
              <div><span>Mode</span><b>{paymentModeText(selected)}</b></div>
              {selected.dpay ? (
                <>
                  <div><span>Montant</span><b>{formatMoney(selected.dpay.amount)}</b></div>
                  <div><span>Référence</span><b>{selected.dpay.ref}</b></div>
                  <div><span>N° payeur</span><b>{selected.dpay.payer ? formatPhone(selected.dpay.payer) : formatPhone(selected.tel)}</b></div>
                  {selected.dpay.reason && (
                    <div><span>Motif rejet</span><b style={{ color: "var(--ko)" }}>{selected.dpay.reason}</b></div>
                  )}
                </>
              ) : (
                <p className="mu" style={{ margin: 0 }}>Aucune déclaration de paiement enregistrée.</p>
              )}
              {selected.dpay && selected.dpay.status === "pend" && (
                <div className="react-resp-pay-actions">
                  <button type="button" className="btn sm" disabled={busy} onClick={() => void handlePaymentDecision(selected.code, "ok")}>
                    {busy ? "Traitement…" : "Confirmer paiement reçu"}
                  </button>
                  <button type="button" className="btn sm danger" disabled={busy} onClick={() => void handlePaymentDecision(selected.code, "rej")}>
                    Rejeter le paiement
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="react-form">
            <label>
              Motif / note (requis pour rejet ou demande de correction)
              <textarea
                rows={2}
                value={reason}
                onChange={(e) => { setReason(e.target.value); setModalError(""); }}
                placeholder="Ex. : Référence Wave introuvable ou photo d’identité illisible"
              />
            </label>
            {modalError && <p className="react-field-error" role="alert">{modalError}</p>}
            <div className="react-modal-actions react-resp-decision-bar">
              <button type="button" className="btn" disabled={busy} onClick={() => void handleStatusTransition(selected.code, "valide")}>
                {busy ? "Validation…" : "Valider l’inscription"}
              </button>
              <button type="button" className="btn sec" disabled={busy} onClick={() => void handleStatusTransition(selected.code, "a_corriger")}>
                Demander une correction
              </button>
              <button type="button" className="btn danger" disabled={busy} onClick={() => void handleStatusTransition(selected.code, "refuse")}>
                Rejeter
              </button>
              <button type="button" className="btn sec" disabled={busy} onClick={closeDetail}>Fermer</button>
            </div>
          </div>
        </RespModalCard>
      )}

      {editing && (
        <RespModalCard
          eyebrow={`MODIFICATION · ${editing.code}`}
          title="Modifier le dossier"
          variant="primary"
          busy={busy}
          onClose={() => { setEditing(null); setEditError(""); }}
        >
          <form className="react-form" onSubmit={(e) => void saveEdit(e)}>
            <div className="react-form-row">
              <label>Prénom *<input required value={editFields.prenom} onChange={(e) => setEditFields({ ...editFields, prenom: e.target.value })} /></label>
              <label>Nom *<input required value={editFields.nom} onChange={(e) => setEditFields({ ...editFields, nom: e.target.value })} /></label>
            </div>
            <label>Téléphone *<input required value={editFields.tel} onChange={(e) => setEditFields({ ...editFields, tel: e.target.value })} /></label>
            <div className="react-form-row">
              {editing.pel === "POPENGUINE" ? (
                <label>Transport
                  <select value={editFields.transport} onChange={(e) => setEditFields({ ...editFields, transport: e.target.value as "bus" | "bateau" })}>
                    <option value="bus">Bus</option>
                    <option value="bateau">Bateau</option>
                  </select>
                </label>
              ) : (
                <label>Transport
                  <input disabled value="Bus (imposé)" />
                </label>
              )}
              <label>Groupe<input value={editFields.groupe} onChange={(e) => setEditFields({ ...editFields, groupe: e.target.value })} placeholder="Optionnel" /></label>
            </div>
            {editError && <p className="react-field-error" role="alert">{editError}</p>}
            <div className="react-modal-actions">
              <button className="btn sec" type="button" disabled={busy} onClick={() => { setEditing(null); setEditError(""); }}>Annuler</button>
              <button className="btn" type="submit" disabled={busy}>{busy ? "Enregistrement…" : "Enregistrer"}</button>
            </div>
          </form>
        </RespModalCard>
      )}
    </div>
  );
}

export function ResponsableExportsPage() {
  const { campaigns, activeCampaign } = useApp();
  const { cebRecords, cebLabel } = useMyCebRecords();
  const campaignScope = useCampaignScope(cebRecords, campaigns, activeCampaign);
  const { scopedRecords } = campaignScope;
  const [statusFilter, setStatusFilter] = useState("");
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const filtered = useMemo(() => {
    return scopedRecords.filter((r) => !statusFilter || canonicalPilgrimStatus(r.statut) === statusFilter);
  }, [scopedRecords, statusFilter]);

  async function doExcel() {
    if (!filtered.length) return setNotice({ kind: "error", text: "Aucun pèlerin à exporter." });
    await exportPilgrimsExcel(filtered, `pelerins-${cebLabel.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`, cebLabel);
    setNotice({ kind: "ok", text: `Fichier Excel (.xlsx) généré pour ${filtered.length} pèlerin(s) de ${cebLabel}.` });
  }

  async function doPdf() {
    if (!filtered.length) return setNotice({ kind: "error", text: "Aucun pèlerin à exporter." });
    await exportPilgrimsPdf(filtered, `Liste des pèlerins — ${cebLabel}`, `pelerins-${cebLabel.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`);
    setNotice({ kind: "ok", text: `Fichier PDF généré pour ${filtered.length} pèlerin(s) de ${cebLabel}.` });
  }

  function doCsv() {
    if (!filtered.length) return setNotice({ kind: "error", text: "Aucun pèlerin à exporter." });
    exportPilgrimsCsv(filtered, `pelerins-${cebLabel.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`);
    setNotice({ kind: "ok", text: `Fichier CSV généré pour ${filtered.length} pèlerin(s) de ${cebLabel}.` });
  }

  return (
    <div className="react-page react-content">
      <div className="react-page-title">
        <span className="react-eyebrow">EXPORTS · {cebLabel}</span>
        <h1>Télécharger la liste des pèlerins</h1>
        <p className="mu">Seuls les pèlerins inscrits dans votre CEB sont inclus dans ces documents.</p>
      </div>
      <CampaignFilterBar
        label="Campagne à exporter"
        value={campaignScope.effectiveSelectValue}
        onChange={campaignScope.setSelectedCampaignKey}
        onResetToOpen={() => campaignScope.setSelectedCampaignKey("auto")}
        selectedCampaignKey={campaignScope.selectedCampaignKey}
        openCampaigns={campaignScope.openCampaigns}
        archivedCampaigns={campaignScope.archivedCampaigns}
        activeCampaignView={campaignScope.activeCampaignView}
        totalRecordsCount={cebRecords.length}
        isNoOpenMode={campaignScope.isNoOpenMode}
      />
      <section className="react-card react-narrow-card">
        {notice && <div className={`react-notice ${notice.kind}`}>{notice.text}</div>}
        <label>Filtrer par statut
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">Toutes les inscriptions ({scopedRecords.length})</option>
            <option value="Validée">Validées uniquement</option>
            <option value="En attente">En attente uniquement</option>
            <option value="Rejetée">Rejetées uniquement</option>
          </select>
        </label>
        <p className="mu" style={{ margin: "0.75rem 0" }}><b>{filtered.length}</b> pèlerin(s) prêt(s) à être exporté(s).</p>
        <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
          <button className="btn" type="button" onClick={() => void doExcel()}>Télécharger Excel (.xlsx)</button>
          <button className="btn sec" type="button" onClick={() => void doPdf()}>Télécharger PDF</button>
          <button className="btn sec" type="button" onClick={doCsv}>Télécharger CSV</button>
        </div>
      </section>
    </div>
  );
}
