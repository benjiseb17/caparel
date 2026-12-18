import Airtable from "airtable";
import { formatDateFr } from "@/lib/format";
import { champsAttribution, type Attribution } from "@/lib/attribution";
import {
  aidesFamille,
  deptDeLAdresse,
  facturerFamille,
  lireExoneration,
  lireGir,
  REVENUS_DEFAUT,
  type DetailAides,
  salaireNet,
  SALAIRE_BRUT_DEFAUT,
  trancheDuMois,
  type DetailFacture,
  type Exoneration,
} from "@/lib/tarifs";

// Connexion Airtable initialisée à la demande (pas au chargement du module),
// pour ne pas planter le build/le mode démo quand ces variables ne sont pas
// définies (elles ne sont nécessaires qu'en dehors du mode démo).
let cachedBase: Airtable.Base | null = null;

function base(table: string) {
  if (!cachedBase) {
    const apiKey = process.env.AIRTABLE_API_KEY;
    const baseId = process.env.AIRTABLE_BASE_ID;

    if (!apiKey || !baseId) {
      throw new Error(
        "AIRTABLE_API_KEY ou AIRTABLE_BASE_ID manquant(s) dans les variables d'environnement."
      );
    }

    cachedBase = new Airtable({ apiKey }).base(baseId);
  }

  return cachedBase(table);
}

// Les tables sont désignées par leur identifiant Airtable, pas par leur nom :
// un identifiant ne change jamais, alors que renommer une table dans Airtable
// casserait l'app en production (c'est déjà arrivé avec "Fiches de Paie").
// Les noms correspondants sont indiqués en commentaire.
export const TABLES = {
  intervenants:
    process.env.AIRTABLE_TABLE_INTERVENANTS || "tblqD8nNvzcQJODxj", // Intervenants
  referents:
    process.env.AIRTABLE_TABLE_REFERENTS || "tblbwEZIuN0A29rXs", // Referents
  clients: process.env.AIRTABLE_TABLE_CLIENTS || "tblq2AHLMnFw2cmfQ", // Clients
  releves: process.env.AIRTABLE_TABLE_RELEVES || "tblehEGJM3vZP9oOb", // Releves
  fichesDePaie:
    process.env.AIRTABLE_TABLE_FICHES_PAIE || "tbljqZpHw1hvgrQPI", // Fiches de Paie
  leads: process.env.AIRTABLE_TABLE_LEADS || "tblcVywextjxuUGYK", // Leads
  reinitialisations:
    process.env.AIRTABLE_TABLE_REINITIALISATIONS || "tbl1tA2DDGikRaOra", // Reinitialisations
  suivis: process.env.AIRTABLE_TABLE_SUIVIS || "tblxcmPuzVXXRoLyq",
  simulations:
    process.env.AIRTABLE_TABLE_SIMULATIONS || "tbl6E0vLSrBcH6Lm8", // Simulations // Suivis
  candidatures:
    process.env.AIRTABLE_TABLE_CANDIDATURES || "tblQbOYHQi6aPJ3rk", // Candidatures
};

type AirtableAttachment = {
  url: string;
  filename: string;
};

/**
 * Le rôle d'un compte, déterminé par la table dont il provient — et non par une
 * case à cocher. Chaque rôle a son propre parcours dans l'app.
 */
export type RoleCompte = "referent" | "intervenante" | "famille";

/** Un compte de connexion, quel que soit son rôle. */
export type Compte = {
  id: string;
  nomComplet: string;
  email: string;
  motDePasseHash: string;
  actif: boolean;
  role: RoleCompte;
  /** Référent de direction : voit toutes les familles, pas seulement les siennes. */
  accesComplet: boolean;
  photoUrl: string;
  /** Vide pour les référents et les familles. */
  tauxHoraire: number;
};

// Les comptes vivent dans trois tables. L'ordre compte : Referents d'abord, de
// sorte qu'un référent reste reconnu comme tel même si une ancienne ligne à son
// nom traîne ailleurs. Le champ portant le nom diffère d'une table à l'autre.
const SOURCES_COMPTE = [
  { table: TABLES.referents, role: "referent", champNom: "Nom et Prenom" },
  { table: TABLES.intervenants, role: "intervenante", champNom: "Nom et Prenom" },
  { table: TABLES.clients, role: "famille", champNom: "Nom" },
] as const;

type SourceCompte = (typeof SOURCES_COMPTE)[number];

function mapCompte(
  record: Airtable.Record<Airtable.FieldSet>,
  source: SourceCompte
): Compte {
  const photos = (record.get("Photo") as AirtableAttachment[] | undefined) || [];
  return {
    id: record.id,
    nomComplet: (record.get(source.champNom) as string) || "",
    email: (record.get("Email") as string) || "",
    motDePasseHash: (record.get("MotDePasseHash") as string) || "",
    actif: Boolean(record.get("Actif")),
    role: source.role,
    accesComplet:
      source.role === "referent" && Boolean(record.get("Acces complet")),
    photoUrl: photos[0]?.url || "",
    tauxHoraire: (record.get("TauxHoraire") as number) || 0,
  };
}

async function trouverCompteParEmail(email: string) {
  const formule = `LOWER({Email}) = LOWER("${email.replace(/"/g, '\\"')}")`;

  for (const source of SOURCES_COMPTE) {
    const records = await base(source.table)
      .select({ filterByFormula: formule, maxRecords: 1 })
      .firstPage();

    if (records.length > 0) return { source, record: records[0] };
  }

  return null;
}

export async function getCompteByEmail(email: string): Promise<Compte | null> {
  const trouve = await trouverCompteParEmail(email);
  if (!trouve) return null;
  return mapCompte(trouve.record, trouve.source);
}

/**
 * Définit le mot de passe d'un compte lors de sa première connexion.
 *
 * Deux conditions, et deux seulement : l'adresse doit être celle d'un compte
 * actif que la direction a déjà créée dans Airtable, et ce compte ne doit pas
 * encore avoir de mot de passe. L'absence de mot de passe fait donc office
 * d'usage unique — une fois défini, la route refuse toute nouvelle tentative.
 *
 * Pour réinitialiser un accès, la direction vide `MotDePasseHash` : la personne
 * peut alors repasser par la première connexion.
 */
