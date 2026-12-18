import { majSimulation, simulationExiste, supprimerSimulation } from "@/lib/airtable";
import { lireSimulation, membreEquipe, reponseJson, reponseVide } from "@/lib/simulations";

/** Met à jour une fiche existante. */
export async function PUT(
  request: Request,
  ctx: RouteContext<"/api/admin/simulations/[id]">
) {
  const { profil, erreur } = await membreEquipe();
  if (erreur) return erreur;

  const { id } = await ctx.params;
  const lu = await lireSimulation(request);
  if (!lu.ok) return reponseJson({ error: lu.erreur }, lu.status);

  try {
    if (!(await simulationExiste(id))) {
      return reponseJson({ error: "Fiche introuvable" }, 404);
    }
    await majSimulation(id, lu.contenu, { id: profil.id });
    return reponseJson({ id });
  } catch (e) {
    console.error("Simulations : mise à jour impossible", e);
    return reponseJson({ error: "Mise à jour impossible" }, 500);
  }
}

/** Supprime une fiche. */
export async function DELETE(
  _request: Request,
  ctx: RouteContext<"/api/admin/simulations/[id]">
) {
  const { erreur } = await membreEquipe();
  if (erreur) return erreur;

  const { id } = await ctx.params;

  try {
    if (!(await simulationExiste(id))) {
      return reponseJson({ error: "Fiche introuvable" }, 404);
    }
    await supprimerSimulation(id);
    return reponseVide();
  } catch (e) {
    console.error("Simulations : suppression impossible", e);
    return reponseJson({ error: "Suppression impossible" }, 500);
  }
}
