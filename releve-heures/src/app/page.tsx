import { redirect } from "next/navigation";
import { auth } from "@/auth";
import AccueilFamille from "@/components/famille/AccueilFamille";
import AccueilIntervenante from "@/components/intervenante/AccueilIntervenante";
import AccueilReferent from "@/components/referent/AccueilReferent";
import { resoudreMois } from "@/lib/mois";
import {
  getCompteById,
  getClientsForIntervenant,
  getReleveHeuresIntervenant,
  calculerStatsMensuelles,
  getStatsAdmin,
  getInterventionsFamille,
  resumeMoisFamille,
  getSuivisDuClient,
} from "@/lib/airtable";

export default async function AccueilPage({
  searchParams,
}: {
  searchParams: Promise<{ mois?: string }>;
}) {
  const session = await auth();

  if (!session?.user?.id) {
    redirect("/login");
  }

  const { mois } = await searchParams;
  const { refDate, label, estMoisCourant, moisPrecedent, moisSuivant } =
    resoudreMois(mois);

  const profil = await getCompteById(session.user.id);

  // Une famille a son propre écran : rien de ce qui suit ne la concerne.
  if (profil?.role === "famille") {
    const [interventions, suivis] = await Promise.all([
      getInterventionsFamille(profil.id),
      getSuivisDuClient(profil.id),
    ]);

    return (
      <AccueilFamille
        nomClient={profil.nomComplet}
        photoUrl={profil.photoUrl}
        resume={resumeMoisFamille(interventions, refDate)}
        derniereRemarque={suivis[0] || null}
        dateParReleve={new Map(interventions.map((i) => [i.id, i.date]))}
        mois={refDate}
        libelleMois={label}
        moisPrecedent={moisPrecedent}
        moisSuivant={moisSuivant}
        estMoisCourant={estMoisCourant}
      />
    );
  }

  const tauxHoraire = profil?.tauxHoraire || 0;
  const nomComplet = profil?.nomComplet || session.user.nomComplet || "";

  // Un référent n'intervient pas : il n'a ni clients assignés ni heures à
  // récapituler. Son accueil montre l'activité de Caparel à la place.
  if (profil?.role === "referent") {
    const maintenant = new Date();
    return (
      <AccueilReferent
        nomComplet={nomComplet}
        photoUrl={profil.photoUrl}
        stats={await getStatsAdmin(maintenant)}
        jour={maintenant}
        accesComplet={profil.accesComplet}
      />
    );
  }

  const [clients, releveHeures] = await Promise.all([
    getClientsForIntervenant(session.user.id),
    getReleveHeuresIntervenant(session.user.id),
  ]);
  const statsMois = calculerStatsMensuelles(releveHeures, tauxHoraire, refDate);

  return (
    <AccueilIntervenante
      nomComplet={nomComplet}
      photoUrl={profil?.photoUrl || ""}
      clients={clients}
      totalHeures={statsMois.totalHeures}
      totalCA={statsMois.totalCA}
      libelleMois={label}
      moisPrecedent={moisPrecedent}
      moisSuivant={moisSuivant}
      estMoisCourant={estMoisCourant}
    />
  );
}