export async function activerCompteIntervenant(
  email: string,
  motDePasseHash: string
): Promise<boolean> {
  const trouve = await trouverCompteParEmail(email);
  if (!trouve) return false;

  const compte = mapCompte(trouve.record, trouve.source);

  if (!compte.actif) return false;
  if (compte.motDePasseHash) return false;

  await base(trouve.source.table).update(compte.id, {
    MotDePasseHash: motDePasseHash,
  });

  return true;
}

/**
 * Retrouve un compte par son identifiant, dans Referents puis Intervenants.
 *
 * On filtre sur `RECORD_ID()` plutôt que d'utiliser `find()` : l'endpoint
 * « récupérer un enregistrement » d'Airtable résout un identifiant à l'échelle
 * de la base entière et renvoie donc la ligne même quand on interroge la
 * mauvaise table — de quoi prendre une intervenante pour une référente.
 */
/**
 * Redéfinit le mot de passe d'un compte actif, qu'il en ait déjà un ou non.
 *
 * Contrairement à la première connexion, la présence d'un mot de passe n'est pas
 * un obstacle : c'est tout l'objet d'un « mot de passe oublié ». L'adresse email
 * fait donc seule office de preuve d'identité.
 *
 * Chaque réinitialisation est journalisée dans la table `Reinitialisations`,
 * seule trace permettant à la direction de repérer un changement qu'elle
 * n'attendait pas.
 */
export async function reinitialiserMotDePasse(
  email: string,
  motDePasseHash: string
): Promise<boolean> {
  const trouve = await trouverCompteParEmail(email);
  if (!trouve) return false;

  const compte = mapCompte(trouve.record, trouve.source);
  if (!compte.actif) return false;

  await base(trouve.source.table).update(compte.id, {
    MotDePasseHash: motDePasseHash,
  });

  const maintenant = new Date();
  const horodatage = new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Europe/Paris",
  }).format(maintenant);

  try {
    await base(TABLES.reinitialisations).create({
      Recapitulatif: `${compte.nomComplet} — ${horodatage}`,
      Nom: compte.nomComplet,
      Email: compte.email,
      "Demande le": maintenant.toISOString(),
    });
  } catch (error) {
    // Le journal ne doit pas faire échouer une réinitialisation qui a réussi.
    console.error("Erreur lors de la journalisation de la reinitialisation:", error);
  }

  return true;
}

export async function getCompteById(
  id: string
): Promise<Compte | null> {
  // Un identifiant Airtable est alphanumérique : on le valide avant de
  // l'injecter dans la formule.
  if (!/^rec[A-Za-z0-9]+$/.test(id)) return null;

  for (const source of SOURCES_COMPTE) {
    const records = await base(source.table)
      .select({ filterByFormula: `RECORD_ID() = "${id}"`, maxRecords: 1 })
      .firstPage();

    if (records.length > 0) return mapCompte(records[0], source);
  }

  return null;
}

export type Client = {
  id: string;
  nom: string;
  adresse: string;
  numeroClient: string;
};

export async function getClientsForIntervenant(
  intervenantId: string
): Promise<Client[]> {
  const records = await base(TABLES.clients)
    .select({
      filterByFormula: `{Actif} = 1`,
      sort: [{ field: "Nom", direction: "asc" }],
    })
    .all();

  return records
    .filter((record) => {
      const ids =
        (record.get("Intervenants assignes") as string[] | undefined) || [];
      return ids.includes(intervenantId);
    })
    .map((record) => ({
      id: record.id,
      nom: (record.get("Nom") as string) || "",
      adresse: (record.get("Adresse") as string) || "",
      numeroClient: (record.get("Numero client") as string) || "",
    }));
}

export type NouveauReleve = {
  intervenantId: string;
  clientId: string;
  date: string;
  heureArrivee: string;
  heureDepart: string;
  heuresRealisees: number;
  commentaire?: string;
  /** Lu par la famille dans son espace, contrairement à `commentaire`. */
  motPourLaFamille?: string;
  certifie: boolean;
};

/**
 * Lit un champ texte d'un enregistrement désigné par son identifiant.
 *
 * On filtre sur `RECORD_ID()` plutôt que d'utiliser `find()`, qui résout un
 * identifiant à l'échelle de la base entière et renverrait donc la ligne même
 * si elle appartient à une autre table.
 */
async function lireChamp(table: string, id: string, champ: string) {
  if (!/^rec[A-Za-z0-9]+$/.test(id)) return "";

  const records = await base(table)
    .select({
      filterByFormula: `RECORD_ID() = "${id}"`,
      fields: [champ],
      maxRecords: 1,
    })
    .firstPage();

  return (records[0]?.get(champ) as string) || "";
}

export async function creerReleve(releve: NouveauReleve) {
  // Airtable affiche le champ principal partout où un relevé est référencé
  // (liens, notifications, vues). On y recopie donc un libellé lisible
  // « Intervenante — Client — Date », les identifiants seuls étant illisibles.
  const [nomIntervenante, nomClient] = await Promise.all([
    lireChamp(TABLES.intervenants, releve.intervenantId, "Nom et Prenom"),
    lireChamp(TABLES.clients, releve.clientId, "Nom"),
  ]);

  const recapitulatif = [
    nomIntervenante,
    nomClient,
    formatDateFr(releve.date),
  ]
    .filter(Boolean)
    .join(" — ");

  const record = await base(TABLES.releves).create({
    Recapitulatif: recapitulatif,
    Intervenant: [releve.intervenantId],
    Client: [releve.clientId],
    Date: releve.date,
    "Heure d'arrivee": releve.heureArrivee,
    "Heure de depart": releve.heureDepart,
    "Heures realisees": releve.heuresRealisees,
    Commentaire: releve.commentaire || "",
    "Mot pour la famille": releve.motPourLaFamille || "",
    Certification: releve.certifie,
  });

  return record.id;
}

