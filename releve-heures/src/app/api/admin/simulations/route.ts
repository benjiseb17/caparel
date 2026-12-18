import { creerSimulation, listerSimulations } from "@/lib/airtable";
import { lireSimulation, membreEquipe, reponseJson } from "@/lib/simulations";

/** Les fiches du simulateur d'aides, la plus récemment modifiée en premier. */
export async function GET() {
  const { erreur } = await membreEquipe();
  if (erreur) return erreur;

  try {
    return reponseJson(await listerSimulations());
  } catch (e) {
    console.error("Simulations : lecture impossible", e);
    return reponseJson({ error: "Lecture impossible" }, 500);
  }
}

/** Crée une fiche. L'auteur vient de la session, jamais du corps envoyé. */
export async function POST(request: Request) {
  const { profil, erreur } = await membreEquipe();
  if (erreur) return erreur;

  const lu = await lireSimulation(request);
  if (!lu.ok) return reponseJson({ error: lu.erreur }, lu.status);

  try {
    const id = await creerSimulation(lu.contenu, {
      id: profil.id,
      nom: profil.nomComplet,
    });
    return reponseJson({ id }, 201);
  } catch (e) {
    console.error("Simulations : création impossible", e);
    return reponseJson({ error: "Enregistrement impossible" }, 500);
  }
}
