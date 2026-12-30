import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useApp } from "../AppContext";
import {
  PILGRIMAGES,
  formatMoney,
  formatPhone,
  type CebRecord,
  type LocalMeta,
  type PaymentRecord,
  type PilgrimRecord,
} from "../domain";
import { supabaseClient } from "../supabaseClient";
import { toPaymentRecord } from "../AppContext";
import { CampaignFilterBar, useCampaignScope } from "./campaignFilter";

type PaymentTab = "pending" | "journal" | "balances" | "close" | "manual" | "numbers";

function getErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === "object" && err !== null && "message" in err && typeof (err as { message?: unknown }).message === "string") {
    const msg = (err as { message: string }).message;
    const details = "details" in err && typeof (err as { details?: unknown }).details === "string"
      ? (err as { details: string }).details
      : "";
    return details ? `${msg} (${details})` : msg;
  }
  return fallback;
}

export function AdminPaymentsPage() {
  const { user, records, campaigns, activeCampaign, meta, setMeta, setRecords, syncFromSupabase, reloadCampaigns } = useApp();
  const campaignScope = useCampaignScope(records, campaigns, activeCampaign);
  const { scopedRecords } = campaignScope;
  const [tab, setTab] = useState<PaymentTab>("pending");
  const [notice, setNotice] = useState<{ kind: "ok" | "error" | "info"; text: string } | null>(null);
  const [busyCode, setBusyCode] = useState("");
  const [busyPaymentId, setBusyPaymentId] = useState<number | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [search, setSearch] = useState("");
  const [cebFilter, setCebFilter] = useState("");
  const [modeFilter, setModeFilter] = useState("");
  const [cebs, setCebs] = useState<CebRecord[]>([]);
  const [pnDraft, setPnDraft] = useState(() => meta.pn.map((n) => ({ ...n })));
  const [savingPn, setSavingPn] = useState(false);
  const [closeDate, setCloseDate] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  });

  useEffect(() => {
    void syncFromSupabase().catch(() => undefined);
    void reloadCampaigns().catch(() => undefined);
    if (supabaseClient) {
      void supabaseClient.from("ceb").select("id,parish_id,nom,is_active").order("nom")
        .then(({ data }) => setCebs((data || []) as CebRecord[]));
    }
  }, [syncFromSupabase, reloadCampaigns]);

  async function refreshCashbox() {
    setSyncing(true);
    setNotice(null);
    try {
      const res = await syncFromSupabase();
      await reloadCampaigns();
      setNotice({ kind: "ok", text: `Caisse actualisée (${res.added + res.updated} dossier(s), ${res.payments} nouveau(x) paiement(s)).` });
    } catch (err) {
      setNotice({ kind: "error", text: err instanceof Error ? err.message : "Actualisation impossible." });
    } finally {
      setSyncing(false);
    }
  }

  const paymentModes: Array<[string, string]> = [
    ["wave", "Wave"],
    ["orange_money", "Orange Money"],
    ["especes", "Espèces"],
    ["virement", "Virement"],
    ["autre", "Autre"],
  ];

  const modeLabel = (mode: string) => paymentModes.find(([k]) => k === mode)?.[1] || mode;

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedRecords.filter((r) => {
      if (cebFilter && String(r.cebId || "") !== cebFilter) return false;
      if (q && !`${r.nom} ${r.prenom} ${r.code} ${r.tel} ${r.dpay?.ref || ""} ${r.ceb || ""}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [scopedRecords, cebFilter, search]);

  const declared = useMemo(
    () => filteredRecords.filter((r) => r.dpay?.status === "pend" || r.dpay?.status === "verifie_ceb"),
    [filteredRecords],
  );

  const verifiedEntries = useMemo(() => {
    const recMap = new Map(scopedRecords.map((r) => [r.code, r]));
    return meta.pay
      .map((payment) => {
        const record = recMap.get(payment.code);
        return record ? { record, payment } : null;
      })
      .filter((entry): entry is { record: PilgrimRecord; payment: PaymentRecord } => Boolean(entry));
  }, [scopedRecords, meta.pay]);

  const reversedIds = useMemo(
    () => new Set(verifiedEntries.map(({ payment }) => payment.rev).filter((id): id is number => Boolean(id))),
    [verifiedEntries],
  );

  const filteredJournal = useMemo(() => {
    const q = search.trim().toLowerCase();
    return verifiedEntries.filter(({ record, payment }) => {
      if (cebFilter && String(record.cebId || "") !== cebFilter) return false;
      if (modeFilter && payment.mode !== modeFilter) return false;
      if (q && !`${record.nom} ${record.prenom} ${record.code} ${payment.ref || ""} ${payment.mode}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [verifiedEntries, cebFilter, modeFilter, search]);

  const closeEntries = useMemo(() => {
    return verifiedEntries.filter(({ payment }) => {
      const date = new Date(payment.date);
      if (Number.isNaN(date.getTime())) return payment.date.slice(0, 10) === closeDate;
      const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
      return day === closeDate;
    });
  }, [verifiedEntries, closeDate]);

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

  const treasuryStats = useMemo(() => {
    const activePays = verifiedEntries.map((e) => e.payment);
    const totalNet = activePays.reduce((s, p) => s + p.montant, 0);
    const waveTotal = activePays.filter((p) => p.mode === "wave").reduce((s, p) => s + p.montant, 0);
    const omTotal = activePays.filter((p) => p.mode === "orange_money").reduce((s, p) => s + p.montant, 0);
    const cashOtherTotal = activePays.filter((p) => p.mode !== "wave" && p.mode !== "orange_money").reduce((s, p) => s + p.montant, 0);
    const pendingAmount = declared.reduce((s, r) => s + (r.dpay?.amount || 0), 0);

    const activeRecords = scopedRecords.filter((r) => !["annule", "annulee", "refuse"].includes(r.statut));
    const totalRemaining = activeRecords.reduce((sum, r) => {
      const due = getDueForRecord(r);
      const paid = meta.pay.filter((p) => p.code === r.code).reduce((s, p) => s + p.montant, 0);
      return sum + Math.max(0, due - paid);
    }, 0);

    return { totalNet, waveTotal, omTotal, cashOtherTotal, pendingAmount, totalRemaining };
  }, [verifiedEntries, declared, scopedRecords, meta.pay, campaigns]);

  function paymentReference(payment: PaymentRecord) {
    const year = payment.date.slice(0, 4) || String(new Date().getFullYear());
    return `REC-${year}-${String(payment.dbId || payment.id).padStart(5, "0")}`;
  }

  async function downloadReceipt(record: PilgrimRecord, payment: PaymentRecord) {
    try {
      const { jsPDF } = await import("jspdf");
      const doc = new jsPDF({ unit: "mm", format: "a5" });
      const reference = paymentReference(payment);
      const date = new Date(payment.date);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(18);
      doc.text("RECU DE PAIEMENT", 14, 20);
      doc.setFontSize(10);
      doc.text(reference, 14, 29);
      doc.setFont("helvetica", "normal");
      doc.text(`Pelerin : ${record.prenom} ${record.nom}`, 14, 43);
      doc.text(`Code : ${record.code}`, 14, 51);
      doc.text(`CEB : ${record.ceb || "—"}`, 14, 59);
      doc.text(`Pelerinage : ${PILGRIMAGES[record.pel].shortName} · ${record.ed}`, 14, 67);
      doc.text(`Nature : ${payment.type || "inscription"}`, 14, 75);
      doc.text(`Moyen : ${modeLabel(payment.mode)}${payment.ref ? ` · Ref. ${payment.ref}` : ""}`, 14, 83);
      doc.text(`Date : ${Number.isNaN(date.getTime()) ? payment.date : date.toLocaleString("fr-FR")}`, 14, 91);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(14);
      doc.text(`Montant : ${formatMoney(payment.montant)}`, 14, 106);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.text(payment.rev ? "Contre-passation du recu original." : `Document officiel — ${PILGRIMAGES[record.pel]?.shortName || "Pelerinage"}.`, 14, 118);
      doc.save(`${payment.rev ? "contrepassation" : "recu"}-${reference}.pdf`);
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? `Création du reçu impossible : ${error.message}` : "Création du reçu impossible." });
    }
  }

  async function reversePayment(record: PilgrimRecord, payment: PaymentRecord) {
    if (!supabaseClient || !user) return;
    if (!payment.dbId || payment.montant <= 0 || payment.ann || payment.rev || reversedIds.has(payment.dbId)) {
      setNotice({ kind: "error", text: "Cette écriture ne peut pas être contre-passée." });
      return;
    }
    if (!window.confirm(`Créer une contre-passation du reçu ${paymentReference(payment)} ?`)) return;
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

      await supabaseClient.from("payments").update({ ann: true }).eq("id", payment.dbId).eq("code", record.code);
      await syncFromSupabase();
      setNotice({ kind: "ok", text: `Contre-passation enregistrée pour ${paymentReference(payment)} (écriture #${data.id}).` });
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? error.message : "Contre-passation impossible." });
    } finally {
      setBusyPaymentId(null);
    }
  }

  async function reviewDeclaration(record: PilgrimRecord, decision: "ok" | "rej", alsoValidate = false) {
    if (!supabaseClient || !record.dpay) return;
    let reason = "";
    const operatorLabel = modeLabel(record.dpay.mode || "");
    if (decision === "rej") {
      const requested = window.prompt(
        `Motif du rejet du paiement ${operatorLabel} de ${record.prenom} ${record.nom} (min. 4 caractères) :`,
      );
      if (requested === null) return;
      reason = requested.trim();
      if (reason.length < 4) {
        setNotice({ kind: "error", text: "Le motif du rejet doit contenir au moins 4 caractères." });
        return;
      }
    } else {
      const confirmMsg =
        `Confirmez-vous avoir bien reçu ${formatMoney(record.dpay.amount || 0)} sur votre compte ${operatorLabel} ?\n\n`
        + `• Pèlerin : ${record.prenom} ${record.nom} (${record.code})\n`
        + `• Référence : ${record.dpay.ref}\n`
        + `• Payeur : ${record.dpay.payer ? formatPhone(record.dpay.payer) : "—"}\n`
        + (record.dpay.number ? `• Numéro bénéficiaire : ${formatPhone(record.dpay.number)}\n` : "")
        + (alsoValidate ? "\nCette action confirmera le paiement ET validera l’inscription." : "\nCette action confirmera uniquement la réception du paiement dans la caisse.");
      if (!window.confirm(confirmMsg)) return;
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
      let nextStatus = record.statut;
      let validationWarning = "";

      if (decision === "ok") {
        const { data: rows } = await supabaseClient.from("payments").select("*").eq("code", record.code);
        const payments = (rows || [])
          .map((row, index) => toPaymentRecord(row as Record<string, unknown>, index + meta.seq))
          .filter((p): p is PaymentRecord => Boolean(p));
        setMeta((current) => ({
          ...current,
          pay: [...current.pay.filter((p) => p.code !== record.code), ...payments],
        }));

        if (alsoValidate && record.statut !== "valide" && record.statut !== "validee") {
          const { error: valError } = await supabaseClient.rpc("transition_pilgrim_status", {
            p_code: record.code,
            p_status: "valide",
            p_motif: "",
          });
          if (valError) {
            validationWarning = getErrorMessage(valError, "La validation automatique de l’inscription a échoué.");
          } else {
            nextStatus = "valide";
          }
        }
      }

      setRecords((current) =>
        current.map((item) =>
          item.code === record.code
            ? { ...item, dpay: declaration, statut: nextStatus }
            : item,
        ),
      );

      if (decision === "ok") {
        if (validationWarning) {
          setNotice({
            kind: "info",
            text: `Paiement ${operatorLabel} confirmé et enregistré en caisse. Inscription non validée automatiquement : ${validationWarning}`,
          });
        } else {
          setNotice({
            kind: "ok",
            text: alsoValidate
              ? `Paiement ${operatorLabel} confirmé et inscription de ${record.prenom} ${record.nom} validée !`
              : `Paiement ${operatorLabel} confirmé et inscrit au journal de caisse.`,
          });
        }
      } else {
        setNotice({ kind: "ok", text: `Déclaration de paiement ${operatorLabel} rejetée.` });
      }
    } catch (err) {
      setNotice({ kind: "error", text: getErrorMessage(err, "Validation du paiement impossible.") });
    } finally {
      setBusyCode("");
    }
  }

  async function addManualPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!supabaseClient) return;
    const formData = new FormData(form);
    const code = String(formData.get("code") || "").trim();
    const amount = Number(formData.get("amount"));
    const type = String(formData.get("type") || "inscription");
    const mode = String(formData.get("mode") || "especes");
    const ref = String(formData.get("ref") || "").trim();
    const record = records.find((item) => item.code === code);
    if (!record || !Number.isInteger(amount) || amount <= 0) {
      setNotice({ kind: "error", text: "Choisissez une inscription et saisissez un montant valide." });
      return;
    }
    if ((mode === "wave" || mode === "orange_money") && ref.length < 4) {
      setNotice({ kind: "error", text: "La référence est obligatoire pour Wave / Orange Money." });
      return;
    }
    setNotice(null);
    try {
      const date = new Date().toISOString();
      const { data: savedPayment, error } = await supabaseClient.from("payments").insert({
        code,
        paid_at: date,
        type,
        montant: amount,
        mode,
        ref,
        note: "Encaissement manuel administrateur",
        by_user: user?.nom || "",
        verif: true,
      }).select("id").single();
      if (error) throw error;
      setMeta((current: LocalMeta) => ({
        ...current,
        seq: current.seq + 1,
        pay: [...current.pay, { id: current.seq + 1, dbId: Number(savedPayment.id) || undefined, code, date, type, montant: amount, mode, ref, by: user?.nom || "", verif: true }],
      }));
      setNotice({ kind: "ok", text: "Paiement enregistré dans la caisse." });
      form.reset();
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? error.message : "Paiement non enregistré." });
    }
  }

  async function exportJournalExcel() {
    if (!filteredJournal.length) return setNotice({ kind: "info", text: "Aucune écriture à exporter." });
    const XLSX = await import("xlsx");
    const rows = filteredJournal.map(({ record, payment }) => ({
      Reçu: paymentReference(payment),
      Date: new Date(payment.date).toLocaleString("fr-FR"),
      Code: payment.code,
      Pèlerin: `${record.prenom} ${record.nom}`,
      CEB: record.ceb || "—",
      Nature: payment.type || "inscription",
      Moyen: modeLabel(payment.mode),
      Référence: payment.ref || "—",
      "Montant (FCFA)": payment.montant,
      Statut: payment.rev ? "Contre-passation" : payment.ann || reversedIds.has(payment.dbId || -1) ? "Annulé" : "Validé",
      "Enregistré par": payment.by || "—",
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Journal Caisse");
    XLSX.writeFile(wb, `journal-caisse-${closeDate}.xlsx`);
  }

  function exportJournalCsv() {
    if (!filteredJournal.length) return setNotice({ kind: "info", text: "Aucune écriture à exporter." });
    const quote = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const rows = [
      ["Reçu", "Date", "Code", "Pèlerin", "CEB", "Nature", "Moyen", "Référence", "Montant FCFA", "Statut"],
      ...filteredJournal.map(({ record, payment }) => [
        paymentReference(payment), payment.date, payment.code, `${record.prenom} ${record.nom}`,
        record.ceb || "—", payment.type || "inscription", modeLabel(payment.mode), payment.ref || "", payment.montant,
        payment.rev ? "Contre-passation" : payment.ann || reversedIds.has(payment.dbId || -1) ? "Annulé" : "Enregistré",
      ]),
    ];
    const blob = new Blob(["\uFEFF", rows.map((row) => row.map(quote).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `journal-caisse-${closeDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function savePaymentNumbers(e: FormEvent) {
    e.preventDefault();
    setSavingPn(true);
    setNotice(null);
    try {
      setMeta((current) => ({ ...current, pn: pnDraft.map((n) => ({ ...n })) }));
      if (supabaseClient) {
        const { error } = await supabaseClient.from("payment_slots").upsert(
          pnDraft.map((n) => ({
            id: n.id,
            op: n.op,
            slot: n.slot,
            num: n.num.trim(),
            label: n.label.trim(),
            cap: Number(n.cap) || 0,
            manual: Boolean(n.manual),
            designated: false,
          })),
          { onConflict: "id" },
        );
        if (error) throw error;
      }
      setNotice({ kind: "ok", text: "Numéros Wave et Orange Money enregistrés." });
    } catch (err) {
      setNotice({ kind: "error", text: err instanceof Error ? err.message : "Enregistrement impossible." });
    } finally {
      setSavingPn(false);
    }
  }

  async function downloadCashClose() {
    try {
      const { jsPDF } = await import("jspdf");
      const doc = new jsPDF();
      doc.setFont("helvetica", "bold");
      doc.setFontSize(16);
      doc.text("Cloture de caisse — Plateforme des Pelerinages", 14, 18);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      doc.text(`Date : ${closeDate}`, 14, 27);
      let y = 40;
      let grandTotal = 0;
      paymentModes.forEach(([mode, label]) => {
        const entries = closeEntries.filter(({ payment }) => payment.mode === mode);
        const received = entries.filter(({ payment }) => payment.montant > 0).reduce((s, { payment }) => s + payment.montant, 0);
        const reversed = entries.filter(({ payment }) => payment.montant < 0).reduce((s, { payment }) => s + payment.montant, 0);
        const net = received + reversed;
        grandTotal += net;
        doc.text(`${label} : ${entries.length} op. | Encaisse : ${formatMoney(received)} | Annule : ${formatMoney(Math.abs(reversed))} | Net : ${formatMoney(net)}`, 14, y);
        y += 9;
      });
      doc.setFont("helvetica", "bold");
      doc.text(`Total net du jour : ${formatMoney(grandTotal)}`, 14, y + 6);
      doc.save(`cloture-caisse-${closeDate}.pdf`);
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? error.message : "Création du PDF impossible." });
    }
  }

  return (
    <div className="react-page react-content">
      <div className="react-page-title" style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: "1rem" }}>
        <div>
          <span className="react-eyebrow">TRÉSORERIE &amp; COMPTABILITÉ</span>
          <h1>Paiements et caisse</h1>
          <p className="mu">Suivi des encaissements Wave, Orange Money et espèces, contrôle des soldes et clôture de caisse.</p>
        </div>
        <button className="btn sec sm" type="button" disabled={syncing} onClick={() => void refreshCashbox()}>
          {syncing ? "Actualisation…" : "Actualiser la caisse"}
        </button>
      </div>

      {notice && <div className={`react-notice ${notice.kind}`}>{notice.text}</div>}

      <CampaignFilterBar
        label="Campagne affichée pour la caisse"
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

      <div className="react-kpi-grid">
        <div className="react-kpi"><span>Total encaissé net</span><b>{formatMoney(treasuryStats.totalNet)}</b></div>
        <div className="react-kpi"><span>Wave</span><b>{formatMoney(treasuryStats.waveTotal)}</b></div>
        <div className="react-kpi"><span>Orange Money</span><b>{formatMoney(treasuryStats.omTotal)}</b></div>
        <div className="react-kpi"><span>Espèces &amp; Virement</span><b>{formatMoney(treasuryStats.cashOtherTotal)}</b></div>
        <div className="react-kpi"><span>En attente ({declared.length})</span><b>{formatMoney(treasuryStats.pendingAmount)}</b></div>
        <div className="react-kpi"><span>Reste à encaisser</span><b>{formatMoney(treasuryStats.totalRemaining)}</b></div>
      </div>

      <section className="react-card">
        <div className="react-form-row-3" style={{ marginBottom: "1rem" }}>
          <label>Rechercher (pèlerin, code, réf. transaction)
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Nom, code ou référence Wave/OM…" />
          </label>
          <label>Filtrer par CEB
            <select value={cebFilter} onChange={(e) => setCebFilter(e.target.value)}>
              <option value="">Toutes les CEB</option>
              {cebs.map((c) => <option key={c.id} value={c.id}>{c.nom}</option>)}
            </select>
          </label>
          <label>Moyen de paiement
            <select value={modeFilter} onChange={(e) => setModeFilter(e.target.value)}>
              <option value="">Tous les moyens</option>
              {paymentModes.map(([k, lbl]) => <option key={k} value={k}>{lbl}</option>)}
            </select>
          </label>
        </div>

        <div className="react-tabs react-tabs-scroll" style={{ marginBottom: 0 }}>
          <button type="button" className={tab === "pending" ? "active" : ""} onClick={() => setTab("pending")}>À contrôler ({declared.length})</button>
          <button type="button" className={tab === "journal" ? "active" : ""} onClick={() => setTab("journal")}>Journal ({filteredJournal.length})</button>
          <button type="button" className={tab === "balances" ? "active" : ""} onClick={() => setTab("balances")}>Soldes pèlerins</button>
          <button type="button" className={tab === "close" ? "active" : ""} onClick={() => setTab("close")}>Clôture de caisse</button>
          <button type="button" className={tab === "manual" ? "active" : ""} onClick={() => setTab("manual")}>Nouvel encaissement</button>
          <button type="button" className={tab === "numbers" ? "active" : ""} onClick={() => setTab("numbers")}>Numéros Wave / OM</button>
        </div>
      </section>

      {tab === "pending" && (
        <section className="react-card">
          <h2>Déclarations Wave / Orange Money à valider ({declared.length})</h2>
          <p className="mu" style={{ marginTop: 0 }}>
            Vérifiez la réception de l’argent dans votre application Wave ou Orange Money à l’aide de la référence et du numéro payeur, puis confirmez le paiement.
          </p>
          <div className="react-list">
            {declared.map((record) => {
              const dpay = record.dpay;
              const isBusy = busyCode === record.code;
              return (
                <div className="react-admin-row" key={record.code} style={{ flexWrap: "wrap", gap: "0.9rem", alignItems: "flex-start" }}>
                  <div style={{ flex: "1 1 220px", minWidth: 0, display: "grid", gap: "0.25rem" }}>
                    <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
                      <b>{record.prenom} {record.nom}</b>
                      <span className="mu">({record.code} · {record.ceb || "CEB non précisée"})</span>
                      <span className="react-badge">
                        {dpay?.status === "verifie_ceb" ? "Pré-vérifié CEB" : "En attente de réception"}
                      </span>
                    </div>
                    <p className="mu" style={{ margin: 0 }}>
                      <b>{modeLabel(dpay?.mode || "")}</b> · Montant : <b style={{ color: "var(--tx)" }}>{formatMoney(dpay?.amount || 0)}</b> · Réf. : <b style={{ color: "var(--pr)" }}>{dpay?.ref || "—"}</b>
                    </p>
                    <p className="mu" style={{ margin: 0 }}>
                      Payeur : <b>{dpay?.payer ? formatPhone(dpay.payer) : formatPhone(record.tel)}</b>
                      {dpay?.number ? <> · Reçu sur : <b>{formatPhone(dpay.number)}</b></> : null}
                      {dpay?.date ? <> · Déclaré le {new Date(dpay.date).toLocaleString("fr-FR")}</> : null}
                    </p>
                  </div>
                  <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
                    <button
                      className="btn sm"
                      type="button"
                      disabled={isBusy}
                      onClick={() => void reviewDeclaration(record, "ok", true)}
                    >
                      {isBusy ? "Validation…" : "Confirmer reçu & valider"}
                    </button>
                    <button
                      className="btn sm sec"
                      type="button"
                      disabled={isBusy}
                      onClick={() => void reviewDeclaration(record, "ok", false)}
                    >
                      Confirmer reçu seul
                    </button>
                    <button
                      className="btn sm sec"
                      type="button"
                      disabled={isBusy}
                      onClick={() => void reviewDeclaration(record, "rej")}
                    >
                      Rejeter
                    </button>
                  </div>
                </div>
              );
            })}
            {!declared.length && <p className="mu">Aucune déclaration de paiement Wave / Orange Money en attente.</p>}
          </div>
        </section>
      )}

      {tab === "journal" && (
        <section className="react-card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.75rem", marginBottom: "1rem" }}>
            <h2 style={{ margin: 0 }}>Journal des paiements ({filteredJournal.length})</h2>
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
              <button className="btn sm" type="button" onClick={() => void exportJournalExcel()}>Export Excel (.xlsx)</button>
              <button className="btn sm sec" type="button" onClick={exportJournalCsv}>Export CSV</button>
            </div>
          </div>
          <div className="react-list">
            {filteredJournal.slice().reverse().map(({ record, payment }) => {
              const wasReversed = Boolean(payment.dbId && reversedIds.has(payment.dbId));
              const canceled = payment.ann || wasReversed;
              return (
                <div className="react-admin-row" key={`${payment.id}-${payment.code}`} style={{ flexWrap: "wrap", gap: "0.75rem" }}>
                  <div style={{ flex: "1 1 220px", minWidth: 0 }}>
                    <b>{paymentReference(payment)} · {record.prenom} {record.nom}</b>
                    <p className="mu">{record.code} · {record.ceb || "—"} · {new Date(payment.date).toLocaleString("fr-FR")}</p>
                    <p className="mu">{modeLabel(payment.mode)}{payment.ref ? ` · Réf. ${payment.ref}` : ""} · {payment.rev ? "Contre-passation" : canceled ? "Annulé" : "Validé"}</p>
                  </div>
                  <div className="react-row-actions">
                    <b>{formatMoney(payment.montant)}</b>
                    <button className="btn sm sec" type="button" onClick={() => void downloadReceipt(record, payment)}>Reçu PDF</button>
                    {user?.role === "admin" && payment.montant > 0 && !payment.rev && !canceled && (
                      <button className="btn sm sec" type="button" disabled={!payment.dbId || busyPaymentId === payment.id} onClick={() => void reversePayment(record, payment)}>
                        {busyPaymentId === payment.id ? "En cours…" : "Contre-passer"}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
            {!filteredJournal.length && <p className="mu">Aucune écriture comptable trouvée.</p>}
          </div>
        </section>
      )}

      {tab === "balances" && (
        <section className="react-card">
          <h2>Soldes par pèlerin</h2>
          <div className="react-list">
            {filteredRecords.filter((r) => !["annule", "annulee", "refuse"].includes(r.statut)).map((record) => {
              const due = getDueForRecord(record);
              const paid = meta.pay.filter((p) => p.code === record.code).reduce((sum, p) => sum + p.montant, 0);
              const remaining = Math.max(0, due - paid);
              return (
                <div className="react-admin-row" key={record.code} style={{ flexWrap: "wrap", gap: "0.75rem" }}>
                  <div style={{ flex: "1 1 220px", minWidth: 0 }}>
                    <b>{record.prenom} {record.nom}</b> <span className="mu">({record.code} · {record.ceb || "—"})</span>
                    <p className="mu">Attendu : {formatMoney(due)} · Réglé : {formatMoney(paid)}</p>
                  </div>
                  <span className="react-badge">{due > 0 ? (remaining === 0 ? "Soldé" : `Reste ${formatMoney(remaining)}`) : "Tarif à 0"}</span>
                </div>
              );
            })}
            {!filteredRecords.length && <p className="mu">Aucun dossier actif.</p>}
          </div>
        </section>
      )}

      {tab === "close" && (
        <section className="react-card">
          <h2>Clôture de caisse journalière</h2>
          <label className="react-close-date">
            Date de clôture
            <input type="date" value={closeDate} onChange={(e) => setCloseDate(e.target.value)} />
          </label>
          <div className="react-list">
            {paymentModes.map(([mode, label]) => {
              const entries = closeEntries.filter(({ payment }) => payment.mode === mode);
              const received = entries.filter(({ payment }) => payment.montant > 0).reduce((s, { payment }) => s + payment.montant, 0);
              const reversed = entries.filter(({ payment }) => payment.montant < 0).reduce((s, { payment }) => s + payment.montant, 0);
              return (
                <div className="react-admin-row react-close-row" key={mode}>
                  <b>{label}</b>
                  <span>{entries.length} op.</span>
                  <span>Encaissé : {formatMoney(received)}</span>
                  <span>Annulé : {formatMoney(Math.abs(reversed))}</span>
                  <b>Net : {formatMoney(received + reversed)}</b>
                </div>
              );
            })}
          </div>
          <div className="react-actions" style={{ marginTop: "1rem" }}>
            <button className="btn" type="button" onClick={() => void downloadCashClose()}>Télécharger clôture PDF</button>
            <button className="btn sec" type="button" onClick={() => void exportJournalExcel()}>Exporter journal Excel</button>
          </div>
        </section>
      )}

      {tab === "manual" && (
        <div className="react-grid-2">
          <section className="react-card">
            <h2>Enregistrer un encaissement manuel</h2>
            <form className="react-form" onSubmit={(e) => void addManualPayment(e)}>
              <label>Dossier pèlerin *
                <select required name="code" defaultValue="">
                  <option value="" disabled>Choisir une inscription</option>
                  {records.map((r) => <option key={r.code} value={r.code}>{r.code} — {r.prenom} {r.nom} ({r.ceb || "—"})</option>)}
                </select>
              </label>
              <div className="react-form-row">
                <label>Montant (FCFA) *<input type="number" name="amount" min="1" required /></label>
                <label>Nature
                  <select name="type">
                    <option value="inscription">Inscription</option>
                    <option value="badge">Badge</option>
                    <option value="transport">Transport</option>
                    <option value="hebergement">Hébergement</option>
                    <option value="repas">Repas</option>
                    <option value="autre">Autre</option>
                  </select>
                </label>
              </div>
              <div className="react-form-row">
                <label>Moyen de paiement
                  <select name="mode">
                    <option value="especes">Espèces</option>
                    <option value="wave">Wave</option>
                    <option value="orange_money">Orange Money</option>
                    <option value="virement">Virement</option>
                  </select>
                </label>
                <label>Référence (Wave / OM)<input name="ref" placeholder="Ex : TXN-123456" /></label>
              </div>
              <button className="btn">Enregistrer le paiement</button>
            </form>
          </section>

          <section className="react-card">
            <h2>Numéros Mobile Money configurés</h2>
            <div className="react-list">
              {meta.pn.map((n) => {
                const received = meta.pay.filter((p) => p.nid === n.id && !p.ann).reduce((s, p) => s + (Number(p.montant) || 0), 0);
                const active = !n.manual && Boolean(n.num);
                return (
                  <div className="react-admin-row" key={n.id}>
                    <div>
                      <b>{n.op === "wave" ? "Wave" : "Orange Money"} · Numéro {n.slot}</b>
                      <p className="mu">{formatPhone(n.num) || "Non configuré"}{n.label ? ` · ${n.label}` : ""}</p>
                    </div>
                    <div className="react-money-meta">
                      <span className="react-badge">{active ? "Actif" : "Inactif"}</span>
                      <p className="mu" style={{ marginTop: 4 }}>{formatMoney(received)}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {tab === "numbers" && (
        <section className="react-card">
          <h2>Configuration des numéros Wave &amp; Orange Money</h2>
          <p className="mu">Définissez les numéros bénéficiaires proposés aux pèlerins lors de leur paiement.</p>
          <form className="react-form" onSubmit={(e) => void savePaymentNumbers(e)}>
            <div className="react-grid-2">
              {pnDraft.map((n, index) => (
                <div className="react-payment-number" key={n.id}>
                  <b>{n.op === "wave" ? "Wave" : "Orange Money"} · Numéro {n.slot}</b>
                  <div className="react-form-row">
                    <label>Numéro bénéficiaire
                      <input
                        type="tel"
                        value={n.num}
                        onChange={(e) => setPnDraft((prev) => prev.map((item, i) => i === index ? { ...item, num: e.target.value } : item))}
                        placeholder="77 123 45 67"
                      />
                    </label>
                    <label>Plafond (FCFA, facultatif)
                      <input
                        type="number"
                        min="0"
                        value={n.cap || ""}
                        onChange={(e) => setPnDraft((prev) => prev.map((item, i) => i === index ? { ...item, cap: Number(e.target.value) || 0 } : item))}
                      />
                    </label>
                  </div>
                  <label>Libellé affiché (ex : Trésorerie)
                    <input
                      maxLength={60}
                      value={n.label}
                      onChange={(e) => setPnDraft((prev) => prev.map((item, i) => i === index ? { ...item, label: e.target.value } : item))}
                    />
                  </label>
                  <label className="react-check">
                    <input
                      type="checkbox"
                      checked={n.manual}
                      onChange={(e) => setPnDraft((prev) => prev.map((item, i) => i === index ? { ...item, manual: e.target.checked } : item))}
                    />
                    Suspendre temporairement ce numéro
                  </label>
                </div>
              ))}
            </div>
            <button className="btn" disabled={savingPn}>{savingPn ? "Enregistrement…" : "Enregistrer les numéros Wave / OM"}</button>
          </form>
        </section>
      )}
    </div>
  );
}
