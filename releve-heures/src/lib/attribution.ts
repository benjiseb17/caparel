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

// Noms des colonnes Airtable (identiques dans les tables Leads et Candidatures).
export function champsAttribution(a: Attribution) {
  return {
    Source: a.source || "",
    Support: a.support || "",
    Campagne: a.campagne || "",
    "Page d'entrée": a.pageEntree || "",
    "Page du formulaire": a.pageFormulaire || "",
    Referrer: a.referrer || "",
  };
}
