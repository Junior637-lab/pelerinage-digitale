import logoUrl from "../../assets/logo.png";
import {
  PARISHES,
  PILGRIMAGES,
  editionNumber,
  type PilgrimageCampaign,
  type PilgrimageKey,
  type PilgrimRecord,
} from "../domain";

const LOGO_ASPECT_RATIO = 1.066;

const BADGE_HEADERS: Record<PilgrimageKey, { b1: string; b2: string; defaultDates: string }> = {
  POPENGUINE: {
    b1: "PÈLERINAGE MARIAL DE",
    b2: "POPENGUINE",
    defaultDates: "Pentecôte",
  },
  JMJ: {
    b1: "JMJ DIOCÉSAINES DE",
    b2: "ZIGUINCHOR",
    defaultDates: "Édition diocésaine",
  },
  TEMENTO: {
    b1: "PÈLERINAGE INTERDIOCÉSAIN DE",
    b2: "TÉMENTO",
    defaultDates: "Sanctuaire Notre-Dame de la Paix",
  },
  ENFANTS: {
    b1: "PÈLERINAGE DES ENFANTS",
    b2: "ÉLINKINE",
    defaultDates: "Sanctuaire d’Élinkine",
  },
};

function sanitizePdfText(value: unknown): string {
  return String(value ?? "")
    .replace(/œ/g, "oe")
    .replace(/Œ/g, "OE")
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/…/g, "...")
    .replace(/[^\x20-\xFF]/g, " ");
}

function getDioceseLabel(record: PilgrimRecord): string {
  return record.geo?.dio || "Diocèse de Ziguinchor";
}

function getParishLabel(record: PilgrimRecord): string {
  if (record.geo?.parT) return record.geo.parT;
  const parish = PARISHES.find((p) => p.id === record.par);
  if (parish) return `${parish.name} — ${parish.locality}`;
  return `Paroisse #${record.par}`;
}

function findCampaignForRecord(
  record: PilgrimRecord,
  campaigns?: PilgrimageCampaign[],
): PilgrimageCampaign | undefined {
  if (!campaigns?.length) return undefined;
  if (record.campaignId) {
    const byId = campaigns.find((c) => c.id === record.campaignId);
    if (byId) return byId;
  }
  return campaigns.find((c) => c.pel === record.pel && c.edition_year === record.ed);
}

function getBadgeDatesAndTheme(
  record: PilgrimRecord,
  campaign?: PilgrimageCampaign,
): { dates: string; theme: string } {
  const header = BADGE_HEADERS[record.pel] || BADGE_HEADERS.POPENGUINE;
  const dates = campaign?.important_dates?.trim() || `${header.defaultDates} ${record.ed}`;
  const theme = campaign?.description?.trim()
    ? campaign.description.trim().slice(0, 72)
    : "";
  return { dates, theme };
}

function loadImageAsDataUrl(src: string, format: "image/png" | "image/jpeg"): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth || img.width || 300;
      canvas.height = img.naturalHeight || img.height || 300;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        reject(new Error("Canvas indisponible."));
        return;
      }
      if (format === "image/jpeg") {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      try {
        resolve(canvas.toDataURL(format, format === "image/jpeg" ? 0.85 : undefined));
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error("Chargement d’image impossible."));
    img.src = src;
  });
}

let cachedLogoDataUrl: string | null = null;
async function getLogoPngDataUrl(): Promise<string | null> {
  if (cachedLogoDataUrl) return cachedLogoDataUrl;
  try {
    cachedLogoDataUrl = await loadImageAsDataUrl(logoUrl, "image/png");
    return cachedLogoDataUrl;
  } catch {
    return null;
  }
}

async function getPhotoJpegDataUrl(photo: string | undefined): Promise<string | null> {
  if (!photo || typeof photo !== "string") return null;
  if (/^data:image\/jpeg/i.test(photo)) return photo;
  try {
    return await loadImageAsDataUrl(photo, "image/jpeg");
  } catch {
    return null;
  }
}

