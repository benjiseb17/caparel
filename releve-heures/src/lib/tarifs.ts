/**
 * Facturation Caparel (mode mandataire), appliquée aux heures réelles du mois.
 *
 * Les formules et constantes sont celles du simulateur d'aides
 * (src/simulateur/simulateur-aides-caparel.html, fonction `calc`), validées
 * métier. Si elles changent là-bas, elles doivent changer ici.
 *
 * La famille est l'employeur de l'intervenante. Ce qu'elle paie au total
 * (heures × tarif de sa tranche) se répartit entre :
 * - le salaire brut de l'intervenante ;
 * - les charges patronales, diminuées de l'exonération propre à la famille ;
 * - les frais de mandat Caparel (TTC), c'est-à-dire tout le reste.
 *
 * L'exonération ne change donc jamais le total payé par la famille : elle
 * déplace seulement la part entre charges et frais de mandat.
 */

export const SEMAINES_PAR_MOIS = 52 / 12;

/** Tarifs Caparel TTC de l'heure, selon le volume hebdomadaire. */
export const TRANCHES = [
  { code: "A", jusqua: 25, tarif: 35.5 },
  { code: "B", jusqua: 40, tarif: 34.5 },
  { code: "C", jusqua: Infinity, tarif: 33 },
] as const;

export type CodeTranche = (typeof TRANCHES)[number]["code"];

/** Salaire brut de l'heure, congés inclus, si TauxHoraire est vide. */
export const SALAIRE_BRUT_DEFAUT = 14;

const TAUX_CHARGES_PATRONALES = 0.47502;
const TAUX_EXONERATION_TOTALE = 0.2891;
const PLAFOND_EXONERATION_80_ANS = 254.44;
const DEDUCTION_PAR_HEURE = 2;
const TAUX_CHARGES_SALARIALES = 0.2187;

export type Exoneration = "totale" | "80ans" | "deduction";

export const LIBELLES_EXONERATION: Record<Exoneration, string> = {
  totale: "Totale (APA, PCH, invalidité)",
  "80ans": "80 ans et plus",
  deduction: "Déduction 2 €/h",
};

/** Valeur de la colonne Airtable `Exoneration` → code interne. Vide = déduction. */
export function lireExoneration(valeur: unknown): Exoneration {
  if (typeof valeur !== "string") return "deduction";
  if (valeur.startsWith("Totale")) return "totale";
  if (valeur.startsWith("80")) return "80ans";
  return "deduction";
}

const arrondi = (n: number) => Math.round(n * 100) / 100;

/** Tranche tarifaire d'après la moyenne hebdomadaire des heures du mois. */
export function trancheDuMois(heuresMois: number) {
  const parSemaine = heuresMois / SEMAINES_PAR_MOIS;
  return TRANCHES.find((t) => parSemaine <= t.jusqua) ?? TRANCHES[2];
}

export type LigneSalaire = {
  heures: number;
  /** Salaire brut de l'heure de l'intervenante (TauxHoraire). */
  brutHoraire: number;
};

export type DetailFacture = {
  heures: number;
  heuresParSemaine: number;
  tranche: CodeTranche;
  tarif: number;
  /** Ce que paie la famille au total, TTC. */
  totalTTC: number;
  salaireBrut: number;
  /** Charges patronales après exonération. */
  chargesPatronales: number;
  reductionCharges: number;
  /** Libellé des charges du simulateur : « exonérées », « déduction de 2 €/h »… */
  libelleCharges: string;
  fraisMandatTTC: number;
  tva: number;
  /** Le chiffre d'affaires de Caparel. */
  fraisMandatHT: number;
};

/**
 * Facture d'une famille sur un mois. Plusieurs intervenantes peuvent y avoir
 * travaillé, chacune avec son taux : les salaires se calculent ligne par
 * ligne, la tranche et l'exonération au niveau de la famille (l'employeur).
 */
export function facturerFamille(
  lignes: LigneSalaire[],
  exoneration: Exoneration
): DetailFacture {
  const heures = lignes.reduce((t, l) => t + l.heures, 0);
  const tranche = trancheDuMois(heures);
  const totalTTC = heures * tranche.tarif;

  const salaireBrut = lignes.reduce((t, l) => t + l.heures * l.brutHoraire, 0);
  const exonerationTotale = salaireBrut * TAUX_EXONERATION_TOTALE;
  const reduction =
    exoneration === "totale"
      ? exonerationTotale
      : exoneration === "80ans"
        ? Math.max(
            Math.min(exonerationTotale, PLAFOND_EXONERATION_80_ANS),
            DEDUCTION_PAR_HEURE * heures
          )
        : DEDUCTION_PAR_HEURE * heures;
  const chargesPatronales = salaireBrut * TAUX_CHARGES_PATRONALES - reduction;
  const libelleCharges =
    exoneration === "totale"
      ? "exonérées"
      : exoneration === "80ans"
        ? exonerationTotale > PLAFOND_EXONERATION_80_ANS
          ? "exonération 80 ans plafonnée"
          : "exonérées, 80 ans et plus"
        : "déduction de 2 €/h";

  const fraisMandatTTC = totalTTC - salaireBrut - chargesPatronales;
  const tva = fraisMandatTTC / 6;

  return {
    heures: arrondi(heures),
    heuresParSemaine: arrondi(heures / SEMAINES_PAR_MOIS),
    tranche: tranche.code,
    tarif: tranche.tarif,
    totalTTC: arrondi(totalTTC),
    salaireBrut: arrondi(salaireBrut),
    chargesPatronales: arrondi(chargesPatronales),
    reductionCharges: arrondi(reduction),
    libelleCharges,
    fraisMandatTTC: arrondi(fraisMandatTTC),
    tva: arrondi(tva),
    fraisMandatHT: arrondi(fraisMandatTTC - tva),
  };
}