export type NouveauLead = {
  nom: string;
  prenom: string;
  telephone: string;
  email: string;
  adresse?: string;
  ville?: string;
  codePostal?: string;
  besoins?: string[];
  creneaux?: string[];
  message?: string;
  attribution?: Attribution;
};

export async function creerLead(lead: NouveauLead) {
  const record = await base(TABLES.leads).create({
    Nom: lead.nom,
    Prénom: lead.prenom,
    Téléphone: lead.telephone,
    Email: lead.email,
    Adresse: lead.adresse || "",
    Ville: lead.ville || "",
    "Code postal": lead.codePostal || "",
    Besoins: lead.besoins || [],
    Créneaux: lead.creneaux || [],
    Message: lead.message || "",
    ...champsAttribution(lead.attribution || {}),
  });

  return record.id;
}

export type NouvelleCandidature = {
  nom: string;
  prenom: string;
  telephone: string;
  email: string;
  adresse?: string;
  ville?: string;
  codePostal?: string;
  nationalite?: string;
  titreSejour?: string; // réponse à la question sur le titre de séjour (si non français)
  diplome?: string;
  experience?: string;
  disponibilites?: string[];
  message?: string;
  attribution?: Attribution;
};

// Champ « Disposez-vous d'un titre de séjour valide… » (nom très long : on
// l'adresse par son identifiant).
const CHAMP_TITRE_SEJOUR = "fldIOe1KvGiWBaWNq";

export async function creerCandidature(candidature: NouvelleCandidature) {
  const record = await base(TABLES.candidatures).create({
    Nom: candidature.nom,
    Prénom: candidature.prenom,
    Téléphone: candidature.telephone,
    Email: candidature.email,
    Adresse: candidature.adresse || "",
    Ville: candidature.ville || "",
    "Code postal": candidature.codePostal || "",
    Nationalité: candidature.nationalite || "",
    [CHAMP_TITRE_SEJOUR]: candidature.titreSejour || "",
    Diplôme: candidature.diplome || "",
    Expérience: candidature.experience || "",
    Disponibilités: candidature.disponibilites || [],
    Message: candidature.message || "",
    Statut: "Nouvelle",
    ...champsAttribution(candidature.attribution || {}),
  });

  return record.id;
}

// Champs pièces jointes de la table Candidatures (identifiants des champs).
const CHAMPS_CANDIDATURE = {
  photo: "fldfnXBGbBUI6705x", // Photo
  cv: "fldTIpPd0tvlwQwQN", // CV
} as const;

// Ajoute un fichier (envoyé en base64, 5 Mo max côté Airtable) dans un champ
// pièce jointe d'une candidature déjà créée.
export async function ajouterPieceJointeCandidature(
  recordId: string,
  champ: keyof typeof CHAMPS_CANDIDATURE,
  fichier: { nom: string; type: string; contenu: Buffer }
) {
  const apiKey = process.env.AIRTABLE_API_KEY;
  const baseId = process.env.AIRTABLE_BASE_ID;
  if (!apiKey || !baseId) {
    throw new Error("AIRTABLE_API_KEY ou AIRTABLE_BASE_ID manquant(s).");
  }

  const res = await fetch(
    `https://content.airtable.com/v0/${baseId}/${recordId}/${CHAMPS_CANDIDATURE[champ]}/uploadAttachment`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        contentType: fichier.type,
        filename: fichier.nom,
        file: fichier.contenu.toString("base64"),
      }),
    }
  );

  if (!res.ok) {
    throw new Error(`Airtable uploadAttachment ${res.status}: ${await res.text()}`);
  }
}

export type Releve = {
  id: string;
  date: string;
  clientId: string;
  clientNom: string;
  heureArrivee: string;
  heureDepart: string;
  heuresRealisees: number;
  commentaire?: string;
};

export async function getRelevesByIntervenant(
  intervenantId: string,
  limit = 20
): Promise<Releve[]> {
  const [releveRecords, clientRecords] = await Promise.all([
    base(TABLES.releves)
      .select({ sort: [{ field: "Date", direction: "desc" }] })
      .all(),
    base(TABLES.clients).select().all(),
  ]);

  const clientsParId = new Map(
    clientRecords.map((c) => [c.id, (c.get("Nom") as string) || ""])
  );

  return releveRecords
    .filter((r) => {
      const ids = (r.get("Intervenant") as string[] | undefined) || [];
      return ids.includes(intervenantId);
    })
    .slice(0, limit)
    .map((r) => {
      const clientIds = (r.get("Client") as string[] | undefined) || [];
      return {
        id: r.id,
        date: (r.get("Date") as string) || "",
        clientId: clientIds[0] || "",
        clientNom: clientsParId.get(clientIds[0]) || "Client inconnu",
        heureArrivee: (r.get("Heure d'arrivee") as string) || "",
        heureDepart: (r.get("Heure de depart") as string) || "",
        heuresRealisees: (r.get("Heures realisees") as number) || 0,
        commentaire: (r.get("Commentaire") as string) || "",
      };
    });
}

export type InterventionFamille = {
  id: string;
  date: string;
  intervenante: string;
  heureArrivee: string;
  heureDepart: string;
  heures: number;
};

export type RetourFamille = {
  id: string;
  message: string;
  ecritLe: string;
  traite: boolean;
  /** Date de l'intervention visée, vide si le retour est général. */
  dateIntervention: string;
};

export type Famille = {
  id: string;
  nom: string;
  adresse: string;
  heuresMois: number;
  intervenantes: string[];
  interventions: InterventionFamille[];
  /** Les retours écrits par la famille depuis son espace. */
  retours: RetourFamille[];
};

/**
 * Les familles dont `referentId` est le référent, avec leur activité récente.
 *
 * Avec `accesComplet`, toutes les familles sont renvoyées : c'est le cas du
 * compte de direction, qui suit l'activité de l'ensemble des clients.
 *
 * Ne couvre que le passé : la base ne contient aucune intervention planifiée,
 * seulement les relevés saisis après coup.
 */
