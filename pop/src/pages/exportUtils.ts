import { PARISHES, PILGRIMAGES, formatPhone, type PilgrimRecord } from "../domain";

const AUDIT_ACTION_LABELS: Record<string, string> = {
  admin_created: "Création d’un compte administrateur",
  access_changed: "Modification des droits d’accès",
  request_submitted: "Nouvelle demande de compte Responsable",
  request_approved: "Compte Responsable approuvé",
  request_rejected: "Demande de Responsable refusée",
  campaign_created: "Création d’une campagne de pèlerinage",
  campaign_updated: "Mise à jour d’une campagne",
  campaign_status_ouvert: "Ouverture des inscriptions",
  campaign_status_ferme: "Fermeture des inscriptions",
  campaign_status_termine: "Clôture de la campagne",
  ceb_created: "Ajout d’une CEB",
  ceb_updated: "Modification d’une CEB",
  ceb_updated_fields: "Mise à jour d’un dossier pèlerin par la CEB",
  status_changed: "Changement de statut d’inscription",
  payment_created: "Enregistrement d’un paiement",
  payment_updated: "Mise à jour d’un paiement",
  payment_declaration_changed: "Déclaration de paiement mise à jour",
  assignment_revoked: "Retrait d’un responsable",
  sms_sent: "SMS de confirmation envoyé",
  sms_skipped: "SMS non envoyé (configuration requise)",
  email_sent: "E-mail de confirmation envoyé",
  email_skipped: "E-mail non envoyé (configuration requise)",
};

const AUDIT_ENTITY_LABELS: Record<string, string> = {
  staff_profile: "Compte utilisateur",
  responsable_request: "Demande responsable",
  campaign: "Campagne",
  pilgrim: "Dossier pèlerin",
  payment: "Paiement",
  ceb: "CEB",
  ceb_assignment: "Affectation CEB",
  sms_notification: "Notification SMS",
  email_notification: "Notification par e-mail",
};

export function formatAuditTitle(action: string, entityType: string, entityId: string): string {
  const actionLabel = AUDIT_ACTION_LABELS[action] || action.replace(/_/g, " ");
  const entityLabel = AUDIT_ENTITY_LABELS[entityType] || entityType;
  const isUuid = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(entityId);
  return isUuid ? `${actionLabel} (${entityLabel})` : `${actionLabel} · ${entityLabel} #${entityId}`;
}

export function canonicalPilgrimStatus(status: string): string {
  if (status === "validee" || status === "valide") return "Validée";
  if (status === "verifie_ceb") return "Vérifiée CEB";
  if (status === "a_corriger") return "À corriger";
  if (status === "refuse") return "Rejetée";
  if (status === "annule" || status === "annulee") return "Annulée";
  if (status === "brouillon") return "Brouillon";
  return "En attente";
}

function sortPilgrims(records: PilgrimRecord[]): PilgrimRecord[] {
  return records.slice().sort((a, b) => {
    const byNom = (a.nom || "").localeCompare(b.nom || "", "fr", { sensitivity: "base" });
    if (byNom !== 0) return byNom;
    return (a.prenom || "").localeCompare(b.prenom || "", "fr", { sensitivity: "base" });
  });
}

function pdfSafeText(value: string): string {
  return String(value ?? "")
    .replace(/œ/g, "oe")
    .replace(/Œ/g, "OE")
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/…/g, "...")
    .replace(/\u00a0|\u202f/g, " ")
    .replace(/[^\x20-\xFF]/g, " ");
}

function formatPaymentShort(record: PilgrimRecord): string {
  const mode =
    record.dpay?.mode === "wave"
      ? "Wave"
      : record.dpay?.mode === "orange_money"
        ? "OM"
        : record.paiement === "wave"
          ? "Wave"
          : record.paiement === "orange_money"
            ? "OM"
            : record.paiement === "especes"
              ? "Espèces"
              : record.paiement || "—";
  if (!record.dpay) return mode;
  const state =
    record.dpay.status === "ok" || record.dpay.status === "auto"
      ? "OK"
      : record.dpay.status === "rej"
        ? "Rejeté"
        : record.dpay.status === "verifie_ceb"
          ? "CEB"
          : "Att.";
  return `${mode} (${state})`;
}

