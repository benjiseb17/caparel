// Origine d'une demande ou d'une candidature (d'où vient la personne).
// Les valeurs viennent du navigateur : on les nettoie et on limite leur taille.
export type Attribution = {
  source?: string;
  support?: string;
  campagne?: string;
  pageEntree?: string;
  pageFormulaire?: string;
  referrer?: string;
};

const CLES: (keyof Attribution)[] = [
  "source",
  "support",
  "campagne",
  "pageEntree",
  "pageFormulaire",
  "referrer",
];

function propre(valeur: unknown) {
  if (typeof valeur !== "string") return "";
  // eslint-disable-next-line no-control-regex
  return valeur.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 200);
}

export function lireAttribution(
  lire: (cle: string) => unknown
): Attribution {
  const resultat: Attribution = {};
  for (const cle of CLES) resultat[cle] = propre(lire(cle));
  return resultat;
}

// Une seule colonne Airtable « Source » (tables Leads et Candidatures), lisible d'un coup d'œil :
//   « Google Ads — arrivée : /aide-a-domicile/paris/ »
//   « newsletter (email, nov) — arrivée : /faq »
export function champsAttribution(a: Attribution) {
  const source = a.source || "Direct";
  const details = [a.support && !["none", "inconnu"].includes(a.support) ? a.support : "", a.campagne]
    .filter(Boolean)
    .join(", ");
  // Pour Google Ads, Meta et les sites référents, le libellé se suffit à lui-même ;
  // le support et la campagne ne sont ajoutés que s'ils viennent d'un lien UTM.
  const avecDetails = a.campagne || (a.support && !["cpc", "social", "organic", "referral", "none", "inconnu"].includes(a.support));
  const libelle = avecDetails && details ? `${source} (${details})` : source;
  return {
    Source: a.pageEntree ? `${libelle} — arrivée : ${a.pageEntree}` : libelle,
  };
}
