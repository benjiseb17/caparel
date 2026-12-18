import { readFile } from "node:fs/promises";
import path from "node:path";
import { membreEquipe } from "@/lib/simulations";

/**
 * Le simulateur d'aides, servi tel quel derrière l'authentification.
 *
 * Le fichier HTML est un document autonome, validé métier : il n'est pas
 * modifié sur disque. Seule la configuration `window.CAPAREL_SIM` est ajoutée
 * à la volée, avant le script du simulateur qui la fusionne avec ses valeurs
 * par défaut. Il n'est pas dans `public/`, qui serait servi sans contrôle.
 *
 * La page est chargée dans une iframe par /simulateur : son CSS vise `body`,
 * `*` et les titres, et l'iframe l'empêche de déborder sur la charte du site.
 */

const FICHIER = path.join(process.cwd(), "src/simulateur/simulateur-aides-caparel.html");

let gabarit: string | null = null;

async function lireGabarit() {
  if (!gabarit) gabarit = await readFile(FICHIER, "utf8");
  return gabarit;
}

const EN_TETES = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "private, no-store, max-age=0",
  "X-Robots-Tag": "noindex, nofollow",
  "X-Frame-Options": "SAMEORIGIN",
  "Content-Security-Policy": "frame-ancestors 'self'",
  // Google Fonts ne reçoit pas l'adresse de la page.
  "Referrer-Policy": "same-origin",
};

function pageErreur(message: string, status: number) {
  return new Response(
    `<!DOCTYPE html><html lang="fr"><meta charset="utf-8"><title>Accès refusé</title>` +
      `<p style="font:16px Arial,sans-serif;padding:24px">${message}</p></html>`,
    { status, headers: EN_TETES }
  );
}

export async function GET() {
  const { profil, erreur } = await membreEquipe();
  if (erreur) {
    return pageErreur(
      erreur.status === 401
        ? "Votre session a expiré : reconnectez-vous au relevé d'heures."
        : "Le simulateur est réservé à l'équipe Caparel.",
      erreur.status
    );
  }

  const config = {
    apiBase: "/api/admin/simulations",
    headers: {},
    currentUser: { id: profil.id, name: profil.nomComplet },
    mailTo: "contact@caparel.fr",
  };
  // `<` échappé : un nom contenant « </script> » ne peut pas sortir du bloc.
  const json = JSON.stringify(config).replace(/</g, "\\u003c");
  const script = `<script>window.CAPAREL_SIM = ${json};</script>\n`;

  const html = (await lireGabarit()).replace("</head>", `${script}</head>`);
  return new Response(html, { headers: EN_TETES });
}
