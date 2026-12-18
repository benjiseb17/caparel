import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { getCompteById, type Compte, type ContenuSimulation } from "@/lib/airtable";

/**
 * Garde-fous du simulateur d'aides.
 *
 * Les fiches contiennent des revenus et le GIR (donnée de santé) : seule
 * l'équipe Caparel — les comptes de la table Referents — y a accès, et rien
 * n'est mis en cache.
 */

const SANS_CACHE = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Robots-Tag": "noindex, nofollow",
};

export function reponseJson(donnees: unknown, status = 200) {
  return NextResponse.json(donnees, { status, headers: SANS_CACHE });
}

export function reponseVide() {
  return new Response(null, { status: 204, headers: SANS_CACHE });
}

/**
 * Le compte connecté s'il appartient à l'équipe, sinon la réponse d'erreur à
 * renvoyer. Le rôle est relu dans Airtable à chaque appel : retirer
 * quelqu'un de la table Referents lui coupe l'accès immédiatement.
 */
export async function membreEquipe(): Promise<
  { profil: Compte; erreur?: never } | { profil?: never; erreur: Response }
> {
  const session = await auth();
  if (!session?.user?.id) {
    return { erreur: reponseJson({ error: "Non authentifie" }, 401) };
  }
  const profil = await getCompteById(session.user.id);
  if (profil?.role !== "referent") {
    return { erreur: reponseJson({ error: "Reserve a l'equipe Caparel." }, 403) };
  }
  return { profil };
}

// --- Validation du corps envoyé par le simulateur --------------------------

const TAILLE_MAX_CORPS = 64 * 1024;

const LIMITES_TEXTE = {
  famille: 80,
  notes: 1000,
  ville: 120,
  dept: 10,
  gir: 10,
  tranche: 5,
  aideType: 10,
} as const;

const BORNES_NOMBRE = {
  age: [0, 130],
  heures: [0, 168],
  facture: [0, 1_000_000],
  aide: [0, 1_000_000],
  creditImpot: [0, 1_000_000],
  resteMois: [-1_000_000, 1_000_000],
  resteHeure: [-100_000, 100_000],
  caHT: [-1_000_000, 1_000_000],
} as const;

type Resultat =
  | { ok: true; contenu: ContenuSimulation }
  | { ok: false; erreur: string; status: number };

function listeDeTextes(v: unknown, nom: string): string[] | string {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > 50) return `${nom} : liste invalide.`;
  if (!v.every((x) => typeof x === "string" && x.length <= 500)) {
    return `${nom} : chaque élément doit être un texte de 500 caractères au plus.`;
  }
  return v as string[];
}

/**
 * Lit et valide le corps JSON d'un POST ou d'un PUT. Les champs de
 * traçabilité éventuellement envoyés (createdBy, updatedAt…) sont ignorés :
 * ils viennent de la session et de l'horloge du serveur.
 */
export async function lireSimulation(request: Request): Promise<Resultat> {
  // Exiger du JSON écarte aussi les formulaires d'un autre site, qui ne
  // peuvent pas poser cet en-tête sans requête préalable du navigateur.
  if (!(request.headers.get("content-type") || "").includes("application/json")) {
    return { ok: false, erreur: "Contenu JSON attendu.", status: 415 };
  }

  const brut = await request.text();
  if (brut.length > TAILLE_MAX_CORPS) {
    return { ok: false, erreur: "Fiche trop volumineuse.", status: 413 };
  }

  let corps: unknown;
  try {
    corps = JSON.parse(brut);
  } catch {
    return { ok: false, erreur: "JSON invalide.", status: 400 };
  }
  if (typeof corps !== "object" || corps === null || Array.isArray(corps)) {
    return { ok: false, erreur: "Objet attendu.", status: 400 };
  }
  const c = corps as Record<string, unknown>;

  const textes = {} as Record<keyof typeof LIMITES_TEXTE, string>;
  for (const [cle, max] of Object.entries(LIMITES_TEXTE)) {
    const v = c[cle] ?? "";
    if (typeof v !== "string") return { ok: false, erreur: `${cle} : texte attendu.`, status: 400 };
    const t = v.trim();
    if (t.length > max) {
      return { ok: false, erreur: `${cle} : ${max} caractères au plus.`, status: 400 };
    }
    textes[cle as keyof typeof LIMITES_TEXTE] = t;
  }
  if (!textes.famille) {
    return { ok: false, erreur: "Le nom de la famille est obligatoire.", status: 400 };
  }

  const nombres = {} as Record<keyof typeof BORNES_NOMBRE, number>;
  for (const [cle, [min, max]] of Object.entries(BORNES_NOMBRE)) {
    // JSON ne sait pas transporter NaN : le navigateur envoie alors null.
    const v = c[cle] ?? 0;
    if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) {
      return { ok: false, erreur: `${cle} : nombre invalide.`, status: 400 };
    }
    nombres[cle as keyof typeof BORNES_NOMBRE] = v;
  }

  const aides = listeDeTextes(c.aides, "aides");
  if (typeof aides === "string") return { ok: false, erreur: aides, status: 400 };
  const demarches = listeDeTextes(c.demarches, "demarches");
  if (typeof demarches === "string") return { ok: false, erreur: demarches, status: 400 };

  const inputsBruts = c.inputs ?? {};
  if (typeof inputsBruts !== "object" || inputsBruts === null || Array.isArray(inputsBruts)) {
    return { ok: false, erreur: "inputs : objet attendu.", status: 400 };
  }
  const entrees = Object.entries(inputsBruts as Record<string, unknown>);
  if (entrees.length > 100) {
    return { ok: false, erreur: "inputs : trop de champs.", status: 400 };
  }
  const inputs: Record<string, string | boolean> = {};
  for (const [cle, v] of entrees) {
    const valide =
      cle.length <= 40 &&
      (typeof v === "boolean" || (typeof v === "string" && v.length <= 500));
    if (!valide) return { ok: false, erreur: `inputs.${cle.slice(0, 40)} : valeur invalide.`, status: 400 };
    inputs[cle] = v as string | boolean;
  }

  return {
    ok: true,
    contenu: { ...textes, ...nombres, aides, demarches, inputs },
  };
}