export async function getFamillesDuReferent(
  referentId: string,
  maintenant = new Date(),
  accesComplet = false
): Promise<Famille[]> {
  const [clientRecords, releveRecords, intervenantRecords, suiviRecords] =
    await Promise.all([
      base(TABLES.clients)
        .select({ sort: [{ field: "Nom", direction: "asc" }] })
        .all(),
      base(TABLES.releves)
        .select({ sort: [{ field: "Date", direction: "desc" }] })
        .all(),
      base(TABLES.intervenants).select().all(),
      base(TABLES.suivis)
        .select({ sort: [{ field: "Ecrit le", direction: "desc" }] })
        .all(),
    ]);

  const datesParReleve = new Map(
    releveRecords.map((r) => [r.id, (r.get("Date") as string) || ""])
  );

  const nomsIntervenantes = new Map(
    intervenantRecords.map((i) => [
      i.id,
      (i.get("Nom et Prenom") as string) || "Intervenante inconnue",
    ])
  );

  const miennes = accesComplet
    ? clientRecords
    : clientRecords.filter((c) =>
        (
          (c.get("Referent famille") as string[] | undefined) || []
        ).includes(referentId)
      );

  return miennes.map((client) => {
    const siens = releveRecords.filter((r) =>
      ((r.get("Client") as string[] | undefined) || []).includes(client.id)
    );

    let heuresMois = 0;
    const intervenantes = new Set<string>();

    for (const r of siens) {
      const date = new Date((r.get("Date") as string) || "");
      if (Number.isNaN(date.getTime())) continue;

      const nom = nomsIntervenantes.get(
        ((r.get("Intervenant") as string[]) || [])[0] || ""
      );
      if (nom) intervenantes.add(nom);

      if (
        date.getFullYear() === maintenant.getFullYear() &&
        date.getMonth() === maintenant.getMonth()
      ) {
        heuresMois += (r.get("Heures realisees") as number) || 0;
      }
    }

    const retours = suiviRecords
      .filter((s) =>
        ((s.get("Client") as string[] | undefined) || []).includes(client.id)
      )
      .map((s) => {
        const releveId =
          ((s.get("Releve") as string[] | undefined) || [])[0] || "";
        return {
          id: s.id,
          message: (s.get("Message") as string) || "",
          ecritLe: (s.get("Ecrit le") as string) || "",
          traite: Boolean(s.get("Traite")),
          dateIntervention: datesParReleve.get(releveId) || "",
        };
      });

    return {
      id: client.id,
      nom: (client.get("Nom") as string) || "",
      adresse: (client.get("Adresse") as string) || "",
      heuresMois: Math.round(heuresMois * 100) / 100,
      intervenantes: [...intervenantes].sort(),
      retours,
      interventions: siens.slice(0, 5).map((r) => ({
        id: r.id,
        date: (r.get("Date") as string) || "",
        intervenante:
          nomsIntervenantes.get(((r.get("Intervenant") as string[]) || [])[0] || "") ||
          "Intervenante inconnue",
        heureArrivee: (r.get("Heure d'arrivee") as string) || "",
        heureDepart: (r.get("Heure de depart") as string) || "",
        heures: (r.get("Heures realisees") as number) || 0,
      })),
    };
  });
}

export type InterventionAdmin = {
  id: string;
  date: string;
  intervenante: string;
  client: string;
  heureArrivee: string;
  heureDepart: string;
  heures: number;
};

export type StatsAdmin = {
  interventionsJour: InterventionAdmin[];
  nombreSemaine: number;
  heuresSemaine: number;
  caMois: number;
  intervenantesActives: number;
};

/** Début du lundi de la semaine contenant `date`, à minuit. */
function debutDeSemaine(date: Date): Date {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  // getDay() renvoie 0 pour dimanche : on le ramène en fin de semaine.
  const decalage = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - decalage);
  return d;
}

