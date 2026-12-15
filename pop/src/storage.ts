import { DEFAULT_META, type LocalMeta, type PilgrimRecord } from "./domain";

const PILGRIMS_KEY = "pop_prod1";
const META_KEY = "pop_meta2";
const THEME_KEY = "pop_theme";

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
  return Array.isArray(value) ? (value as PilgrimRecord[]) : [];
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