function buildRows(records: PilgrimRecord[]) {
  return sortPilgrims(records).map((r, index) => ({
    "N°": index + 1,
    Code: r.code,
    Nom: r.nom,
    Prénom: r.prenom,
    "Date de naissance": r.dob || "—",
    Sexe: r.sexe || "—",
    Téléphone: formatPhone(r.tel),
    "Pièce d'identité": [r.piece, r.piecen].filter(Boolean).join(" ") || "—",
    Paroisse: PARISHES.find((p) => p.id === r.par)?.name || `Paroisse #${r.par}`,
    CEB: r.ceb || "—",
    Pèlerinage: PILGRIMAGES[r.pel]?.shortName || r.pel,
    Édition: r.ed,
    Transport: r.transport,
    "Mode paiement": r.dpay?.mode === "wave" ? "Wave" : r.dpay?.mode === "orange_money" ? "Orange Money" : r.paiement,
    "Réf. paiement": r.dpay?.ref || "—",
    "Statut paiement": r.dpay?.status === "ok" || r.dpay?.status === "auto" ? "Reçu/Confirmé" : r.dpay?.status === "rej" ? "Rejeté" : r.dpay ? "En attente" : "Non déclaré",
    "Date d'inscription": r.at ? new Date(r.at).toLocaleDateString("fr-FR") : "—",
    Statut: canonicalPilgrimStatus(r.statut),
  }));
}