function memeJour(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/**
 * Vue de direction : agrège les relevés de toutes les intervenantes.
 * Le chiffre d'affaires est celui de Caparel : les frais de mandat HT du mois,
 * calculés comme sur la page Facturation.
 */
export async function getStatsAdmin(maintenant = new Date()): Promise<StatsAdmin> {
  const [releveRecords, intervenantRecords, clientRecords] = await Promise.all([
    base(TABLES.releves)
      .select({ sort: [{ field: "Date", direction: "desc" }] })
      .all(),
    base(TABLES.intervenants).select().all(),
    base(TABLES.clients).select().all(),
  ]);

  const intervenantes = new Map(
    intervenantRecords.map((i) => [
      i.id,
      {
        nom: (i.get("Nom et Prenom") as string) || "Intervenante inconnue",
      },
    ])
  );
  const clients = new Map(
    clientRecords.map((c) => [c.id, (c.get("Nom") as string) || ""])
  );

  const lundi = debutDeSemaine(maintenant);
  const interventionsJour: InterventionAdmin[] = [];
  let nombreSemaine = 0;
  let heuresSemaine = 0;

  for (const r of releveRecords) {
    const dateIso = (r.get("Date") as string) || "";
    const date = new Date(dateIso);
    if (Number.isNaN(date.getTime())) continue;

    const heures = (r.get("Heures realisees") as number) || 0;
    const intervenanteId = ((r.get("Intervenant") as string[]) || [])[0] || "";
    const intervenante = intervenantes.get(intervenanteId);

    if (date >= lundi) {
      nombreSemaine += 1;
      heuresSemaine += heures;
    }

    if (memeJour(date, maintenant)) {
      interventionsJour.push({
        id: r.id,
        date: dateIso,
        intervenante: intervenante?.nom || "Intervenante inconnue",
        client: clients.get(((r.get("Client") as string[]) || [])[0]) || "Client inconnu",
        heureArrivee: (r.get("Heure d'arrivee") as string) || "",
        heureDepart: (r.get("Heure de depart") as string) || "",
        heures,
      });
    }
  }

  return {
    interventionsJour: interventionsJour.sort((a, b) =>
      a.heureArrivee.localeCompare(b.heureArrivee)
    ),
    nombreSemaine,
    heuresSemaine: Math.round(heuresSemaine * 100) / 100,
    caMois: calculerFacturation(
      relevesDuMois(releveRecords, maintenant),
      intervenantRecords,
      clientRecords
    ).totaux.fraisMandatHT,
    // Les référents partagent la table Equipe avec les intervenantes : sans ce
    // filtre, ils gonfleraient le décompte sans intervenir chez personne.
    intervenantesActives: intervenantRecords.filter(
      (i) => Boolean(i.get("Actif"))
    ).length,
  };
}

export type StatSemaine = {
  label: string;
  heures: number;
  ca: number;
};

export type StatsMensuelles = {
  totalHeures: number;
  totalCA: number;
  parSemaine: StatSemaine[];
};

function calculerStatsMensuelles(
  releves: { date: string; heures: number }[],
  tauxHoraire: number,
  refDate: Date = new Date()
): StatsMensuelles {
  const year = refDate.getFullYear();
  const month = refDate.getMonth();

  const parSemaine: StatSemaine[] = [1, 2, 3, 4, 5].map((n) => ({
    label: `Sem. ${n}`,
    heures: 0,
    ca: 0,
  }));

  let totalHeures = 0;

  for (const r of releves) {
    const d = new Date(r.date);
    if (Number.isNaN(d.getTime())) continue;
    if (d.getFullYear() !== year || d.getMonth() !== month) continue;

    const semaineIndex = Math.min(Math.floor((d.getDate() - 1) / 7), 4);
    parSemaine[semaineIndex].heures += r.heures;
    parSemaine[semaineIndex].ca += r.heures * tauxHoraire;
    totalHeures += r.heures;
  }

  return {
    totalHeures: Math.round(totalHeures * 100) / 100,
    totalCA: Math.round(totalHeures * tauxHoraire * 100) / 100,
    parSemaine: parSemaine.map((s) => ({
      ...s,
      heures: Math.round(s.heures * 100) / 100,
      ca: Math.round(s.ca * 100) / 100,
    })),
  };
}

export async function getReleveHeuresIntervenant(
  intervenantId: string
): Promise<{ date: string; heures: number }[]> {
  const records = await base(TABLES.releves).select().all();

  return records
    .filter((r) => {
      const ids = (r.get("Intervenant") as string[] | undefined) || [];
      return ids.includes(intervenantId);
    })
    .map((r) => ({
      date: (r.get("Date") as string) || "",
      heures: (r.get("Heures realisees") as number) || 0,
    }));
}

export { calculerStatsMensuelles };

export type FicheDePaie = {
  id: string;
  mois: string;
  fichierUrl: string;
  fichierNom: string;
};

export async function getFichesDePaieByIntervenant(
  intervenantId: string
): Promise<FicheDePaie[]> {
  // Seules les fiches marquées "Publiee" sont visibles : la direction peut
  // déposer les PDF au fil de l'eau puis les publier quand tout est prêt.
  const records = await base(TABLES.fichesDePaie)
    .select({
      filterByFormula: `{Publiee} = 1`,
      sort: [{ field: "Mois", direction: "desc" }],
    })
    .all();

  return records
    .filter((r) => {
      const ids = (r.get("Intervenant") as string[] | undefined) || [];
      return ids.includes(intervenantId);
    })
    .map((r) => {
      const fichiers =
        (r.get("Fichier") as AirtableAttachment[] | undefined) || [];
      return {
        id: r.id,
        mois: (r.get("Mois") as string) || "",
        fichierUrl: fichiers[0]?.url || "",
        fichierNom: fichiers[0]?.filename || "Fiche de paie",
      };
    });
}

export type InterventionVueFamille = {
  id: string;
  date: string;
  intervenante: string;
  heureArrivee: string;
  heureDepart: string;
  heures: number;
  montant: number;
  motPourLaFamille: string;
};

/**
 * Toutes les interventions réalisées chez un client, de la plus récente à la
 * plus ancienne.
 *
 * Le montant est ce que la famille paie : les heures au tarif Caparel de sa
 * tranche, déterminée par le total d'heures du mois (comme sur la page
 * Facturation). Le commentaire interne du relevé n'est jamais exposé : seul
 * `Mot pour la famille` l'est.
 */
export async function getInterventionsFamille(
  clientId: string
): Promise<InterventionVueFamille[]> {
  const [releveRecords, intervenantRecords] = await Promise.all([
    base(TABLES.releves)
      .select({ sort: [{ field: "Date", direction: "desc" }] })
      .all(),
    base(TABLES.intervenants).select().all(),
  ]);

  const intervenantes = new Map(
    intervenantRecords.map((i) => [
      i.id,
      {
        nom: (i.get("Nom et Prenom") as string) || "Intervenante inconnue",
      },
    ])
  );

  const duClient = releveRecords.filter((r) =>
    ((r.get("Client") as string[] | undefined) || []).includes(clientId)
  );

  // Le tarif dépend du volume du mois : on totalise d'abord les heures par mois.
  const heuresParMois = new Map<string, number>();
  for (const r of duClient) {
    const cle = ((r.get("Date") as string) || "").slice(0, 7);
    heuresParMois.set(
      cle,
      (heuresParMois.get(cle) || 0) + ((r.get("Heures realisees") as number) || 0)
    );
  }

  return duClient
    .map((r) => {
      const heures = (r.get("Heures realisees") as number) || 0;
      const intervenante = intervenantes.get(
        ((r.get("Intervenant") as string[]) || [])[0] || ""
      );

      return {
        id: r.id,
        date: (r.get("Date") as string) || "",
        intervenante: intervenante?.nom || "Intervenante inconnue",
        heureArrivee: (r.get("Heure d'arrivee") as string) || "",
        heureDepart: (r.get("Heure de depart") as string) || "",
        heures,
        montant:
          Math.round(
            heures *
              trancheDuMois(
                heuresParMois.get(((r.get("Date") as string) || "").slice(0, 7)) || 0
              ).tarif *
              100
          ) / 100,
        motPourLaFamille: (r.get("Mot pour la famille") as string) || "",
      };
    });
}

export type ResumeMoisFamille = {
  /** Les interventions du mois demandé, de la plus récente à la plus ancienne. */
  interventions: InterventionVueFamille[];
  heures: number;
  montant: number;
  /** Date de la plus récente intervention du mois, vide s'il n'y en a aucune. */
  derniereDate: string;
};

/**
 * Découpe une liste d'interventions sur un mois donné et en fait les totaux.
 *
 * Fonction pure : le mois affiché sur l'accueil change au gré des flèches, sans
 * qu'il soit utile de réinterroger Airtable à chaque fois.
 */
export function resumeMoisFamille(
  interventions: InterventionVueFamille[],
  mois: Date
): ResumeMoisFamille {
  const duMois = interventions.filter((i) => {
    const d = new Date(i.date);
    return (
      !Number.isNaN(d.getTime()) &&
      d.getFullYear() === mois.getFullYear() &&
      d.getMonth() === mois.getMonth()
    );
  });

  const heures = duMois.reduce((t, i) => t + i.heures, 0);
  const montant = duMois.reduce((t, i) => t + i.montant, 0);

  return {
    interventions: duMois,
    heures: Math.round(heures * 100) / 100,
    montant: Math.round(montant * 100) / 100,
    derniereDate: duMois[0]?.date || "",
  };
}

export type Suivi = {
  id: string;
  message: string;
  ecritLe: string;
  traite: boolean;
  /** Vide si le message ne porte pas sur une intervention précise. */
  releveId: string;
};

export async function getSuivisDuClient(clientId: string): Promise<Suivi[]> {
  const records = await base(TABLES.suivis)
    .select({ sort: [{ field: "Ecrit le", direction: "desc" }] })
    .all();

  return records
    .filter((r) =>
      ((r.get("Client") as string[] | undefined) || []).includes(clientId)
    )
    .map((r) => ({
      id: r.id,
      message: (r.get("Message") as string) || "",
      ecritLe: (r.get("Ecrit le") as string) || "",
      traite: Boolean(r.get("Traite")),
      releveId: ((r.get("Releve") as string[] | undefined) || [])[0] || "",
    }));
}

/**
 * Enregistre un retour écrit par une famille.
 *
 * `releveId` est vérifié côté appelant : il doit appartenir à ce client, pour
 * qu'une famille ne puisse pas rattacher un message à l'intervention d'une
 * autre.
 */
export async function creerSuivi(suivi: {
  clientId: string;
  nomClient: string;
  releveId?: string;
  message: string;
}): Promise<string> {
  const maintenant = new Date();
  const horodatage = new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Europe/Paris",
  }).format(maintenant);

  const record = await base(TABLES.suivis).create({
    Recapitulatif: `${suivi.nomClient} — ${horodatage}`,
    Client: [suivi.clientId],
    ...(suivi.releveId ? { Releve: [suivi.releveId] } : {}),
    Message: suivi.message,
    "Ecrit le": maintenant.toISOString(),
    Traite: false,
  });

  return record.id;
}

