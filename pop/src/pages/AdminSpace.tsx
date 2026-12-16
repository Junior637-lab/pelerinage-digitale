import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useApp } from "../AppContext";
import {
  PARISHES,
  PILGRIMAGES,
  formatMoney,
  formatPhone,
  type CampaignStatus,
  type CebRecord,
  type PilgrimRecord,
  type PilgrimageCampaign,
  type PilgrimageKey,
  type ResponsableRequest,
} from "../domain";
import { supabaseClient } from "../supabaseClient";
import {
  canonicalPilgrimStatus,
  exportPilgrimsCsv,
  exportPilgrimsExcel,
  exportPilgrimsPdf,
} from "./exportUtils";

export function AdminDashboardPage() {
  const { records, campaigns, syncFromSupabase, reloadCampaigns } = useApp();
  const [counts, setCounts] = useState({ responsables: 0, cebs: 0, pendingRequests: 0 });
  const [cebs, setCebs] = useState<CebRecord[]>([]);
  const [recentEvents, setRecentEvents] = useState<Array<{ id: number; action: string; entity_type: string; entity_id: string; created_at: string }>>([]);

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

  const stats = useMemo(() => {
    const total = records.length;
    const pending = records.filter((r) => ["en_attente", "soumis", "a_corriger", "verifie_ceb"].includes(r.statut)).length;
    const validated = records.filter((r) => r.statut === "valide" || r.statut === "validee").length;
    const rejected = records.filter((r) => r.statut === "refuse" || r.statut === "annule" || r.statut === "annulee").length;
    const byCeb = cebs
      .map((c) => ({
        id: c.id,
        nom: c.nom,
        count: records.filter((r) => r.cebId === c.id).length,
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);
    const byDayMap = new Map<string, number>();
    records.forEach((r) => {
      const day = r.at.slice(0, 10);
      byDayMap.set(day, (byDayMap.get(day) || 0) + 1);
    });
    const evolution = Array.from(byDayMap.entries()).sort((a, b) => a[0].localeCompare(b[0])).slice(-7);
    return { total, pending, validated, rejected, byCeb, evolution };
  }, [records, cebs]);

  const maxCeb = Math.max(1, ...stats.byCeb.map((c) => c.count));
  const maxDay = Math.max(1, ...stats.evolution.map((d) => d[1]));
  const openCampaigns = campaigns.filter((c) => c.status === "ouvert");

  return (
    <div className="react-page react-content">
      <div className="react-page-title">
        <span className="react-eyebrow">ESPACE ADMINISTRATEUR</span>
        <h1>Tableau de bord global</h1>
        <p className="mu">Supervision complète des pèlerins, CEB, responsables, campagnes et paiements Wave / Orange Money.</p>
      </div>

      <div className="react-kpi-grid">
        <div className="react-kpi"><span>Total inscriptions</span><b>{stats.total}</b></div>
        <div className="react-kpi"><span>En attente</span><b>{stats.pending}</b></div>
        <div className="react-kpi"><span>Validées</span><b>{stats.validated}</b></div>
        <div className="react-kpi"><span>Rejetées / Annulées</span><b>{stats.rejected}</b></div>
        <div className="react-kpi"><span>Responsables CEB actifs</span><b>{counts.responsables}</b></div>
        <div className="react-kpi"><span>Demandes en attente</span><b>{counts.pendingRequests}</b></div>
        <div className="react-kpi"><span>CEB enregistrées</span><b>{counts.cebs}</b></div>
        <div className="react-kpi"><span>Campagnes ouvertes</span><b>{openCampaigns.length}</b></div>
      </div>

      <div className="react-grid-2">
        <section className="react-card">
          <h2>Statistiques par CEB (Top 8)</h2>
          {stats.byCeb.length === 0 ? <p className="mu">Aucune donnée CEB.</p> : (
            <div className="react-list">
              {stats.byCeb.map((item) => (
                <div key={item.id} style={{ marginBottom: "0.5rem" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.9rem" }}>
                    <span>{item.nom}</span><b>{item.count}</b>
                  </div>
                  <div style={{ height: 8, background: "#e5e7eb", borderRadius: 999, overflow: "hidden", marginTop: 4 }}>
                    <div style={{ width: `${(item.count / maxCeb) * 100}%`, height: "100%", background: "#1d4f9f" }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="react-card">
          <h2>Évolution des inscriptions (7 derniers jours actifs)</h2>
          {stats.evolution.length === 0 ? <p className="mu">Aucune inscription récente.</p> : (
            <div className="react-list">
              {stats.evolution.map(([day, count]) => (
                <div key={day} style={{ marginBottom: "0.5rem" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.9rem" }}>
                    <span>{day}</span><b>{count}</b>
                  </div>
                  <div style={{ height: 8, background: "#e5e7eb", borderRadius: 999, overflow: "hidden", marginTop: 4 }}>
                    <div style={{ width: `${(count / maxDay) * 100}%`, height: "100%", background: "#0f766e" }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <div className="react-grid-2">
        <section className="react-card">
          <h2>Actions d’administration</h2>
          <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
            <Link className="btn" to="/admin/campagnes">Gérer les campagnes</Link>
            <Link className="btn sec" to="/admin/responsables">Demandes & clés responsables</Link>
            <Link className="btn sec" to="/admin/cebs">Gérer les CEB</Link>
            <Link className="btn sec" to="/admin/pelerins">Tous les pèlerins & exports</Link>
          </div>
        </section>

        <section className="react-card">
          <h2>Activité récente</h2>
          {recentEvents.length === 0 ? <p className="mu">Aucun événement récent.</p> : (
            <div className="react-list">
              {recentEvents.map((ev) => (
                <div className="react-admin-row" key={ev.id}>
                  <div><b>{ev.action}</b> <span className="mu">({ev.entity_type} #{ev.entity_id})</span></div>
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
      if (error) {
        let serverMsg = "";
        try {
          if (typeof error === "object" && error !== null && "context" in error && error.context instanceof Response) {
            const body = await error.context.clone().json();
            if (body && typeof body.error === "string") serverMsg = body.error;
          }
        } catch { /* ignore */ }
        throw new Error(serverMsg || (error && typeof error === "object" && "message" in error ? String((error as { message: unknown }).message) : "Opération impossible."));
      }
      await reloadCampaigns();
      setNotice({ kind: "ok", text: `Campagne « ${title} » créée avec le statut ${status}.` });
    } catch (err) {
      setNotice({ kind: "error", text: err instanceof Error ? err.message : "Création impossible." });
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
      if (error) {
        let serverMsg = "";
        try {
          if (typeof error === "object" && error !== null && "context" in error && error.context instanceof Response) {
            const body = await error.context.clone().json();
            if (body && typeof body.error === "string") serverMsg = body.error;
          }
        } catch { /* ignore */ }
        throw new Error(serverMsg || (error && typeof error === "object" && "message" in error ? String((error as { message: unknown }).message) : "Opération impossible."));
      }
      await reloadCampaigns();
      setNotice({ kind: "ok", text: `Campagne « ${campaign.title} » passée au statut : ${nextStatus}.` });
    } catch (err) {
      setNotice({ kind: "error", text: err instanceof Error ? err.message : "Mise à jour impossible." });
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
          <div className="react-form-row">
            <label>Pèlerinage
              <select value={pel} onChange={(e) => setPel(e.target.value as PilgrimageKey)}>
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
          <div className="react-form-row">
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
                <div>
                  <b>{c.title}</b> <span className="mu">({PILGRIMAGES[c.pel]?.shortName} {c.edition_year})</span>
                  <p className="mu">Participation : {formatMoney(total)} · {c.important_dates || "Dates non précisées"}</p>
                </div>
                <div style={{ display: "flex", gap: "0.4rem", alignItems: "center", flexWrap: "wrap" }}>
                  <span className="react-badge">{c.status.toUpperCase()}</span>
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
    </div>
  );
}

export function AdminResponsablesPage() {
  const { listStaffProfiles, updateStaffProfile } = useApp();
  const [profiles, setProfiles] = useState<Awaited<ReturnType<typeof listStaffProfiles>>>([]);
  const [requests, setRequests] = useState<ResponsableRequest[]>([]);
  const [cebs, setCebs] = useState<CebRecord[]>([]);
  const [invitations, setInvitations] = useState<Array<{
    id: string;
    ceb_id: number;
    target_email: string | null;
    target_user_id: string | null;
    assignment_role: string;
    max_uses: number;
    use_count: number;
    expires_at: string;
    revoked_at: string | null;
    created_at: string;
  }>>([]);
  const [cebChoiceByReq, setCebChoiceByReq] = useState<Record<number, string>>({});
  const [generatedKey, setGeneratedKey] = useState<{ code: string; email: string; expiresAt: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  async function loadAll() {
    if (!supabaseClient) return;
    const [profList, reqRes, cebRes, invRes] = await Promise.all([
      listStaffProfiles(),
      supabaseClient.from("ceb_responsable_requests").select("*").order("created_at", { ascending: false }),
      supabaseClient.from("ceb").select("id,parish_id,nom,is_active").order("nom"),
      supabaseClient.from("ceb_invitations").select("*").order("created_at", { ascending: false }),
    ]);
    setProfiles(profList);
    setRequests((reqRes.data || []) as ResponsableRequest[]);
    setCebs((cebRes.data || []) as CebRecord[]);
    setInvitations((invRes.data || []) as typeof invitations);
  }

  useEffect(() => {
    void loadAll().catch((err) => setNotice({ kind: "error", text: err instanceof Error ? err.message : "Chargement impossible." }));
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
      setNotice({ kind: "ok", text: "Compte Responsable de CEB approuvé et activé directement !" });
    } catch (err) {
      setNotice({ kind: "error", text: err && typeof err === "object" && "message" in err ? String((err as { message: unknown }).message) : "Approbation impossible." });
    } finally {
      setBusy(false);
    }
  }

  async function rejectRequest(req: ResponsableRequest) {
    if (!supabaseClient) return;
    const reason = window.prompt("Motif du rejet de la demande (min. 4 caractères) :");
    if (!reason || reason.trim().length < 4) return;
    setBusy(true);
    setNotice(null);
    try {
      const { error } = await supabaseClient.rpc("review_responsable_request", {
        p_request_id: req.id,
        p_decision: "rejected",
        p_ceb_id: null,
        p_reason: reason.trim(),
      });
      if (error) {
        let serverMsg = "";
        try {
          if (typeof error === "object" && error !== null && "context" in error && error.context instanceof Response) {
            const body = await error.context.clone().json();
            if (body && typeof body.error === "string") serverMsg = body.error;
          }
        } catch { /* ignore */ }
        throw new Error(serverMsg || (error && typeof error === "object" && "message" in error ? String((error as { message: unknown }).message) : "Opération impossible."));
      }
      await loadAll();
      setNotice({ kind: "ok", text: "Demande rejetée." });
    } catch (err) {
      setNotice({ kind: "error", text: err instanceof Error ? err.message : "Rejet impossible." });
    } finally {
      setBusy(false);
    }
  }

  async function renewKey(inv: typeof invitations[number]) {
    if (!supabaseClient) return;
    setBusy(true);
    setNotice(null);
    setGeneratedKey(null);
    try {
      const { data, error } = await supabaseClient.functions.invoke("ceb-invitation", {
        body: {
          action: "renew",
          invitation_id: inv.id,
          ceb_id: inv.ceb_id,
          assignment_role: inv.assignment_role,
          max_uses: 1,
          expires_in_days: 7,
          target_email: inv.target_email,
          target_user_id: inv.target_user_id,
        },
      });
      if (error) {
        let serverMsg = "";
        try {
          if (typeof error === "object" && error !== null && "context" in error && error.context instanceof Response) {
            const body = await error.context.clone().json();
            if (body && typeof body.error === "string") serverMsg = body.error;
          }
        } catch { /* ignore */ }
        throw new Error(serverMsg || (error && typeof error === "object" && "message" in error ? String((error as { message: unknown }).message) : "Opération impossible."));
      }
      if (!data?.code) throw new Error("Nouvelle clé non retournée.");
      setGeneratedKey({
        code: data.code,
        email: inv.target_email || "Responsable",
        expiresAt: data.expires_at,
      });
      await loadAll();
      setNotice({ kind: "ok", text: "Ancienne clé révoquée et nouvelle clé générée." });
    } catch (err) {
      setNotice({ kind: "error", text: err instanceof Error ? err.message : "Renouvellement impossible." });
    } finally {
      setBusy(false);
    }
  }

  async function revokeKey(id: string) {
    if (!supabaseClient || !window.confirm("Révoquer cette clé d’accès ?")) return;
    setBusy(true);
    try {
      const { error } = await supabaseClient.rpc("revoke_ceb_invitation", { p_invitation_id: id });
      if (error) {
        let serverMsg = "";
        try {
          if (typeof error === "object" && error !== null && "context" in error && error.context instanceof Response) {
            const body = await error.context.clone().json();
            if (body && typeof body.error === "string") serverMsg = body.error;
          }
        } catch { /* ignore */ }
        throw new Error(serverMsg || (error && typeof error === "object" && "message" in error ? String((error as { message: unknown }).message) : "Opération impossible."));
      }
      await loadAll();
      setNotice({ kind: "ok", text: "Clé d’accès révoquée." });
    } catch (err) {
      setNotice({ kind: "error", text: err instanceof Error ? err.message : "Révocation impossible." });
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
      setNotice({ kind: "error", text: err instanceof Error ? err.message : "Mise à jour impossible." });
    } finally {
      setBusy(false);
    }
  }

  const responsables = profiles.filter((p) => p.role === "responsable_ceb");

  return (
    <div className="react-page react-content">
      <div className="react-page-title">
        <span className="react-eyebrow">RESPONSABLES DE CEB</span>
        <h1>Demandes, clés d’accès et comptes responsables</h1>
        <p className="mu">Validez les demandes, générez des clés uniques hachées (usage unique, expiration, révocation et renouvellement).</p>
      </div>

      {notice && <div className={`react-notice ${notice.kind}`}>{notice.text}</div>}

      {generatedKey && (
        <section className="react-card">
          <h2>Clé d’accès générée (affichage unique)</h2>
          <p>Destinataire : <b>{generatedKey.email}</b> · Expire le {new Date(generatedKey.expiresAt).toLocaleString("fr-FR")}</p>
          <p className="react-code">{generatedKey.code}</p>
          <button className="btn sec sm" type="button" onClick={() => void navigator.clipboard.writeText(generatedKey.code)}>
            Copier la clé
          </button>
        </section>
      )}

      <section className="react-card">
        <h2>Demandes de création de compte responsable ({requests.length})</h2>
        <div className="react-list">
          {requests.map((req) => {
            const prof = profiles.find((p) => p.user_id === req.user_id);
            return (
              <div className="react-admin-row" key={req.id} style={{ flexWrap: "wrap", gap: "0.75rem" }}>
                <div>
                  <b>{prof?.display_name || prof?.email || req.user_id}</b>
                  <p className="mu">{prof?.email} · Tél : {prof?.phone ? formatPhone(prof.phone) : "—"} · Motif : {req.motif || "—"}</p>
                  <p className="mu">Statut : <b>{req.status}</b></p>
                </div>
                {req.status !== "rejected" && (
                  <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
                    <select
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
                    {req.status === "pending" && (
                      <button className="btn sm sec" disabled={busy} onClick={() => void rejectRequest(req)}>
                        Rejeter
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          {!requests.length && <p className="mu">Aucune demande enregistrée.</p>}
        </div>
      </section>

      <section className="react-card">
        <h2>Clés d’accès générées ({invitations.length})</h2>
        <div className="react-list">
          {invitations.map((inv) => {
            const cebName = cebs.find((c) => c.id === inv.ceb_id)?.nom || `CEB #${inv.ceb_id}`;
            const isValid = !inv.revoked_at && inv.use_count < inv.max_uses && new Date(inv.expires_at) > new Date();
            return (
              <div className="react-admin-row" key={inv.id} style={{ flexWrap: "wrap", gap: "0.5rem" }}>
                <div>
                  <b>{cebName}</b> · <span className="mu">{inv.target_email || "Compte ciblé"}</span>
                  <p className="mu">{inv.use_count}/{inv.max_uses} utilisation · Expire le {new Date(inv.expires_at).toLocaleString("fr-FR")}</p>
                </div>
                <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
                  <span className="react-badge">{isValid ? "Active" : inv.revoked_at ? "Révoquée" : inv.use_count >= inv.max_uses ? "Utilisée" : "Expirée"}</span>
                  {isValid && <button className="btn sm sec" disabled={busy} onClick={() => void revokeKey(inv.id)}>Révoquer</button>}
                  {inv.use_count < inv.max_uses && (
                    <button className="btn sm sec" disabled={busy} onClick={() => void renewKey(inv)}>Renouveler</button>
                  )}
                </div>
              </div>
            );
          })}
          {!invitations.length && <p className="mu">Aucune clé générée.</p>}
        </div>
      </section>

      <section className="react-card">
        <h2>Comptes responsables ({responsables.length})</h2>
        <div className="react-list">
          {responsables.map((p) => (
            <div className="react-admin-row" key={p.user_id}>
              <div>
                <b>{p.display_name || p.email}</b>
                <p className="mu">{p.email} · Statut : <b>{p.status}</b></p>
              </div>
              <button className="btn sm sec" disabled={busy} onClick={() => void toggleResponsableStatus(p)}>
                {p.status === "active" ? "Désactiver" : "Réactiver"}
              </button>
            </div>
          ))}
          {!responsables.length && <p className="mu">Aucun responsable enregistré.</p>}
        </div>
      </section>
    </div>
  );
}

export function AdminCebsPage() {
  const { records } = useApp();
  const [cebs, setCebs] = useState<CebRecord[]>([]);
  const [parishId, setParishId] = useState(String(PARISHES[0]?.id || 1));
  const [nom, setNom] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  async function loadCebs() {
    if (!supabaseClient) return;
    const { data, error } = await supabaseClient.from("ceb").select("id,parish_id,nom,is_active").order("parish_id").order("nom");
    if (error) throw error;
    setCebs((data || []) as CebRecord[]);
  }

  useEffect(() => {
    void loadCebs().catch((err) => setNotice({ kind: "error", text: err instanceof Error ? err.message : "Chargement impossible." }));
  }, []);

  async function addCeb(e: FormEvent) {
    e.preventDefault();
    if (!supabaseClient || !nom.trim()) return;
    setBusy(true);
    setNotice(null);
    try {
      const { error } = await supabaseClient.from("ceb").insert({
        parish_id: Number(parishId),
        nom: nom.trim(),
        is_active: true,
      });
      if (error) {
        let serverMsg = "";
        try {
          if (typeof error === "object" && error !== null && "context" in error && error.context instanceof Response) {
            const body = await error.context.clone().json();
            if (body && typeof body.error === "string") serverMsg = body.error;
          }
        } catch { /* ignore */ }
        throw new Error(serverMsg || (error && typeof error === "object" && "message" in error ? String((error as { message: unknown }).message) : "Opération impossible."));
      }
      setNom("");
      await loadCebs();
      setNotice({ kind: "ok", text: "CEB ajoutée." });
    } catch (err) {
      setNotice({ kind: "error", text: err instanceof Error ? err.message : "Ajout impossible." });
    } finally {
      setBusy(false);
    }
  }

  async function toggleCeb(ceb: CebRecord) {
    if (!supabaseClient) return;
    setBusy(true);
    try {
      const { error } = await supabaseClient.from("ceb").update({ is_active: !ceb.is_active }).eq("id", ceb.id);
      if (error) {
        let serverMsg = "";
        try {
          if (typeof error === "object" && error !== null && "context" in error && error.context instanceof Response) {
            const body = await error.context.clone().json();
            if (body && typeof body.error === "string") serverMsg = body.error;
          }
        } catch { /* ignore */ }
        throw new Error(serverMsg || (error && typeof error === "object" && "message" in error ? String((error as { message: unknown }).message) : "Opération impossible."));
      }
      await loadCebs();
      setNotice({ kind: "ok", text: `CEB « ${ceb.nom} » ${!ceb.is_active ? "activée" : "désactivée"}.` });
    } catch (err) {
      setNotice({ kind: "error", text: err instanceof Error ? err.message : "Modification impossible." });
    } finally {
      setBusy(false);
    }
  }

  async function renameCeb(ceb: CebRecord) {
    if (!supabaseClient) return;
    const nextName = window.prompt("Nouveau nom de la CEB :", ceb.nom);
    if (!nextName || !nextName.trim() || nextName.trim() === ceb.nom) return;
    setBusy(true);
    try {
      const { error } = await supabaseClient.from("ceb").update({ nom: nextName.trim() }).eq("id", ceb.id);
      if (error) {
        let serverMsg = "";
        try {
          if (typeof error === "object" && error !== null && "context" in error && error.context instanceof Response) {
            const body = await error.context.clone().json();
            if (body && typeof body.error === "string") serverMsg = body.error;
          }
        } catch { /* ignore */ }
        throw new Error(serverMsg || (error && typeof error === "object" && "message" in error ? String((error as { message: unknown }).message) : "Opération impossible."));
      }
      await loadCebs();
      setNotice({ kind: "ok", text: "CEB renommée." });
    } catch (err) {
      setNotice({ kind: "error", text: err instanceof Error ? err.message : "Modification impossible." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="react-page react-content">
      <div className="react-page-title">
        <span className="react-eyebrow">COMMUNAUTÉS ECCLÉSIALES DE BASE</span>
        <h1>Gestion des CEB ({cebs.length})</h1>
      </div>
      {notice && <div className={`react-notice ${notice.kind}`}>{notice.text}</div>}

      <section className="react-card">
        <h2>Ajouter une CEB</h2>
        <form className="react-form" onSubmit={(e) => void addCeb(e)}>
          <div className="react-form-row">
            <label>Paroisse *
              <select value={parishId} onChange={(e) => setParishId(e.target.value)}>
                {PARISHES.map((p) => <option key={p.id} value={p.id}>{p.name} — {p.locality}</option>)}
              </select>
            </label>
            <label>Nom de la CEB *<input required value={nom} onChange={(e) => setNom(e.target.value)} placeholder="Ex : Saint Michel" /></label>
          </div>
          <button className="btn" disabled={busy}>Ajouter la CEB</button>
        </form>
      </section>

      <section className="react-card">
        <h2>Liste des CEB</h2>
        <div className="react-list">
          {cebs.map((c) => {
            const count = records.filter((r) => r.cebId === c.id).length;
            const parishName = PARISHES.find((p) => p.id === c.parish_id)?.name || `Paroisse #${c.parish_id}`;
            return (
              <div className="react-admin-row" key={c.id} style={{ flexWrap: "wrap", gap: "0.5rem" }}>
                <div>
                  <b>{c.nom}</b> <span className="mu">· {parishName}</span>
                  <p className="mu">{count} pèlerin(s) inscrit(s) · {c.is_active ? "Active" : "Désactivée"}</p>
                </div>
                <div style={{ display: "flex", gap: "0.4rem" }}>
                  <button className="btn sm sec" disabled={busy} onClick={() => void renameCeb(c)}>Renommer</button>
                  <button className="btn sm sec" disabled={busy} onClick={() => void toggleCeb(c)}>
                    {c.is_active ? "Désactiver" : "Activer"}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

export function AdminGlobalPilgrimsPage() {
  const { records, campaigns, syncFromSupabase } = useApp();
  const [cebs, setCebs] = useState<CebRecord[]>([]);
  const [search, setSearch] = useState("");
  const [cebFilter, setCebFilter] = useState("");
  const [campaignFilter, setCampaignFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [selected, setSelected] = useState<PilgrimRecord | null>(null);

  useEffect(() => {
    void syncFromSupabase().catch(() => undefined);
    if (supabaseClient) {
      void supabaseClient.from("ceb").select("id,parish_id,nom,is_active").order("nom")
        .then(({ data }) => setCebs((data || []) as CebRecord[]));
    }
  }, [syncFromSupabase]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((r) => {
      if (cebFilter && String(r.cebId || "") !== cebFilter) return false;
      if (campaignFilter && String(r.campaignId || "") !== campaignFilter) return false;
      if (statusFilter && canonicalPilgrimStatus(r.statut) !== statusFilter) return false;
      if (q && !`${r.nom} ${r.prenom} ${r.code} ${r.tel} ${r.ceb || ""}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [records, search, cebFilter, campaignFilter, statusFilter]);

  return (
    <div className="react-page react-content">
      <div className="react-page-title">
        <span className="react-eyebrow">GESTION GLOBALE</span>
        <h1>Tous les pèlerins ({filtered.length})</h1>
      </div>

      <section className="react-card">
        <div className="react-form-row">
          <label>Rechercher<input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Nom, prénom, code, tél…" /></label>
          <label>CEB
            <select value={cebFilter} onChange={(e) => setCebFilter(e.target.value)}>
              <option value="">Toutes les CEB</option>
              {cebs.map((c) => <option key={c.id} value={c.id}>{c.nom}</option>)}
            </select>
          </label>
          <label>Campagne
            <select value={campaignFilter} onChange={(e) => setCampaignFilter(e.target.value)}>
              <option value="">Toutes les campagnes</option>
              {campaigns.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
            </select>
          </label>
          <label>Statut
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">Tous</option>
              <option value="En attente">En attente</option>
              <option value="Validée">Validée</option>
              <option value="Rejetée">Rejetée</option>
            </select>
          </label>
        </div>

        <div style={{ display: "flex", gap: "0.5rem", margin: "1rem 0", flexWrap: "wrap" }}>
          <button className="btn sm" type="button" onClick={() => void exportPilgrimsExcel(filtered, "export-global-pelerins", "Global")}>Export Excel (.xlsx)</button>
          <button className="btn sm sec" type="button" onClick={() => void exportPilgrimsPdf(filtered, "Liste globale des pèlerins — Popenguine", "export-global-pelerins")}>Export PDF</button>
          <button className="btn sm sec" type="button" onClick={() => exportPilgrimsCsv(filtered, "export-global-pelerins")}>Export CSV</button>
        </div>

        <div className="react-list">
          {filtered.map((r) => (
            <div className="react-admin-row" key={r.code}>
              <div>
                <b>{r.prenom} {r.nom}</b> <span className="mu">({r.code})</span>
                <p className="mu">CEB : {r.ceb || "—"} · Tél : {formatPhone(r.tel)} · Paiement : {r.dpay?.mode || r.paiement} ({r.dpay?.status || "—"})</p>
              </div>
              <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
                <span className="react-badge">{canonicalPilgrimStatus(r.statut)}</span>
                <button className="btn sm sec" type="button" onClick={() => setSelected(r)}>Détails</button>
              </div>
            </div>
          ))}
          {!filtered.length && <p className="mu">Aucun pèlerin ne correspond aux filtres.</p>}
        </div>
      </section>

      {selected && (
        <section className="react-card">
          <h2>Détails — {selected.prenom} {selected.nom} ({selected.code})</h2>
          <p><b>CEB :</b> {selected.ceb || "—"} · <b>Paroisse :</b> {PARISHES.find((p) => p.id === selected.par)?.name || selected.par}</p>
          <p><b>Téléphone :</b> {formatPhone(selected.tel)} · <b>Date de naissance :</b> {selected.dob}</p>
          <p><b>Statut :</b> {canonicalPilgrimStatus(selected.statut)} · <b>Paiement :</b> {selected.dpay ? `${selected.dpay.mode} (${selected.dpay.ref}) - ${selected.dpay.status}` : selected.paiement}</p>
          <button className="btn sec sm" type="button" onClick={() => setSelected(null)}>Fermer</button>
        </section>
      )}
    </div>
  );
}
