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

/**
 * Mode nuit du simulateur, ajouté au service comme la configuration : le
 * fichier d'origine reste intact. Il ne fait que redéfinir ses variables de
 * couleur (et ses quelques fonds blancs) quand l'appareil est en mode sombre.
 */
const STYLE_NUIT = `<style>
@media (prefers-color-scheme: dark) {
  :root { color-scheme: dark; --bg: #0c1626; --card: #142238; --ink: #e8eef6; --soft: #a9b8cc;
    --navy: #e8eef6; --teal: #4fb6d0; --cyan: #173a44; --lav: #26304f; --line: #27394f;
    --fam: #8fa8e0; --ci: #5fa9b5; --field: #0f1c2f; }
  html body::before { background: #10263a !important; }
  html body::after { background: #131f38 !important; }
  html body .big, html body .card { background: var(--card) !important; box-shadow: none !important; }
  html body .sugg { box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45) !important; }
  html body .logo { background: transparent !important; padding-left: 0 !important; }
  html body .logo img { content: url("/caparel-logo-nuit.png") !important; }
}
</style>
`;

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

  const html = (await lireGabarit()).replace("</head>", `${script}${STYLE_NUIT}</head>`);
  return new Response(html, { headers: EN_TETES });
}