/** Salaire net estimé (charges salariales moyennes du simulateur). */
export function salaireNet(salaireBrut: number) {
  return arrondi(salaireBrut * (1 - TAUX_CHARGES_SALARIALES));
}

// ---------------------------------------------------------------------------
// Aides : APA et crédit d'impôt, pour le reste à charge de la famille.
// Recopié du simulateur (constantes GIR, MTP, S1, S2, fonction apaPart, et le
// calcul du crédit d'impôt de `calc`). Ne pas modifier ici seulement.
// ---------------------------------------------------------------------------

const PLAFONDS_GIR: Record<number, number> = { 1: 2080.33, 2: 1682.3, 3: 1215.99, 4: 811.52 };
const MTP = 1288.13;
const S1 = 933.89;
const S2 = 3439.31;
/** Revenus pris par défaut, comme le simulateur, si la colonne est vide. */
export const REVENUS_DEFAUT = 1800;

/** Participation de la famille au plan d'aide APA (barème 2026 ou 2027). */
function apaPart(R: number, plan: number, annee: number) {
  if (plan <= 0 || R <= S1) return 0;
  if (R >= S2) return 0.9 * plan;
  const r = (R - S1) / (S2 - S1);
  const b = annee === 2027 ? [0.4 * MTP, 0.63 * MTP] : [0.317 * MTP, 0.498 * MTP];
  const k = annee === 2027 ? [1.5 - 0.5 * r, 0.2 + 0.8 * r, 0.1 + 0.9 * r] : [1, 0.4 + 0.6 * r, 0.2 + 0.8 * r];
  const A1 = Math.min(plan, b[0]);
  const A2 = Math.max(0, Math.min(plan, b[1]) - b[0]);
  const A3 = Math.max(0, plan - b[1]);
  return Math.min(0.9 * plan, 0.9 * r * (A1 * k[0] + A2 * k[1] + A3 * k[2]));
}

export type ProfilAides = {
  /** 1 à 4, ou 0 si GIR 5-6 ou non renseigné (pas d'APA). */
  gir: number;
  girRenseigne: boolean;
  /** Revenus nets mensuels du foyer. */
  revenus: number;
  /** Département, lu dans le code postal de l'adresse ("92", "75"…). */
  dept: string;
  /** Heures accordées par la décision APA ; 0 = toutes les heures. */
  heuresApa: number;
};

export type DetailAides = {
  apa: number;
  creditImpot: number;
  resteACharge: number;
  resteParHeure: number;
  /** Plafond annuel du crédit d'impôt atteint. */
  plafondAtteint: boolean;
};

/** Valeur Airtable « GIR 2 » → 2 ; « GIR 5-6 » ou vide → 0. */
export function lireGir(valeur: unknown): { gir: number; renseigne: boolean } {
  if (typeof valeur !== "string" || !valeur) return { gir: 0, renseigne: false };
  const n = Number(valeur.replace(/\D/g, "").slice(0, 1));
  return { gir: n >= 1 && n <= 4 ? n : 0, renseigne: true };
}

/** Département d'après le premier code postal trouvé dans l'adresse. */
export function deptDeLAdresse(adresse: unknown): string {
  const m = typeof adresse === "string" ? adresse.match(/\b(\d{2})\d{3}\b/) : null;
  return m ? m[1] : "";
}

/**
 * Reste à charge d'une famille sur le mois, comme le simulateur : facture,
 * moins l'APA (si GIR 1 à 4), moins le crédit d'impôt de 50 % en moyenne
 * mensuelle, plafonné. Hypothèses du simulateur par défaut : personne seule,
 * de 65 ans ou plus, pas de première année d'emploi ni de carte d'invalidité.
 */
export function aidesFamille(
  facture: { totalTTC: number; heures: number },
  profil: ProfilAides,
  mois: Date
): DetailAides {
  const { totalTTC: cout, heures: H } = facture;
  const annee = mois >= new Date(2027, 0, 1) ? 2027 : 2026;

  const apaH = profil.dept === "92" ? 14 : 22.04;
  const apaHrs = profil.heuresApa > 0 ? Math.min(profil.heuresApa, H) : H;
  const plan = profil.gir >= 1 ? Math.min(apaHrs * apaH, PLAFONDS_GIR[profil.gir]) : 0;
  const apa = plan - apaPart(profil.revenus, plan, annee);

  const plafondFiscal = Math.min(12000 + 1500, 15000);
  const baseAnnuelle = Math.max(0, cout - apa) * 12;
  const creditImpot = (0.5 * Math.min(baseAnnuelle, plafondFiscal)) / 12;
  const reste = Math.max(0, cout - apa - creditImpot);

  return {
    apa: arrondi(apa),
    creditImpot: arrondi(creditImpot),
    resteACharge: arrondi(reste),
    resteParHeure: H > 0 ? arrondi(reste / H) : 0,
    plafondAtteint: baseAnnuelle > plafondFiscal,
  };
}