export function exportPilgrimsCsv(records: PilgrimRecord[], filenamePrefix: string) {
  const rows = buildRows(records);
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const quote = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = [
    headers.map(quote).join(";"),
    ...rows.map((row) => headers.map((h) => quote(row[h as keyof typeof row])).join(";")),
  ];
  const blob = new Blob(["\uFEFF", lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${filenamePrefix}-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export async function exportPilgrimsExcel(records: PilgrimRecord[], filenamePrefix: string, sheetName = "Pelerins") {
  const rows = buildRows(records);
  if (!rows.length) return;
  const XLSX = await import("xlsx");
  const worksheet = XLSX.utils.json_to_sheet(rows);
  const headers = Object.keys(rows[0]);
  worksheet["!cols"] = headers.map((header) => {
    const maxLen = rows.reduce(
      (max, row) => Math.max(max, String(row[header as keyof typeof row] ?? "").length),
      header.length,
    );
    return { wch: Math.min(36, Math.max(header === "N°" ? 6 : 11, maxLen + 3)) };
  });
  if (worksheet["!ref"]) {
    worksheet["!autofilter"] = { ref: worksheet["!ref"] };
  }
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName.slice(0, 31));
  XLSX.writeFile(workbook, `${filenamePrefix}-${new Date().toISOString().slice(0, 10)}.xlsx`);
}

type PdfColumn = {
  label: string;
  width: number;
  align?: "left" | "center" | "right";
};

const PDF_COLUMNS: PdfColumn[] = [
  { label: "N°", width: 10, align: "center" },
  { label: "Code", width: 32 },
  { label: "Nom & Prénom", width: 57 },
  { label: "Téléphone", width: 26 },
  { label: "Paroisse", width: 42 },
  { label: "CEB", width: 33 },
  { label: "Paiement", width: 26 },
  { label: "Date", width: 22, align: "center" },
  { label: "Statut", width: 25, align: "center" },
];

type JsPdfDoc = InstanceType<typeof import("jspdf").jsPDF>;

function fitPdfText(doc: JsPdfDoc, raw: string, maxWidth: number): string {
  const text = pdfSafeText(raw);
  if (doc.getTextWidth(text) <= maxWidth) return text;
  const ellipsis = "...";
  let trimmed = text;
  while (trimmed.length > 0 && doc.getTextWidth(`${trimmed}${ellipsis}`) > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return trimmed.length ? `${trimmed}${ellipsis}` : "";
}

function statusRgb(statusLabel: string): [number, number, number] {
  if (statusLabel === "Validée") return [29, 122, 70];
  if (statusLabel === "Rejetée" || statusLabel === "Annulée") return [179, 38, 30];
  if (statusLabel === "Vérifiée CEB") return [29, 79, 159];
  return [138, 92, 0];
}

function renderPdfSection(doc: JsPdfDoc, title: string, records: PilgrimRecord[], subtitle?: string) {
  const marginX = 12;
  const tableWidth = PDF_COLUMNS.reduce((sum, col) => sum + col.width, 0); // 273 mm
  const pageHeight = 210;
  const bottomLimit = pageHeight - 16;
  const rowHeight = 7.4;
  const headerHeight = 8;
  const exportDate = new Date().toLocaleString("fr-FR");
  const sorted = sortPilgrims(records);
  const validatedCount = sorted.filter((r) => canonicalPilgrimStatus(r.statut) === "Validée").length;
  const pendingCount = sorted.filter((r) => {
    const s = canonicalPilgrimStatus(r.statut);
    return s === "En attente" || s === "À corriger" || s === "Vérifiée CEB";
  }).length;
  const paidCount = sorted.filter((r) => r.dpay?.status === "ok" || r.dpay?.status === "auto").length;

  let y = 12;

  const drawTopHeader = (isContinuation: boolean) => {
    y = 11;
    // Bandeau officiel sobre
    doc.setFillColor(29, 79, 159);
    doc.rect(marginX, y, tableWidth, 14, "F");
    doc.setFillColor(212, 167, 44);
    doc.rect(marginX, y + 14, tableWidth, 1.1, "F");

    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12.5);
    doc.text(fitPdfText(doc, title, tableWidth - 78), marginX + 4, y + 6.4);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.2);
    const metaRight = `Édité le ${exportDate}`;
    doc.text(pdfSafeText(metaRight), marginX + tableWidth - 4, y + 6.4, { align: "right" });

    doc.setFontSize(8);
    const subText = subtitle
      ? `${subtitle}${isContinuation ? " (suite)" : ""}`
      : `Pèlerinages Digital · Diocèse de Ziguinchor${isContinuation ? " (suite)" : ""}`;
    doc.text(fitPdfText(doc, subText, tableWidth - 8), marginX + 4, y + 11.2);

    y += 18.2;

    if (!isContinuation) {
      doc.setFillColor(242, 246, 252);
      doc.setDrawColor(207, 220, 238);
      doc.rect(marginX, y, tableWidth, 7.2, "FD");
      doc.setTextColor(32, 52, 84);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      const summary = `Total : ${sorted.length} inscrit(s)    |    Validées : ${validatedCount}    |    En attente : ${pendingCount}    |    Paiements confirmés : ${paidCount}`;
      doc.text(pdfSafeText(summary), marginX + 4, y + 4.8);
      y += 9.8;
    }

    // En-tête du tableau
    doc.setFillColor(22, 57, 103);
    doc.setDrawColor(22, 57, 103);
    doc.rect(marginX, y, tableWidth, headerHeight, "FD");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.8);

    let x = marginX;
    PDF_COLUMNS.forEach((col) => {
      if (col.align === "center") {
        doc.text(pdfSafeText(col.label), x + col.width / 2, y + 5.2, { align: "center" });
      } else if (col.align === "right") {
        doc.text(pdfSafeText(col.label), x + col.width - 2, y + 5.2, { align: "right" });
      } else {
        doc.text(pdfSafeText(col.label), x + 2, y + 5.2);
      }
      x += col.width;
    });
    y += headerHeight;
  };

  drawTopHeader(false);

  sorted.forEach((r, idx) => {
    if (y + rowHeight > bottomLimit) {
      doc.addPage();
      drawTopHeader(true);
    }

    // Fond alterné + bordures fines
    if (idx % 2 === 1) {
      doc.setFillColor(246, 249, 253);
    } else {
      doc.setFillColor(255, 255, 255);
    }
    doc.setDrawColor(213, 222, 236);
    doc.setLineWidth(0.2);
    doc.rect(marginX, y, tableWidth, rowHeight, "FD");

    const parishName = PARISHES.find((p) => p.id === r.par)?.name || `Paroisse #${r.par}`;
    const fullName = `${(r.nom || "").toUpperCase()} ${r.prenom || ""}`.trim();
    const dateStr = r.at && !Number.isNaN(new Date(r.at).getTime())
      ? new Date(r.at).toLocaleDateString("fr-FR")
      : "—";
    const statusLabel = canonicalPilgrimStatus(r.statut);

    const values = [
      String(idx + 1),
      r.code || "—",
      fullName || "—",
      formatPhone(r.tel) || "—",
      parishName,
      r.ceb || "—",
      formatPaymentShort(r),
      dateStr,
      statusLabel,
    ];

    doc.setFontSize(7.6);
    let x = marginX;
    values.forEach((val, colIdx) => {
      const col = PDF_COLUMNS[colIdx];
      // Séparateurs verticaux fins
      if (colIdx > 0) {
        doc.setDrawColor(225, 232, 242);
        doc.line(x, y, x, y + rowHeight);
      }

      if (colIdx === 8) {
        const [cr, cg, cb] = statusRgb(statusLabel);
        doc.setTextColor(cr, cg, cb);
        doc.setFont("helvetica", "bold");
      } else if (colIdx === 2) {
        doc.setTextColor(15, 31, 58);
        doc.setFont("helvetica", "bold");
      } else {
        doc.setTextColor(35, 50, 74);
        doc.setFont("helvetica", "normal");
      }

      const content = fitPdfText(doc, val, col.width - 3.6);
      if (col.align === "center") {
        doc.text(content, x + col.width / 2, y + 4.9, { align: "center" });
      } else if (col.align === "right") {
        doc.text(content, x + col.width - 2, y + 4.9, { align: "right" });
      } else {
        doc.text(content, x + 1.8, y + 4.9);
      }
      x += col.width;
    });

    y += rowHeight;
  });
}

