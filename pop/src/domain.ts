export const PILGRIMAGES = {
  POPENGUINE: {
    code: "POPENGUINE",
    name: "Pèlerinage marial de Popenguine",
    shortName: "Popenguine",
    place: "Popenguine",
    icon: "⛪",
    prefix: "POP-ZIG",
    transport: "choice",
    form: "long",
    firstYear: 2000,
    edition: (year: number) => 138 + year - 2026,
  },
  JMJ: {
    code: "JMJ",
    name: "JMJ diocésaines de Ziguinchor",
    shortName: "JMJ",
    place: "Casamance",
    icon: "🔥",
    prefix: "JMJ",
    transport: "bus",
    form: "short",
    firstYear: 2026,
    edition: (year: number) => 41 + year - 2026,
  },
  TEMENTO: {
    code: "TEMENTO",
    name: "Pèlerinage interdiocésain de Témento",
    shortName: "Témento",
    place: "Sanctuaire Notre-Dame de la Paix, Témento",
    icon: "🕊️",
    prefix: "TEM",
    transport: "bus",
    form: "short",
    firstYear: 2025,
    edition: (year: number) => 37 + year - 2025,
  },
  ENFANTS: {
    code: "ENFANTS",
    name: "Pèlerinage des enfants",
    shortName: "Enfants",
    place: "Sanctuaire marial d’Élinkine",
    icon: "⭐",
    prefix: "ENF",
    transport: "bus",
    form: "children",
    firstYear: 2026,
    edition: (_year: number) => null,
  },
} as const;

export type PilgrimageKey = keyof typeof PILGRIMAGES;
export type UserRole = "admin" | "paroisse" | "pelerin";
export type RegistrationStatus = "en_attente" | "validee" | "annulee";

export interface Parish {
  id: number;
  name: string;
  locality: string;
  deanery: string;
}

const parishRows: Array<[string, Array<[string, string]>]> = [
  ["Ziguinchor", [["Cathédrale Saint Antoine de Padoue", "Escale"], ["Notre-Dame des Pauvres", "Tilène"], ["Saint Benoît", "Néma"], ["Notre-Dame de l’Annonciation", "Niaguis"], ["Conversion Saint Paul", "Mandina"], ["Saint Thomas d’Aquin", "Kénia"], ["Saint Joseph", "Djifanghor"]]],
  ["Bignona", [["Notre-Dame de Lourdes", "Bignona"], ["Saint François d’Assise", "Elana"], ["Sainte Thérèse de l’Enfant Jésus", "Balandine"], ["Saint Martin de Porès", "Diouloulou"], ["Notre-Dame de la Joie", "Kafountine"], ["Saint Joseph Ouvrier", "Coubalan"], ["Saint Joseph", "Soutou"], ["Sainte Trinité", "Kadiamor"], ["Sainte Thérèse de l’Enfant Jésus", "Affiniam"], ["Sainte Anne", "Thionck-Essyl"]]],
  ["Oussouye", [["Sainte Thérèse de l’Enfant Jésus", "Oussouye"], ["Sacré-Cœur", "Mlomp"], ["Saint Joseph Calasanz", "Diembering"], ["Saint Joseph", "Niomoune"], ["Notre-Dame du Très Saint Rosaire", "Youtou"], ["Saint Jean Baptiste", "Cabrousse"], ["Saint Yves et Sainte Claire", "Elinkine"], ["Saint Laurent", "Eyoune"], ["Sainte Famille", "Diakène"]]],
  ["Brin", [["Notre-Dame de la Chandeleur", "Brin"], ["Marie-Reine du Monde", "Nyassia"], ["Saint Augustin", "Lyndiane"], ["Les Saints Martyrs de l’Ouganda", "Colobane"], ["Bon Pasteur", "Enampore"]]],
];

export const PARISHES: Parish[] = parishRows.flatMap(([deanery, rows], groupIndex) =>
  rows.map(([name, locality], index) => ({
    id: parishRows.slice(0, groupIndex).reduce((sum, group) => sum + group[1].length, 0) + index + 1,
    name,
    locality,
    deanery,
  })),
);

export interface PaymentDeclaration {
  mode: "wave" | "orange_money";
  ref: string;
  payer: string;
  amount: number;
  numberId: number;
  number: string;
  date: string;
  status: "pend" | "ok" | "rej" | "auto";
  reason?: string;
}