// ---------------------------------------------------------------------------
// Simulations — les fiches du simulateur d'aides (espace référent)
// ---------------------------------------------------------------------------

/** Ce que le formulaire du simulateur fournit : tout sauf la traçabilité. */
export type ContenuSimulation = {
  famille: string;
  ville: string;
  dept: string;
  age: number;
  gir: string;
  heures: number;
  tranche: string;
  facture: number;
  aideType: string;
  aide: number;
  creditImpot: number;
  resteMois: number;
  resteHeure: number;
  caHT: number;
  notes: string;
  aides: string[];
  demarches: string[];
  inputs: Record<string, string | boolean>;
};

/** Une fiche telle que le simulateur la relit (camelCase, comme il l'envoie). */
export type Simulation = ContenuSimulation & {
  id: string;
  createdBy: string;
  createdByName: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
};

/** Correspondance camelCase (simulateur) → colonne Airtable. */
const COLONNES_SIMULATION = {
  famille: "Famille",
  ville: "Ville",
  dept: "Dept",
  age: "Age",
  gir: "GIR",
  heures: "Heures",
  tranche: "Tranche",
  facture: "Facture",
  aideType: "AideType",
  aide: "Aide",
  creditImpot: "CreditImpot",
  resteMois: "ResteMois",
  resteHeure: "ResteHeure",
  caHT: "CaHT",
  notes: "Notes",
} as const;

function lireJson<T>(valeur: unknown, defaut: T, estValide: (v: unknown) => boolean): T {
  if (typeof valeur !== "string" || !valeur) return defaut;
  try {
    const v = JSON.parse(valeur);
    return estValide(v) ? (v as T) : defaut;
  } catch {
    return defaut;
  }
}

function mapSimulation(record: Airtable.Record<Airtable.FieldSet>): Simulation {
  const f = record.fields;
  const texte = (nom: string) => (typeof f[nom] === "string" ? (f[nom] as string) : "");
  const nombre = (nom: string) => (typeof f[nom] === "number" ? (f[nom] as number) : 0);

  return {
    id: record.id,
    famille: texte("Famille"),
    ville: texte("Ville"),
    dept: texte("Dept"),
    age: nombre("Age"),
    gir: texte("GIR"),
    heures: nombre("Heures"),
    tranche: texte("Tranche"),
    facture: nombre("Facture"),
    aideType: texte("AideType"),
    aide: nombre("Aide"),
    creditImpot: nombre("CreditImpot"),
    resteMois: nombre("ResteMois"),
    resteHeure: nombre("ResteHeure"),
    caHT: nombre("CaHT"),
    notes: texte("Notes"),
    aides: lireJson<string[]>(f["Aides"], [], Array.isArray),
    demarches: lireJson<string[]>(f["Demarches"], [], Array.isArray),
    inputs: lireJson<Record<string, string | boolean>>(
      f["Inputs"],
      {},
      (v) => typeof v === "object" && v !== null && !Array.isArray(v)
    ),
    createdBy: texte("CreePar"),
    createdByName: texte("CreeParNom"),
    updatedBy: texte("MisAJourPar"),
    createdAt: texte("CreeLe"),
    updatedAt: texte("MisAJourLe"),
  };
}