function addPdfFooters(doc: JsPdfDoc) {
  const marginX = 12;
  const pageWidth = 297;
  const pageHeight = 210;
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i += 1) {
    doc.setPage(i);
    doc.setDrawColor(213, 222, 236);
    doc.setLineWidth(0.2);
    doc.line(marginX, pageHeight - 11.5, pageWidth - marginX, pageHeight - 11.5);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(100, 118, 145);
    doc.text(pdfSafeText("Pèlerinages Digital · Document généré automatiquement — Diocèse de Ziguinchor"), marginX, pageHeight - 7);
    doc.text(`Page ${i} / ${pageCount}`, pageWidth - marginX, pageHeight - 7, { align: "right" });
  }
}

export async function exportPilgrimsPdf(records: PilgrimRecord[], title: string, filenamePrefix: string, subtitle?: string) {
  if (!records.length) return;
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  renderPdfSection(doc, title, records, subtitle);
  addPdfFooters(doc);
  doc.save(`${filenamePrefix}-${new Date().toISOString().slice(0, 10)}.pdf`);
}

export async function exportPilgrimsGroupedPdf(
  groups: Array<{ title: string; subtitle?: string; records: PilgrimRecord[] }>,
  filenamePrefix: string,
) {
  const nonEmpty = groups.filter((g) => g.records.length > 0);
  if (!nonEmpty.length) return;
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  nonEmpty.forEach((group, index) => {
    if (index > 0) doc.addPage();
    renderPdfSection(doc, group.title, group.records, group.subtitle);
  });
  addPdfFooters(doc);
  doc.save(`${filenamePrefix}-${new Date().toISOString().slice(0, 10)}.pdf`);
}