export function PilgrimBadge({
  record,
  campaign,
}: {
  record: PilgrimRecord;
  campaign?: PilgrimageCampaign;
}) {
  const header = BADGE_HEADERS[record.pel] || BADGE_HEADERS.POPENGUINE;
  const edNo = editionNumber(record.pel, record.ed);
  const { dates, theme } = getBadgeDatesAndTheme(record, campaign);
  const diocese = getDioceseLabel(record);
  const parish = getParishLabel(record);
  const parishWithCeb = record.ceb ? `${parish} · ${record.ceb}` : parish;

  return (
    <article className="bg react-badge-preview" aria-label={`Badge pèlerin ${record.prenom} ${record.nom}`}>
      <div className="bh">
        <div className="t1">
          <span className="pill">{edNo ? `${edNo}e ÉDITION` : `ÉDITION ${record.ed}`}</span>
        </div>
        <div className="t2">
          <div>
            <small>{header.b1}</small>
            <b>{header.b2}</b>
          </div>
          <em>{record.ed}</em>
        </div>
      </div>

      <div className="bhero">
        <img src={logoUrl} alt={`Logo ${PILGRIMAGES[record.pel].shortName}`} />
        <div className="hx">
          <b>{dates}</b>
          {theme && <p>« {theme} »</p>}
        </div>
        {record.photo ? (
          <img className="bpic" src={record.photo} alt={`${record.prenom} ${record.nom}`} />
        ) : (
          <div className="react-badge-photo-empty" aria-hidden="true">
            PHOTO
          </div>
        )}
      </div>

      <div className="bst" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </div>

      <div className="bf">
        <div className="fd" style={{ ["--k" as string]: "#8e1f8e" }}>
          <small>PRÉNOM(S)</small>
          <b>{record.prenom || "—"}</b>
        </div>
        <div className="fd" style={{ ["--k" as string]: "#1e9bd7" }}>
          <small>NOM</small>
          <b>{record.nom || "—"}</b>
        </div>
        <div className="fd" style={{ ["--k" as string]: "#3aa935" }}>
          <small>DIOCÈSE</small>
          <b className="s">{diocese}</b>
        </div>
        <div className="fd" style={{ ["--k" as string]: "#e0a800" }}>
          <small>PAROISSE{record.ceb ? " · CEB" : ""}</small>
          <b className="s">{parishWithCeb}</b>
        </div>
      </div>

      <div className="bfo">
        <b>PÈLERIN</b>
        <span>N° {record.code}</span>
      </div>
    </article>
  );
}

type JsPdfInstance = InstanceType<typeof import("jspdf").jsPDF>;