function champsSimulation(contenu: ContenuSimulation): Airtable.FieldSet {
  const champs: Airtable.FieldSet = {};
  for (const [cle, colonne] of Object.entries(COLONNES_SIMULATION)) {
    champs[colonne] = contenu[cle as keyof typeof COLONNES_SIMULATION];
  }
  champs["Aides"] = JSON.stringify(contenu.aides);
  champs["Demarches"] = JSON.stringify(contenu.demarches);
  champs["Inputs"] = JSON.stringify(contenu.inputs);
  return champs;
}

/** Toutes les fiches, la plus récemment modifiée en premier. */
export async function listerSimulations(): Promise<Simulation[]> {
  const records = await base(TABLES.simulations)
    .select({ sort: [{ field: "MisAJourLe", direction: "desc" }] })
    .all();
  return records.map(mapSimulation);
}

/**
 * Vrai si l'identifiant désigne bien une fiche de la table Simulations.
 *
 * Indispensable avant toute modification ou suppression : `find()` résout un
 * identifiant sur toute la base, quelle que soit la table visée, alors que
 * `RECORD_ID()` dans un filtre reste limité à la table. Sans ce contrôle,
 * l'identifiant d'un client ou d'un relevé pourrait être passé à l'API.
 */
export async function simulationExiste(id: string): Promise<boolean> {
  if (!/^rec[A-Za-z0-9]{14}$/.test(id)) return false;
  const records = await base(TABLES.simulations)
    .select({ filterByFormula: `RECORD_ID() = "${id}"`, maxRecords: 1, fields: ["Famille"] })
    .firstPage();
  return records.length === 1;
}

export async function creerSimulation(
  contenu: ContenuSimulation,
  auteur: { id: string; nom: string }
): Promise<string> {
  const maintenant = new Date().toISOString();
  const record = await base(TABLES.simulations).create({
    ...champsSimulation(contenu),
    CreePar: auteur.id,
    CreeParNom: auteur.nom,
    MisAJourPar: auteur.id,
    CreeLe: maintenant,
    MisAJourLe: maintenant,
  });
  return record.id;
}

/**
 * Met à jour le contenu d'une fiche. Les colonnes de création ne sont pas
 * envoyées, donc Airtable les conserve : l'auteur d'origine ne peut pas être
 * réécrit, même par un navigateur qui enverrait un autre `createdBy`.
 */
export async function majSimulation(
  id: string,
  contenu: ContenuSimulation,
  auteur: { id: string }
): Promise<void> {
  await base(TABLES.simulations).update(id, {
    ...champsSimulation(contenu),
    MisAJourPar: auteur.id,
    MisAJourLe: new Date().toISOString(),
  });
}

export async function supprimerSimulation(id: string): Promise<void> {
  await base(TABLES.simulations).destroy(id);
}

// ---------------------------------------------------------------------------
// Facturation du mois — ce que paie chaque famille, ce que touche chaque
// intervenante (calcul dans src/lib/tarifs.ts)
// ---------------------------------------------------------------------------

export type LigneFactureFamille = {
  intervenanteId: string;
  intervenante: string;
  heures: number;
  brutHoraire: number;
  salaireBrut: number;
};

export type FactureFamille = DetailFacture & {
  clientId: string;
  nom: string;
  exoneration: Exoneration;
  interventions: number;
  lignes: LigneFactureFamille[];
  /** APA, crédit d'impôt et coût réel ; rempli par getFacturationMois. */
  aides?: DetailAides & { gir: number; revenusEstimes: boolean };
};

export type PaieIntervenante = {
  id: string;
  nom: string;
  brutHoraire: number;
  /** TauxHoraire vide dans Airtable : le taux par défaut a été utilisé. */
  tauxManquant: boolean;
  heures: number;
  salaireBrut: number;
  salaireNet: number;
  /** En mandataire, chaque famille est un employeur distinct. */
  parFamille: { clientId: string; nom: string; heures: number; salaireBrut: number }[];
};

export type FacturationMois = {
  familles: FactureFamille[];
  intervenantes: PaieIntervenante[];
  totaux: {
    heures: number;
    totalTTC: number;
    salaireBrut: number;
    chargesPatronales: number;
    fraisMandatTTC: number;
    tva: number;
    fraisMandatHT: number;
    salaireNet: number;
    apa?: number;
    creditImpot?: number;
    resteACharge?: number;
  };
  /** Relevés sans famille ou sans intervenante, laissés hors du calcul. */
  relevesIgnores: number;
};

type Enregistrement = Airtable.Record<Airtable.FieldSet>;

function relevesDuMois(releves: readonly Enregistrement[], mois: Date) {
  const cle = `${mois.getFullYear()}-${String(mois.getMonth() + 1).padStart(2, "0")}`;
  return releves.filter((r) => ((r.get("Date") as string) || "").startsWith(cle));
}

const arrondi2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Calcul pur à partir des enregistrements Airtable déjà chargés : sert à la
 * page Facturation comme au chiffre d'affaires de l'accueil référent, pour
 * que les deux affichent toujours le même montant.
 */
