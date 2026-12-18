/**
 * Lit le paramètre `?mois=AAAA-MM` des pages mensuelles (accueil,
 * facturation). Valeur absente ou invalide : le mois en cours. Un mois futur
 * est ramené au mois en cours.
 */
export function resoudreMois(param?: string) {
  const now = new Date();
  const nowYear = now.getFullYear();
  const nowMonth = now.getMonth();

  let year = nowYear;
  let month = nowMonth;

  if (param && /^\d{4}-\d{2}$/.test(param)) {
    const [y, m] = param.split("-").map(Number);
    if (y >= 2000 && y <= 2100 && m >= 1 && m <= 12) {
      year = y;
      month = m - 1;
    }
  }

  // Impossible de naviguer dans le futur.
  if (year > nowYear || (year === nowYear && month > nowMonth)) {
    year = nowYear;
    month = nowMonth;
  }

  const toParam = (y: number, m: number) =>
    `${y}-${String(m + 1).padStart(2, "0")}`;

  return {
    refDate: new Date(year, month, 1),
    label: new Intl.DateTimeFormat("fr-FR", {
      month: "long",
      year: "numeric",
    }).format(new Date(year, month, 1)),
    estMoisCourant: year === nowYear && month === nowMonth,
    moisPrecedent: toParam(year, month - 1),
    moisSuivant: toParam(year, month + 1),
  };
}
