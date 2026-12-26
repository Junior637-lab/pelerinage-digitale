import { useEffect, useMemo, useState, type FormEvent } from "react";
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
      setNotice({ kind: "error", text: err instanceof Error ? err.message : "Vérification impossible." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="react-page react-content">
      <div className="react-page-title">
        <span className="react-eyebrow">ESPACE RESPONSABLE DE CEB</span>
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
  const { campaigns } = useApp();
  const { cebRecords, cebLabel } = useMyCebRecords();

  const stats = useMemo(() => {
    const total = cebRecords.length;
    const pending = cebRecords.filter((r) => ["en_attente", "soumis", "a_corriger", "verifie_ceb"].includes(r.statut)).length;
    const validated = cebRecords.filter((r) => r.statut === "valide" || r.statut === "validee").length;
    const rejected = cebRecords.filter((r) => r.statut === "refuse" || r.statut === "annule" || r.statut === "annulee").length;
    const paidConfirmed = cebRecords.filter((r) => r.dpay?.status === "ok").length;
    const paidPending = cebRecords.filter((r) => r.dpay?.status === "pend").length;
    const totalPaidAmount = cebRecords
      .filter((r) => r.dpay?.status === "ok")
      .reduce((sum, r) => sum + (r.dpay?.amount || 0), 0);
    return { total, pending, validated, rejected, paidConfirmed, paidPending, totalPaidAmount };
  }, [cebRecords]);

  return (
    <div className="react-page react-content">
      <div className="react-page-title">
        <span className="react-eyebrow">TABLEAU DE BORD RESPONSABLE DE CEB</span>
        <h1>{cebLabel}</h1>
        <p className="mu">Gestion exclusive des pèlerins et paiements Wave / Orange Money de votre communauté.</p>
      </div>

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

export function ResponsablePilgrimsPage() {
  const { syncFromSupabase } = useApp();
  const { cebRecords, cebLabel } = useMyCebRecords();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [selected, setSelected] = useState<PilgrimRecord | null>(null);
  const [editing, setEditing] = useState<PilgrimRecord | null>(null);
  const [editFields, setEditFields] = useState({ nom: "", prenom: "", tel: "", transport: "bus" as "bus" | "bateau", groupe: "" });
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return cebRecords.filter((r) => {
      if (statusFilter && canonicalPilgrimStatus(r.statut) !== statusFilter) return false;
      if (q && !`${r.nom} ${r.prenom} ${r.code} ${r.tel}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [cebRecords, search, statusFilter]);

  async function handlePaymentDecision(code: string, decision: "ok" | "rej") {
    if (!supabaseClient) return;
    if (decision === "rej" && reason.trim().length < 4) {
      setNotice({ kind: "error", text: "Indiquez le motif du rejet du paiement (min. 4 caractères)." });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const { error } = await supabaseClient.rpc("review_payment_declaration", {
        p_code: code,
        p_decision: decision,
        p_reason: decision === "rej" ? reason.trim() : "",
      });
      if (error) throw error;
      await syncFromSupabase();
      setReason("");
      setNotice({ kind: "ok", text: decision === "ok" ? "Paiement Wave/OM confirmé comme reçu. Vous pouvez maintenant valider l’inscription." : "Paiement rejeté." });
    } catch (err) {
      setNotice({ kind: "error", text: getSupabaseErrorMessage(err, "Action sur le paiement impossible.") });
    } finally {
      setBusy(false);
    }
  }

  async function handleStatusTransition(code: string, status: "valide" | "refuse" | "a_corriger") {
    if (!supabaseClient) return;
    if ((status === "refuse" || status === "a_corriger") && reason.trim().length < 5) {
      setNotice({ kind: "error", text: "Saisissez un motif clair (min. 5 caractères) avant de rejeter ou demander une correction." });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const { error } = await supabaseClient.rpc("transition_pilgrim_status", {
        p_code: code,
        p_status: status,
        p_motif: reason.trim(),
      });
      if (error) throw error;
      await syncFromSupabase();
      setReason("");
      setSelected(null);
      setNotice({
        kind: "ok",
        text: status === "valide" ? "Inscription validée avec succès." : status === "refuse" ? "Inscription rejetée." : "Demande de correction envoyée au pèlerin.",
      });
    } catch (err) {
      setNotice({ kind: "error", text: getSupabaseErrorMessage(err, "Mise à jour du statut impossible.") });
    } finally {
      setBusy(false);
    }
  }

  async function saveEdit(e: FormEvent) {
    e.preventDefault();
    if (!supabaseClient || !editing) return;
    setBusy(true);
    setNotice(null);
    try {
      const { error } = await supabaseClient.rpc("update_pilgrim_by_ceb", {
        p_code: editing.code,
        p_fields: editFields,
      });
      if (error) throw error;
      await syncFromSupabase();
      setEditing(null);
      setNotice({ kind: "ok", text: "Informations du pèlerin mises à jour." });
    } catch (err) {
      setNotice({ kind: "error", text: err instanceof Error ? err.message : "Modification impossible." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="react-page react-content">
      <div className="react-page-title">
        <span className="react-eyebrow">GESTION DES PÈLERINS · {cebLabel}</span>
        <h1>Pèlerins inscrits dans ma CEB</h1>
        <p className="mu">Vérifiez les paiements Wave / Orange Money reçus puis validez les inscriptions de votre communauté.</p>
      </div>

      {notice && <div className={`react-notice ${notice.kind}`}>{notice.text}</div>}

      <section className="react-card">
        <div className="react-form-row">
          <label>Rechercher (nom, prénom, code, tél.)
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Rechercher un pèlerin…" />
          </label>
          <label>Filtrer par statut
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">Tous les statuts</option>
              <option value="En attente">En attente</option>
              <option value="À corriger">À corriger</option>
              <option value="Validée">Validée</option>
              <option value="Rejetée">Rejetée</option>
              <option value="Annulée">Annulée</option>
            </select>
          </label>
        </div>

        <div className="react-list" style={{ marginTop: "1rem" }}>
          {filtered.map((r) => (
            <div className="react-admin-row" key={r.code} style={{ flexWrap: "wrap", gap: "0.75rem" }}>
              <div>
                <b>{r.prenom} {r.nom}</b> <span className="mu">({r.code})</span>
                <p className="mu">Tél : {formatPhone(r.tel)} · {r.transport} · Inscrit le {new Date(r.at).toLocaleDateString("fr-FR")}</p>
                <p className="mu">
                  Paiement : {r.dpay ? `${r.dpay.mode === "wave" ? "Wave" : "Orange Money"} · Réf ${r.dpay.ref} · ${formatMoney(r.dpay.amount)} · ` : "Non déclaré"}
                  {r.dpay && <b>{r.dpay.status === "ok" ? "Reçu/Confirmé" : r.dpay.status === "rej" ? "Rejeté" : "En attente de confirmation"}</b>}
                </p>
              </div>
              <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
                <span className="react-badge">{canonicalPilgrimStatus(r.statut)}</span>
                <button className="btn sm sec" type="button" onClick={() => setSelected(r)}>Détails & Validation</button>
                <button className="btn sm sec" type="button" onClick={() => {
                  setEditing(r);
                  setEditFields({ nom: r.nom, prenom: r.prenom, tel: r.tel, transport: r.transport, groupe: r.groupe || "" });
                }}>Modifier</button>
              </div>
            </div>
          ))}
          {!filtered.length && <p className="mu">Aucun pèlerin trouvé dans votre CEB.</p>}
        </div>
      </section>

      {selected && (
        <section className="react-card">
          <h2>Dossier : {selected.prenom} {selected.nom} ({selected.code})</h2>
          <div className="react-grid-2">
            <div>
              <p><b>Date de naissance :</b> {selected.dob}</p>
              <p><b>Téléphone :</b> {formatPhone(selected.tel)}</p>
              <p><b>Pièce d’identité :</b> {[selected.piece, selected.piecen].filter(Boolean).join(" ") || "—"}</p>
              <p><b>Contact urgence :</b> {selected.cu || "—"} {selected.cutel ? `(${formatPhone(selected.cutel)})` : ""}</p>
            </div>
            <div>
              <p><b>Statut inscription :</b> {canonicalPilgrimStatus(selected.statut)}</p>
              <p><b>Paiement déclaré :</b> {selected.dpay ? `${selected.dpay.mode === "wave" ? "Wave" : "Orange Money"} · ${selected.dpay.ref} · ${formatMoney(selected.dpay.amount)}` : "Aucun"}</p>
              {selected.dpay && selected.dpay.status === "pend" && (
                <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.5rem", flexWrap: "wrap" }}>
                  <button className="btn sm" disabled={busy} onClick={() => void handlePaymentDecision(selected.code, "ok")}>
                    Confirmer paiement reçu
                  </button>
                  <button className="btn sm sec" disabled={busy} onClick={() => void handlePaymentDecision(selected.code, "rej")}>
                    Rejeter paiement
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="react-form" style={{ marginTop: "1rem" }}>
            <label>Motif / Note (requis en cas de rejet ou demande de correction)
              <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex : Référence Wave introuvable ou photo manquante" />
            </label>
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
              <button className="btn" disabled={busy} onClick={() => void handleStatusTransition(selected.code, "valide")}>
                Valider l’inscription
              </button>
              <button className="btn sec" disabled={busy} onClick={() => void handleStatusTransition(selected.code, "a_corriger")}>
                Demander une correction
              </button>
              <button className="btn sec" disabled={busy} onClick={() => void handleStatusTransition(selected.code, "refuse")}>
                Rejeter l’inscription
              </button>
              <button className="btn sec" type="button" onClick={() => setSelected(null)}>Fermer</button>
            </div>
          </div>
        </section>
      )}

      {editing && (
        <section className="react-card">
          <h2>Modifier les informations autorisées — {editing.code}</h2>
          <form className="react-form" onSubmit={(e) => void saveEdit(e)}>
            <div className="react-form-row">
              <label>Prénom<input required value={editFields.prenom} onChange={(e) => setEditFields({ ...editFields, prenom: e.target.value })} /></label>
              <label>Nom<input required value={editFields.nom} onChange={(e) => setEditFields({ ...editFields, nom: e.target.value })} /></label>
              <label>Téléphone<input required value={editFields.tel} onChange={(e) => setEditFields({ ...editFields, tel: e.target.value })} /></label>
            </div>
            <div className="react-form-row">
              <label>Transport
                <select value={editFields.transport} onChange={(e) => setEditFields({ ...editFields, transport: e.target.value as "bus" | "bateau" })}>
                  <option value="bus">Bus</option>
                  <option value="bateau">Bateau</option>
                </select>
              </label>
              <label>Groupe<input value={editFields.groupe} onChange={(e) => setEditFields({ ...editFields, groupe: e.target.value })} /></label>
            </div>
            <div style={{ display: "flex", gap: "0.5rem" }}>
              <button className="btn" disabled={busy}>Enregistrer</button>
              <button className="btn sec" type="button" onClick={() => setEditing(null)}>Annuler</button>
            </div>
          </form>
        </section>
      )}
    </div>
  );
}

export function ResponsableExportsPage() {
  const { cebRecords, cebLabel } = useMyCebRecords();
  const [statusFilter, setStatusFilter] = useState("");
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const filtered = useMemo(() => {
    return cebRecords.filter((r) => !statusFilter || canonicalPilgrimStatus(r.statut) === statusFilter);
  }, [cebRecords, statusFilter]);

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
      <section className="react-card react-narrow-card">
        {notice && <div className={`react-notice ${notice.kind}`}>{notice.text}</div>}
        <label>Filtrer par statut
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">Toutes les inscriptions ({cebRecords.length})</option>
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