async function drawOfficialBadgePdf(
  doc: JsPdfInstance,
  record: PilgrimRecord,
  x: number,
  y: number,
  campaign: PilgrimageCampaign | undefined,
  logoDataUrl: string | null,
) {
  const w = 100;
  const hh = 120;
  const header = BADGE_HEADERS[record.pel] || BADGE_HEADERS.POPENGUINE;
  const edNo = editionNumber(record.pel, record.ed);
  const { dates, theme } = getBadgeDatesAndTheme(record, campaign);
  const diocese = getDioceseLabel(record);
  const parish = getParishLabel(record);
  const parishWithCeb = record.ceb ? `${parish} - ${record.ceb}` : parish;

  const PU: [number, number, number] = [142, 31, 142];
  const BL: [number, number, number] = [30, 155, 215];
  const GR: [number, number, number] = [58, 169, 53];
  const YE: [number, number, number] = [224, 168, 0];
  const RD: [number, number, number] = [227, 6, 19];
  const STRIPE: Array<[number, number, number]> = [PU, BL, GR, RD];

  // Outer card
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(190, 200, 210);
  doc.setLineWidth(0.3);
  doc.roundedRect(x, y, w, hh, 4, 4, "FD");

  // Edition pill
  doc.setFillColor(...BL);
  doc.roundedRect(x + 6, y + 4, 34, 6, 3, 3, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.2);
  doc.setTextColor(255, 255, 255);
  doc.text(sanitizePdfText(edNo ? `${edNo}e ÉDITION` : `ÉDITION ${record.ed}`), x + 23, y + 8.1, { align: "center" });

  // Title & year
  doc.setTextColor(...PU);
  doc.setFontSize(6.5);
  doc.text(sanitizePdfText(header.b1), x + 6, y + 14.5);

  doc.setTextColor(...BL);
  doc.setFontSize(17.5);
  doc.text(sanitizePdfText(header.b2), x + 6, y + 22.3);

  doc.setTextColor(...YE);
  doc.setFont("helvetica", "bolditalic");
  doc.setFontSize(22.5);
  doc.text(String(record.ed), x + w - 6, y + 22.3, { align: "right" });

  // Hero band
  doc.setFillColor(251, 246, 226);
  doc.rect(x + 0.15, y + 25, w - 0.3, 38, "F");

  const lh = 28;
  const lw = Math.min(28, lh * LOGO_ASPECT_RATIO);
  if (logoDataUrl) {
    try {
      doc.addImage(logoDataUrl, "PNG", x + 5, y + 30, lw, lh);
    } catch {
      // ignore logo render issue
    }
  }

  const photoDataUrl = await getPhotoJpegDataUrl(record.photo);
  const photoW = 22;
  const photoH = 28;
  if (photoDataUrl) {
    try {
      doc.addImage(photoDataUrl, "JPEG", x + w - 5 - photoW, y + 30, photoW, photoH);
      doc.setDrawColor(190, 200, 210);
      doc.setLineWidth(0.3);
      doc.rect(x + w - 5 - photoW, y + 30, photoW, photoH);
    } catch {
      doc.setDrawColor(180, 190, 200);
      doc.setLineWidth(0.3);
      doc.rect(x + w - 5 - photoW, y + 30, photoW, photoH);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(6);
      doc.setTextColor(110, 120, 130);
      doc.text("PHOTO", x + w - 5 - photoW / 2, y + 45, { align: "center" });
    }
  } else {
    doc.setDrawColor(180, 190, 200);
    doc.setLineWidth(0.3);
    doc.rect(x + w - 5 - photoW, y + 30, photoW, photoH);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6);
    doc.setTextColor(110, 120, 130);
    doc.text("PHOTO", x + w - 5 - photoW / 2, y + 45, { align: "center" });
  }

  // Dates & theme centered between logo and photo
  const centerStart = x + 5 + lw + 2;
  const centerEnd = x + w - 5 - photoW - 2;
  const maxWidth = Math.max(18, centerEnd - centerStart);
  const cx = (centerStart + centerEnd) / 2;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(...PU);
  const dateLines = doc.splitTextToSize(sanitizePdfText(dates), maxWidth) as string[];
  doc.setFont("helvetica", "italic");
  doc.setFontSize(7);
  const themeLines = theme
    ? (doc.splitTextToSize(sanitizePdfText(`"${theme}"`), maxWidth) as string[]).slice(0, 3)
    : [];

  let yy = y + 44 - (dateLines.length * 4.4 + themeLines.length * 3.2) / 2 + 2.8;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(...PU);
  doc.text(dateLines.slice(0, 3), cx, yy, { align: "center" });
  yy += Math.min(3, dateLines.length) * 4.4 + 1.5;
  if (themeLines.length) {
    doc.setFont("helvetica", "italic");
    doc.setFontSize(6.8);
    doc.setTextColor(74, 85, 96);
    doc.text(themeLines, cx, yy, { align: "center" });
  }

  // 4-color stripe
  STRIPE.forEach((col, k) => {
    doc.setFillColor(...col);
    doc.rect(x + (k * w) / 4, y + 63, w / 4, 2.2, "F");
  });

  // Fields
  const fields: Array<[string, string, [number, number, number]]> = [
    ["PRÉNOM(S)", record.prenom || "-", PU],
    ["NOM", record.nom || "-", BL],
    ["DIOCÈSE", diocese, GR],
    [record.ceb ? "PAROISSE / CEB" : "PAROISSE", parishWithCeb, YE],
  ];

  fields.forEach(([label, value, color], k) => {
    const y2 = y + 67.5 + k * 9.8;
    doc.setFillColor(243, 246, 249);
    doc.roundedRect(x + 6, y2, w - 12, 9.2, 1.5, 1.5, "F");
    doc.setFillColor(...color);
    doc.rect(x + 6, y2, 1.4, 9.2, "F");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(5.5);
    doc.setTextColor(91, 107, 122);
    doc.text(sanitizePdfText(label), x + 10, y2 + 3);

    let fs = 10.5;
    let txt = sanitizePdfText(value);
    doc.setFontSize(fs);
    doc.setTextColor(20, 32, 43);
    while (doc.getTextWidth(txt) > w - 22 && fs > 5.5) {
      fs -= 0.5;
      doc.setFontSize(fs);
    }
    while (doc.getTextWidth(txt) > w - 22 && txt.length > 6) {
      txt = `${txt.slice(0, -4)}...`;
    }
    doc.text(txt, x + 10, y2 + 7.4);
  });

  // Green footer
  doc.setFillColor(...GR);
  doc.roundedRect(x, y + hh - 16, w, 16, 4, 4, "F");
  doc.setFillColor(255, 255, 255);
  doc.rect(x + 0.2, y + hh - 16, w - 0.4, 4, "F");
  doc.setFillColor(...GR);
  doc.rect(x + 0.2, y + hh - 12, w - 0.4, 11.8, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(14.5);
  doc.setTextColor(255, 255, 255);
  doc.text(sanitizePdfText("PÈLERIN"), x + 7, y + hh - 4.3);

  doc.setFont("courier", "bold");
  doc.setFontSize(8.2);
  doc.text(sanitizePdfText(`N° ${record.code}`), x + w - 6, y + hh - 4.5, { align: "right" });
}

