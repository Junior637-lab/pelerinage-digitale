import { DEFAULT_META, type LocalMeta, type PilgrimRecord } from "./domain";

const PILGRIMS_KEY = "pop_prod1";
const META_KEY = "pop_meta2";
const THEME_KEY = "pop_theme";
const DRAFT_KEY = "pop_reg_draft_v1";
const DEMO_KEY = "pop_demo_mode";

function parseStored<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(key);
    return value ? (JSON.parse(value) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function readPilgrims(): PilgrimRecord[] {
  const value = parseStored<unknown>(PILGRIMS_KEY, []);
  if (!Array.isArray(value)) return [];
  return (value as PilgrimRecord[]).filter((r) => !/-DEMO\d+$/i.test(String(r?.code || "")));
}

export function readMeta(): LocalMeta {
  const stored = parseStored<Partial<LocalMeta>>(META_KEY, {});
  return {
    ...DEFAULT_META,
    ...stored,
    tar: { ...DEFAULT_META.tar, ...stored.tar },
    tarP: stored.tarP || {},
    acc: Array.isArray(stored.acc) ? stored.acc : [],
    ceb: Array.isArray(stored.ceb) ? stored.ceb : [],
    pay: Array.isArray(stored.pay) ? stored.pay : [],
    seq: Number(stored.seq) || 0,
    pn: DEFAULT_META.pn.map((slot) => {
      const saved = Array.isArray(stored.pn) ? stored.pn.find((number) => number.id === slot.id) : undefined;
      return saved ? { ...slot, ...saved } : slot;
    }),
    pnlog: Array.isArray(stored.pnlog) ? stored.pnlog.slice(-30) : [],
    pnlast: stored.pnlast && typeof stored.pnlast === "object" ? stored.pnlast as LocalMeta["pnlast"] : {},
    dn: Number(stored.dn) || 0,
  };
}

export function writePilgrims(records: PilgrimRecord[]): void {
  localStorage.setItem(PILGRIMS_KEY, JSON.stringify(records));
}

export function writeMeta(meta: LocalMeta): void {
  localStorage.setItem(META_KEY, JSON.stringify(meta));
}

export function readTheme(): string {
  return localStorage.getItem(THEME_KEY) || "auto";
}

export function writeTheme(theme: string): void {
  localStorage.setItem(THEME_KEY, theme);
}

export function readDraft<T>(fallback: T): T {
  return parseStored<T>(DRAFT_KEY, fallback);
}

export function writeDraft<T>(value: T): void {
  localStorage.setItem(DRAFT_KEY, JSON.stringify(value));
}

export function clearDraft(): void {
  localStorage.removeItem(DRAFT_KEY);
}

export function readDemoMode(): boolean {
  try {
    return localStorage.getItem(DEMO_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeDemoMode(value: boolean): void {
  localStorage.setItem(DEMO_KEY, value ? "1" : "0");
}