export interface PilgrimRecord {
  code: string;
  pel: PilgrimageKey;
  ed: number;
  nom: string;
  prenom: string;
  dob: string;
  tel: string;
  par: number;
  ceb?: string;
  sexe?: "M" | "F" | "";
  statut: RegistrationStatus;
  transport: "bus" | "bateau";
  paiement: string;
  at: string;
  uid?: string;
  wa?: string;
  email?: string;
  loc?: string;
  groupe?: string;
  heb?: boolean;
  repas?: boolean;
  mob?: boolean;
  enf?: boolean;
  allerg?: string;
  trait?: string;
  cu?: string;
  culien?: string;
  cutel?: string;
  cu2?: string;
  piece?: string;
  piecen?: string;
  photo?: string;
  geo?: { region?: string; dio?: string; parT?: string };
  tut?: Record<string, string | number | boolean>;
  dpay?: PaymentDeclaration;
  motif?: string;
  remoteSync?: "sent" | "pending";
}

export interface PaymentRecord {
  id: number;
  dbId?: number;
  date: string;
  code: string;
  type: string;
  montant: number;
  mode: string;
  ref?: string;
  note?: string;
  by?: string;
  nid?: number;
  vby?: string;
  ann?: boolean;
  rev?: number;
  auto?: boolean;
  verif?: boolean;
}

export interface PaymentNumber {
  id: number;
  slot: number;
  op: "wave" | "orange_money";
  num: string;
  label: string;
  cap: number;
  manual: boolean;
}

export interface AccountProfile {
  id: string;
  nom: string;
  role: UserRole;
  par?: number | null;
  email?: string;
  phone?: string;
  prenom?: string;
  nomFamille?: string;
}

export interface LocalMeta {
  open: boolean;
  tar: Record<string, number>;
  tarP: Record<string, Record<string, number>>;
  acc: Array<Record<string, string | number>>;
  ceb: Array<{ par: number; nom: string }>;
  pay: PaymentRecord[];
  seq: number;
  pn: PaymentNumber[];
  dn?: number;
  pub?: { pel?: string; ed?: number };
  win?: Record<string, { on?: boolean; start?: string; end?: string }>;
  vmode?: string;
  photoReq?: boolean;
  site?: string;
  openP?: Record<string, boolean>;
  ed?: Record<string, { dates?: string; theme?: string }>;
  [key: string]: unknown;
}

export const DEFAULT_META: LocalMeta = {
  open: true,
  tar: { badge: 0, transport: 0, hebergement: 0, repas: 0 },
  tarP: {},
  acc: [],
  ceb: [],
  pay: [],
  seq: 0,
  pn: [
    { id: 1, slot: 1, op: "orange_money", num: "", label: "", cap: 0, manual: false },
    { id: 2, slot: 2, op: "orange_money", num: "", label: "", cap: 0, manual: false },
    { id: 3, slot: 1, op: "wave", num: "", label: "", cap: 0, manual: false },
    { id: 4, slot: 2, op: "wave", num: "", label: "", cap: 0, manual: false },
  ],
};

export function normalizePhone(value: string): string {
  let digits = value.replace(/\D/g, "");
  if (digits.startsWith("00221")) digits = digits.slice(5);
  else if (digits.startsWith("221") && digits.length === 12) digits = digits.slice(3);
  return digits;
}

export function isValidSenegalPhone(value: string): boolean {
  return /^(7[05678]|3[03])\d{7}$/.test(normalizePhone(value));
}

export function calculateAge(date: string, year: number): number | null {
  if (!date) return null;
  const birth = new Date(date);
  if (Number.isNaN(birth.getTime())) return null;
  const reference = new Date(`${year}-05-23T00:00:00`);
  let age = reference.getFullYear() - birth.getFullYear();
  if (
    reference.getMonth() < birth.getMonth() ||
    (reference.getMonth() === birth.getMonth() && reference.getDate() < birth.getDate())
  ) {
    age -= 1;
  }
  return age;
}

export function editionNumber(pilgrimage: PilgrimageKey, year: number): number | null {
  const item = PILGRIMAGES[pilgrimage];
  if (year < item.firstYear) return null;
  return item.edition(year);
}

export function formatMoney(amount: number): string {
  return `${Math.round(amount).toLocaleString("fr-FR")} FCFA`;
}

export function formatPhone(value: string): string {
  const digits = normalizePhone(value);
  return digits.length === 9
    ? digits.replace(/(\d{2})(\d{3})(\d{2})(\d{2})/, "$1 $2 $3 $4")
    : value;
}

export function parishById(id: number): Parish | undefined {
  return PARISHES.find((parish) => parish.id === id);
}
