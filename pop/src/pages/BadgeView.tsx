import logoUrl from "../../assets/logo.png";
import {
  PARISHES,
  PILGRIMAGES,
  editionNumber,
  formatBadgeReference,
  resolvePilgrimageKey,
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

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return [29, 79, 159];
  const value = parseInt(clean, 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function getBadgeDatesAndTheme(
  record: PilgrimRecord,
  effectivePel: PilgrimageKey,
  campaign?: PilgrimageCampaign,
): { dates: string; theme: string } {
  const header = BADGE_HEADERS[effectivePel] || BADGE_HEADERS.POPENGUINE;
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
  const effectivePel = resolvePilgrimageKey(record.pel, campaign?.title);
  const pelConfig = PILGRIMAGES[effectivePel] || PILGRIMAGES.POPENGUINE;
  const header = BADGE_HEADERS[effectivePel] || BADGE_HEADERS.POPENGUINE;
  const edNo = editionNumber(effectivePel, record.ed);
  const { dates, theme } = getBadgeDatesAndTheme(record, effectivePel, campaign);
  const diocese = getDioceseLabel(record);
  const parish = getParishLabel(record);
  const parishWithCeb = record.ceb ? `${parish} · ${record.ceb}` : parish;
  const displayCode = formatBadgeReference(record.code, effectivePel);

  return (
    <article
      className="bg react-badge-preview"
      aria-label={`Badge pèlerin ${record.prenom} ${record.nom}`}
      style={{
        ["--badge-primary" as string]: pelConfig.hex,
        ["--badge-accent" as string]: pelConfig.accent,
      }}
    >
      <div className="bh">
        <div className="t1">
          <span className="pill">{edNo ? `${edNo}e ÉDITION` : `ÉDITION ${record.ed}`}</span>
          <span className="react-badge-code-tag">{pelConfig.shortName.toUpperCase()}</span>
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
        <img src={logoUrl} alt={`Logo ${pelConfig.shortName}`} />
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
      </div>

      <div className="bf">
        <div className="fd">
          <small>PRÉNOM(S)</small>
          <b>{record.prenom || "—"}</b>
        </div>
        <div className="fd">
          <small>NOM</small>
          <b>{record.nom || "—"}</b>
        </div>
        <div className="fd">
          <small>DIOCÈSE</small>
          <b className="s">{diocese}</b>
        </div>
        <div className="fd">
          <small>PAROISSE{record.ceb ? " · CEB" : ""}</small>
          <b className="s">{parishWithCeb}</b>
        </div>
      </div>

      <div className="bfo">
        <b>PÈLERIN</b>
        <span>N° {displayCode}</span>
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
  const effectivePel = resolvePilgrimageKey(record.pel, campaign?.title);
  const pelConfig = PILGRIMAGES[effectivePel] || PILGRIMAGES.POPENGUINE;
  const header = BADGE_HEADERS[effectivePel] || BADGE_HEADERS.POPENGUINE;
  const edNo = editionNumber(effectivePel, record.ed);
  const { dates, theme } = getBadgeDatesAndTheme(record, effectivePel, campaign);
  const diocese = getDioceseLabel(record);
  const parish = getParishLabel(record);
  const parishWithCeb = record.ceb ? `${parish} - ${record.ceb}` : parish;
  const displayCode = formatBadgeReference(record.code, effectivePel);

  const PRIMARY = hexToRgb(pelConfig.hex);
  const ACCENT = hexToRgb(pelConfig.accent);
  const DARK: [number, number, number] = [15, 31, 58];
  const MUTED: [number, number, number] = [91, 107, 122];

  // Outer card
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.35);
  doc.roundedRect(x, y, w, hh, 4, 4, "FD");

  // Edition pill
  doc.setFillColor(...PRIMARY);
  doc.roundedRect(x + 6, y + 4.2, 34, 6, 3, 3, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.8);
  doc.setTextColor(255, 255, 255);
  doc.text(sanitizePdfText(edNo ? `${edNo}e ÉDITION` : `ÉDITION ${record.ed}`), x + 23, y + 8.1, { align: "center" });

  // Pilgrimage short tag on the right
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.2);
  doc.setTextColor(...PRIMARY);
  doc.text(sanitizePdfText(pelConfig.shortName.toUpperCase()), x + w - 6, y + 8.1, { align: "right" });

  // Title & year
  doc.setTextColor(...DARK);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.4);
  doc.text(sanitizePdfText(header.b1), x + 6, y + 14.5);

  doc.setTextColor(...PRIMARY);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(17);
  doc.text(sanitizePdfText(header.b2), x + 6, y + 22.1);

  doc.setTextColor(...ACCENT);
  doc.setFont("helvetica", "bolditalic");
  doc.setFontSize(22);
  doc.text(String(record.ed), x + w - 6, y + 22.1, { align: "right" });

  // Hero band (soft tint derived from primary color)
  const heroBg: [number, number, number] = [
    Math.round(PRIMARY[0] * 0.09 + 255 * 0.91),
    Math.round(PRIMARY[1] * 0.09 + 255 * 0.91),
    Math.round(PRIMARY[2] * 0.09 + 255 * 0.91),
  ];
  doc.setFillColor(...heroBg);
  doc.rect(x + 0.2, y + 25, w - 0.4, 36, "F");

  const lh = 26;
  const lw = Math.min(26, lh * LOGO_ASPECT_RATIO);
  if (logoDataUrl) {
    try {
      doc.addImage(logoDataUrl, "PNG", x + 5, y + 31, lw, lh);
    } catch {
      // ignore logo render issue
    }
  }

  const photoDataUrl = await getPhotoJpegDataUrl(record.photo);
  const photoW = 22;
  const photoH = 28;
  const photoX = x + w - 5 - photoW;
  const photoY = y + 30;
  if (photoDataUrl) {
    try {
      doc.addImage(photoDataUrl, "JPEG", photoX, photoY, photoW, photoH);
      doc.setDrawColor(...PRIMARY);
      doc.setLineWidth(0.5);
      doc.rect(photoX, photoY, photoW, photoH);
    } catch {
      doc.setDrawColor(148, 163, 184);
      doc.setLineWidth(0.35);
      doc.rect(photoX, photoY, photoW, photoH);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(6);
      doc.setTextColor(...MUTED);
      doc.text("PHOTO", photoX + photoW / 2, photoY + photoH / 2 + 1.5, { align: "center" });
    }
  } else {
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.35);
    doc.rect(photoX, photoY, photoW, photoH);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6);
    doc.setTextColor(...MUTED);
    doc.text("PHOTO", photoX + photoW / 2, photoY + photoH / 2 + 1.5, { align: "center" });
  }

  // Dates & theme centered between logo and photo
  const centerStart = x + 5 + lw + 2;
  const centerEnd = photoX - 2;
  const maxWidth = Math.max(18, centerEnd - centerStart);
  const cx = (centerStart + centerEnd) / 2;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.2);
  doc.setTextColor(...DARK);
  const dateLines = (doc.splitTextToSize(sanitizePdfText(dates), maxWidth) as string[]).slice(0, 3);
  doc.setFont("helvetica", "italic");
  doc.setFontSize(6.8);
  const themeLines = theme
    ? (doc.splitTextToSize(sanitizePdfText(`"${theme}"`), maxWidth) as string[]).slice(0, 3)
    : [];

  let yy = y + 44 - (dateLines.length * 4.2 + themeLines.length * 3.1) / 2 + 2.6;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.2);
  doc.setTextColor(...PRIMARY);
  doc.text(dateLines, cx, yy, { align: "center" });
  yy += dateLines.length * 4.2 + 1.4;
  if (themeLines.length) {
    doc.setFont("helvetica", "italic");
    doc.setFontSize(6.6);
    doc.setTextColor(71, 85, 105);
    doc.text(themeLines, cx, yy, { align: "center" });
  }

  // 2-color pilgrimage stripe
  const stripeY = y + 61;
  doc.setFillColor(...PRIMARY);
  doc.rect(x + 0.15, stripeY, (w - 0.3) * 0.65, 2.2, "F");
  doc.setFillColor(...ACCENT);
  doc.rect(x + 0.15 + (w - 0.3) * 0.65, stripeY, (w - 0.3) * 0.35, 2.2, "F");

  // Fields (4 evenly spaced cards with clean clearance above footer)
  const fields: Array<[string, string, [number, number, number]]> = [
    ["PRÉNOM(S)", record.prenom || "-", PRIMARY],
    ["NOM", record.nom || "-", DARK],
    ["DIOCÈSE", diocese, PRIMARY],
    [record.ceb ? "PAROISSE / CEB" : "PAROISSE", parishWithCeb, ACCENT],
  ];

  const footerH = 14;
  const footerY = y + hh - footerH;
  const fieldX = x + 6;
  const fieldW = w - 12;
  const boxH = 8.2;
  const boxGap = 1.5;
  const startY = y + 65.8;

  fields.forEach(([label, value, color], k) => {
    const y2 = startY + k * (boxH + boxGap);
    doc.setFillColor(244, 247, 251);
    doc.setDrawColor(222, 229, 238);
    doc.setLineWidth(0.22);
    doc.roundedRect(fieldX, y2, fieldW, boxH, 1.4, 1.4, "FD");

    // Clean vertical accent bar inset inside the rounded card
    doc.setFillColor(...color);
    doc.roundedRect(fieldX + 1.4, y2 + 1.1, 1.2, boxH - 2.2, 0.4, 0.4, "F");

    const textX = fieldX + 4.4;
    const maxTextW = fieldW - 6.4;

    doc.setFont("helvetica", "bold");
    doc.setFontSize(5.1);
    doc.setTextColor(...MUTED);
    doc.text(sanitizePdfText(label), textX, y2 + 2.8);

    let fs = 9.4;
    let txt = sanitizePdfText(value);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(fs);
    doc.setTextColor(...DARK);
    while (doc.getTextWidth(txt) > maxTextW && fs > 5.8) {
      fs -= 0.35;
      doc.setFontSize(fs);
    }
    while (doc.getTextWidth(txt) > maxTextW && txt.length > 6) {
      txt = `${txt.slice(0, -4)}...`;
    }
    doc.text(txt, textX, y2 + 6.5);
  });

  // Pilgrimage-colored footer (flush top, rounded bottom corners)
  doc.setFillColor(...PRIMARY);
  doc.roundedRect(x, footerY, w, footerH, 4, 4, "F");
  doc.rect(x, footerY, w, 5, "F");
  doc.setFillColor(...ACCENT);
  doc.rect(x, footerY, w, 1.0, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.setTextColor(255, 255, 255);
  doc.text(sanitizePdfText("PÈLERIN"), x + 6.5, footerY + 9.2);

  doc.setFont("courier", "bold");
  doc.setFontSize(8);
  doc.text(sanitizePdfText(`N° ${displayCode}`), x + w - 6.5, footerY + 8.9, { align: "right" });

  // Outer border drawn last for crisp rounded corners
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.35);
  doc.roundedRect(x, y, w, hh, 4, 4, "S");
}

export async function downloadSingleBadgePdf(
  record: PilgrimRecord,
  campaign?: PilgrimageCampaign,
): Promise<void> {
  const [{ jsPDF }, logoDataUrl] = await Promise.all([import("jspdf"), getLogoPngDataUrl()]);
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: [100, 120] });
  await drawOfficialBadgePdf(doc, record, 0, 0, campaign, logoDataUrl);
  const effectivePel = resolvePilgrimageKey(record.pel, campaign?.title);
  doc.save(`badge-${formatBadgeReference(record.code, effectivePel)}.pdf`);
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