export async function downloadSingleBadgePdf(
  record: PilgrimRecord,
  campaign?: PilgrimageCampaign,
): Promise<void> {
  const [{ jsPDF }, logoDataUrl] = await Promise.all([import("jspdf"), getLogoPngDataUrl()]);
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: [100, 120] });
  await drawOfficialBadgePdf(doc, record, 0, 0, campaign, logoDataUrl);
  doc.save(`badge-${record.code}.pdf`);
}

async function buildBadgesBatchDocument(
  records: PilgrimRecord[],
  campaigns?: PilgrimageCampaign[],
): Promise<JsPdfInstance> {
  const [{ jsPDF }, logoDataUrl] = await Promise.all([import("jspdf"), getLogoPngDataUrl()]);
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const positions: Array<[number, number]> = [
    [4, 15],
    [106, 15],
    [4, 152],
    [106, 152],
  ];
  const cardW = 100;
  const cardH = 120;
  const totalPages = Math.ceil(records.length / 4);

  const drawCutSheetHeader = (pageIndex: number) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      sanitizePdfText(
        `Planche de badges à découper (4 par page · format 100×120 mm) — Page ${pageIndex + 1}/${totalPages}`,
      ),
      105,
      8.5,
      { align: "center" },
    );
    doc.text(
      sanitizePdfText("Découpez le long des traits pointillés (imprimer à l'échelle 100 % / taille réelle)."),
      105,
      286,
      { align: "center" },
    );
  };

  const drawCutMarks = (x: number, y: number) => {
    doc.saveGraphicsState();
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.25);
    doc.setLineDashPattern([2, 2], 0);
    doc.roundedRect(x - 0.5, y - 0.5, cardW + 1, cardH + 1, 4.2, 4.2, "S");
    doc.setLineDashPattern([], 0);
    doc.setDrawColor(71, 85, 105);
    doc.setLineWidth(0.35);
    const tick = 2.6;
    // Top-left
    doc.line(x - tick, y - 0.5, x - 0.8, y - 0.5);
    doc.line(x - 0.5, y - tick, x - 0.5, y - 0.8);
    // Top-right
    doc.line(x + cardW + 0.8, y - 0.5, x + cardW + tick, y - 0.5);
    doc.line(x + cardW + 0.5, y - tick, x + cardW + 0.5, y - 0.8);
    // Bottom-left
    doc.line(x - tick, y + cardH + 0.5, x - 0.8, y + cardH + 0.5);
    doc.line(x - 0.5, y + cardH + 0.8, x - 0.5, y + cardH + tick);
    // Bottom-right
    doc.line(x + cardW + 0.8, y + cardH + 0.5, x + cardW + tick, y + cardH + 0.5);
    doc.line(x + cardW + 0.5, y + cardH + 0.8, x + cardW + 0.5, y + cardH + tick);
    doc.restoreGraphicsState();
  };

  for (let i = 0; i < records.length; i++) {
    const pageIndex = Math.floor(i / 4);
    if (i > 0 && i % 4 === 0) doc.addPage();
    if (i % 4 === 0) drawCutSheetHeader(pageIndex);
    const [x, y] = positions[i % 4];
    const campaign = findCampaignForRecord(records[i], campaigns);
    await drawOfficialBadgePdf(doc, records[i], x, y, campaign, logoDataUrl);
    drawCutMarks(x, y);
  }
  return doc;
}

export async function downloadBadgesBatchPdf(
  records: PilgrimRecord[],
  campaigns?: PilgrimageCampaign[],
  filename?: string,
): Promise<void> {
  if (!records.length) return;
  const doc = await buildBadgesBatchDocument(records, campaigns);
  doc.save(filename || `badges-pelerins-${new Date().toISOString().slice(0, 10)}.pdf`);
}

export async function printBadgesBatchPdf(
  records: PilgrimRecord[],
  campaigns?: PilgrimageCampaign[],
  filename?: string,
): Promise<"opened" | "downloaded"> {
  if (!records.length) return "opened";
  const doc = await buildBadgesBatchDocument(records, campaigns);
  doc.autoPrint();
  const blob = doc.output("blob");
  const url = URL.createObjectURL(blob);
  const win = window.open(url, "_blank", "noopener,noreferrer");
  if (!win) {
    URL.revokeObjectURL(url);
    doc.save(filename || `planches-badges-${new Date().toISOString().slice(0, 10)}.pdf`);
    return "downloaded";
  }
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return "opened";
}
