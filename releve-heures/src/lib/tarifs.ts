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