function calculerFacturation(
  releves: readonly Enregistrement[],
  intervenantRecords: readonly Enregistrement[],
  clientRecords: readonly Enregistrement[]
): FacturationMois {
  const intervenantes = new Map(
    intervenantRecords.map((i) => {
      const taux = i.get("TauxHoraire");
      const renseigne = typeof taux === "number" && taux > 0;
      return [
        i.id,
        {
          nom: (i.get("Nom et Prenom") as string) || "Intervenante inconnue",
          brutHoraire: renseigne ? (taux as number) : SALAIRE_BRUT_DEFAUT,
          tauxManquant: !renseigne,
        },
      ];
    })
  );
  const clients = new Map(
    clientRecords.map((c) => [
      c.id,
      {
        nom: (c.get("Nom") as string) || "Famille sans nom",
        exoneration: lireExoneration(c.get("Exoneration")),
      },
    ])
  );

  // famille → intervenante → heures
  const heures = new Map<string, Map<string, number>>();
  const interventions = new Map<string, number>();
  let relevesIgnores = 0;

  for (const r of releves) {
    const clientId = ((r.get("Client") as string[]) || [])[0];
    const intervenanteId = ((r.get("Intervenant") as string[]) || [])[0];
    const h = (r.get("Heures realisees") as number) || 0;
    if (!clientId || !intervenanteId || !clients.has(clientId) || !intervenantes.has(intervenanteId)) {
      relevesIgnores += 1;
      continue;
    }
    const parIntervenante = heures.get(clientId) || new Map<string, number>();
    parIntervenante.set(intervenanteId, (parIntervenante.get(intervenanteId) || 0) + h);
    heures.set(clientId, parIntervenante);
    interventions.set(clientId, (interventions.get(clientId) || 0) + 1);
  }

  const familles: FactureFamille[] = [...heures.entries()].map(([clientId, parIntervenante]) => {
    const client = clients.get(clientId)!;
    const lignes: LigneFactureFamille[] = [...parIntervenante.entries()].map(([id, h]) => {
      const i = intervenantes.get(id)!;
      return {
        intervenanteId: id,
        intervenante: i.nom,
        heures: arrondi2(h),
        brutHoraire: i.brutHoraire,
        salaireBrut: arrondi2(h * i.brutHoraire),
      };
    });
    return {
      clientId,
      nom: client.nom,
      exoneration: client.exoneration,
      interventions: interventions.get(clientId) || 0,
      lignes,
      ...facturerFamille(
        [...parIntervenante.entries()].map(([id, h]) => ({
          heures: h,
          brutHoraire: intervenantes.get(id)!.brutHoraire,
        })),
        client.exoneration
      ),
    };
  });
  familles.sort((a, b) => a.nom.localeCompare(b.nom, "fr"));

  const paies = new Map<string, PaieIntervenante>();
  for (const f of familles) {
    for (const l of f.lignes) {
      const i = intervenantes.get(l.intervenanteId)!;
      const p = paies.get(l.intervenanteId) || {
        id: l.intervenanteId,
        nom: i.nom,
        brutHoraire: i.brutHoraire,
        tauxManquant: i.tauxManquant,
        heures: 0,
        salaireBrut: 0,
        salaireNet: 0,
        parFamille: [],
      };
      p.heures = arrondi2(p.heures + l.heures);
      p.salaireBrut = arrondi2(p.salaireBrut + l.salaireBrut);
      p.parFamille.push({ clientId: f.clientId, nom: f.nom, heures: l.heures, salaireBrut: l.salaireBrut });
      paies.set(l.intervenanteId, p);
    }
  }
  const intervenantesPaie = [...paies.values()]
    .map((p) => ({ ...p, salaireNet: salaireNet(p.salaireBrut) }))
    .sort((a, b) => a.nom.localeCompare(b.nom, "fr"));

  const somme = (cle: keyof DetailFacture) =>
    arrondi2(familles.reduce((t, f) => t + (f[cle] as number), 0));

  return {
    familles,
    intervenantes: intervenantesPaie,
    totaux: {
      heures: somme("heures"),
      totalTTC: somme("totalTTC"),
      salaireBrut: somme("salaireBrut"),
      chargesPatronales: somme("chargesPatronales"),
      fraisMandatTTC: somme("fraisMandatTTC"),
      tva: somme("tva"),
      fraisMandatHT: somme("fraisMandatHT"),
      salaireNet: arrondi2(intervenantesPaie.reduce((t, p) => t + p.salaireNet, 0)),
    },
    relevesIgnores,
  };
}

/**
 * La facturation d'un mois. Seuls les relevés du mois sont demandés à
 * Airtable (filtre côté serveur), avec les seules colonnes utiles.
 */
export async function getFacturationMois(mois: Date): Promise<FacturationMois> {
  const cle = `${mois.getFullYear()}-${String(mois.getMonth() + 1).padStart(2, "0")}`;
  const [releves, intervenantRecords, clientRecords] = await Promise.all([
    base(TABLES.releves)
      .select({
        filterByFormula: `DATETIME_FORMAT({Date}, 'YYYY-MM') = '${cle}'`,
        fields: ["Date", "Client", "Intervenant", "Heures realisees"],
      })
      .all(),
    base(TABLES.intervenants)
      .select({ fields: ["Nom et Prenom", "TauxHoraire"] })
      .all(),
    base(TABLES.clients)
      .select({ fields: ["Nom", "Exoneration", "GIR", "Revenus mensuels", "Heures APA par mois", "Adresse"] })
      .all(),
  ]);
  const facturation = calculerFacturation(releves, intervenantRecords, clientRecords);

  // Reste à charge, comme le simulateur : APA (GIR 1 à 4) puis crédit d'impôt.
  const parId = new Map(clientRecords.map((c) => [c.id, c]));
  for (const f of facturation.familles) {
    const c = parId.get(f.clientId)!;
    const { gir } = lireGir(c.get("GIR"));
    const revenus = c.get("Revenus mensuels");
    const revenusEstimes = gir > 0 && typeof revenus !== "number";
    const heuresApa = c.get("Heures APA par mois");
    f.aides = {
      gir,
      revenusEstimes,
      ...aidesFamille(
        f,
        {
          gir,
          girRenseigne: gir > 0,
          revenus: typeof revenus === "number" ? revenus : REVENUS_DEFAUT,
          dept: deptDeLAdresse(c.get("Adresse")),
          heuresApa: typeof heuresApa === "number" ? heuresApa : 0,
        },
        mois
      ),
    };
  }
  const total = (cle: "apa" | "creditImpot" | "resteACharge") =>
    arrondi2(facturation.familles.reduce((t, f) => t + (f.aides?.[cle] ?? 0), 0));
  facturation.totaux.apa = total("apa");
  facturation.totaux.creditImpot = total("creditImpot");
  facturation.totaux.resteACharge = total("resteACharge");
  return facturation;
}
