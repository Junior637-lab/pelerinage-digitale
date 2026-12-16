import { PARISHES, PILGRIMAGES, formatPhone, type PilgrimRecord } from "../domain";

export function canonicalPilgrimStatus(status: string): string {
  if (status === "validee" || status === "valide") return "Validée";
  if (status === "verifie_ceb") return "Vérifiée CEB";
  if (status === "a_corriger") return "À corriger";
  if (status === "refuse") return "Rejetée";
  if (status === "annule" || status === "annulee") return "Annulée";
  if (status === "brouillon") return "Brouillon";
  return "En attente";
}

function buildRows(records: PilgrimRecord[]) {
  return records.map((r) => ({
    Code: r.code,
    Nom: r.nom,
    Prénom: r.prenom,
    "Date de naissance": r.dob,
    Sexe: r.sexe || "",
    Téléphone: formatPhone(r.tel),
    "Pièce d'identité": [r.piece, r.piecen].filter(Boolean).join(" ") || "—",
    Paroisse: PARISHES.find((p) => p.id === r.par)?.name || `Paroisse #${r.par}`,
    CEB: r.ceb || "—",
    Pèlerinage: PILGRIMAGES[r.pel]?.shortName || r.pel,
    Édition: r.ed,
    Transport: r.transport,
    "Mode paiement": r.dpay?.mode === "wave" ? "Wave" : r.dpay?.mode === "orange_money" ? "Orange Money" : r.paiement,
    "Réf. paiement": r.dpay?.ref || "—",
    "Statut paiement": r.dpay?.status === "ok" ? "Reçu/Confirmé" : r.dpay?.status === "rej" ? "Rejeté" : r.dpay ? "En attente" : "Non déclaré",
    "Date d'inscription": new Date(r.at).toLocaleDateString("fr-FR"),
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
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName.slice(0, 31));
  XLSX.writeFile(workbook, `${filenamePrefix}-${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export async function exportPilgrimsPdf(records: PilgrimRecord[], title: string, filenamePrefix: string) {
  if (!records.length) return;
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ orientation: "landscape" });
  let y = 16;

  const drawHeader = () => {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.text(title, 14, y);
    y += 6;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.text(`Exporté le ${new Date().toLocaleString("fr-FR")} · ${records.length} pèlerin(s)`, 14, y);
    y += 8;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.text("N°  Code                Nom & Prénom                 Téléphone      CEB                    Paiement         Date         Statut", 14, y);
    y += 4;
    doc.line(14, y, 282, y);
    y += 5;
    doc.setFont("helvetica", "normal");
  };

  drawHeader();
  records.forEach((r, idx) => {
    if (y > 192) {
      doc.addPage();
      y = 16;
      drawHeader();
    }
    const payLabel = r.dpay?.mode === "wave" ? "Wave" : r.dpay?.mode === "orange_money" ? "OM" : r.paiement;
    const payState = r.dpay?.status === "ok" ? "OK" : r.dpay?.status === "rej" ? "Rej" : "Att";
    const line = [
      String(idx + 1).padEnd(4),
      r.code.slice(0, 18).padEnd(20),
      `${r.nom} ${r.prenom}`.slice(0, 27).padEnd(29),
      formatPhone(r.tel).slice(0, 13).padEnd(15),
      (r.ceb || "—").slice(0, 21).padEnd(23),
      `${payLabel}(${payState})`.slice(0, 15).padEnd(17),
      new Date(r.at).toLocaleDateString("fr-FR").padEnd(13),
      canonicalPilgrimStatus(r.statut),
    ].join("");
    doc.text(line, 14, y);
    y += 5.5;
  });

  doc.save(`${filenamePrefix}-${new Date().toISOString().slice(0, 10)}.pdf`);
}
