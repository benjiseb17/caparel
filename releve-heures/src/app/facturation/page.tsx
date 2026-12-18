import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import Header from "@/components/charte/Header";
import Icone from "@/components/charte/Icone";
import SelecteurMois from "@/components/charte/SelecteurMois";
import { navReferent } from "@/lib/navigation";
import { getCompteById, getFacturationMois } from "@/lib/airtable";
import { formatEurosCentimes as eur, formatHeures } from "@/lib/format";
import { resoudreMois } from "@/lib/mois";
import { salaireNet, SALAIRE_BRUT_DEFAUT } from "@/lib/tarifs";

export const metadata: Metadata = {
  title: "Facturation — Caparel",
  robots: { index: false, follow: false },
};

const parHeure = (montant: number, heures: number) =>
  heures > 0 ? eur(Math.round((montant / heures) * 100) / 100) : "–";

const tarifHoraire = (n: number) =>
  `${n.toLocaleString("fr-FR", { minimumFractionDigits: 2 })} €/h`;

export default async function FacturationPage({
  searchParams,
}: {
  searchParams: Promise<{ mois?: string }>;
}) {
  const session = await auth();

  if (!session?.user?.id) {
    redirect("/login");
  }

  // Montants des familles et salaires : réservé à la direction (« Acces
  // complet »), relu dans Airtable à chaque visite.
  const profil = await getCompteById(session.user.id);

  if (profil?.role !== "referent" || !profil.accesComplet) {
    redirect("/");
  }

  const { mois } = await searchParams;
  const { refDate, label, estMoisCourant, moisPrecedent, moisSuivant } =
    resoudreMois(mois);
  const { familles, intervenantes, totaux, relevesIgnores } =
    await getFacturationMois(refDate);

  const tauxManquants = intervenantes.filter((i) => i.tauxManquant);

  return (
    <div className="cp-root">
      <Header liens={navReferent(true)} actif="/facturation" />

      <main className="cp-container a-main">
        <section className="a-hero">
          <div className="a-hero__who">
            <div>
              <p className="a-hero__hello">Direction</p>
              <h1 className="a-hero__name">Facturation du mois</h1>
              <p className="a-hero__intro">
                Ce que paie chaque famille et ce que touche chaque intervenante,
                d&apos;après les relevés du mois.
              </p>
            </div>
          </div>

          <SelecteurMois
            libelle={label}
            moisPrecedent={moisPrecedent}
            moisSuivant={moisSuivant}
            estMoisCourant={estMoisCourant}
            chemin="/facturation"
          />
        </section>

        <section className="a-kpis a-kpis--4 f-kpis" aria-label="Totaux du mois">
          <div className="cp-card a-kpi">
            <div className="a-kpi__head">
              <span className="a-kpi__label">Total familles</span>
              <span className="cp-chip-icon">
                <Icone nom="euro" />
              </span>
            </div>
            <p className="a-kpi__value a-kpi__value--money">{eur(totaux.totalTTC)}</p>
            <p className="a-kpi__meta">
              {familles.length} famille{familles.length > 1 ? "s" : ""}, TTC
            </p>
          </div>

          <div className="cp-card a-kpi">
            <div className="a-kpi__head">
              <span className="a-kpi__label">Salaires</span>
              <span className="cp-chip-icon">
                <Icone nom="user" />
              </span>
            </div>
            <p className="a-kpi__value a-kpi__value--money">{eur(totaux.salaireBrut)}</p>
            <p className="a-kpi__meta">Brut · net estimé {eur(totaux.salaireNet)}</p>
          </div>

          <div className="cp-card a-kpi">
            <div className="a-kpi__head">
              <span className="a-kpi__label">Chiffre d&apos;affaires</span>
              <span className="cp-chip-icon">
                <Icone nom="suivi" />
              </span>
            </div>
            <p className="a-kpi__value a-kpi__value--money">{eur(totaux.fraisMandatHT)}</p>
            <p className="a-kpi__meta">Frais de mandat HT</p>
          </div>

          <div className="cp-card a-kpi">
            <div className="a-kpi__head">
              <span className="a-kpi__label">Heures</span>
              <span className="cp-chip-icon">
                <Icone nom="clock" />
              </span>
            </div>
            <p className="a-kpi__value">{formatHeures(totaux.heures)}</p>
            <p className="a-kpi__meta">
              Charges patronales {eur(totaux.chargesPatronales)}
            </p>
          </div>
        </section>

        {(relevesIgnores > 0 || tauxManquants.length > 0) && (
          <section className="f-alerte" role="status">
            <Icone nom="alert" taille="sm" />
            <div>
              {relevesIgnores > 0 && (
                <p style={{ margin: 0 }}>
                  {relevesIgnores} relevé{relevesIgnores > 1 ? "s" : ""} sans famille
                  ou sans intervenante dans Airtable, laissé
                  {relevesIgnores > 1 ? "s" : ""} hors du calcul.
                </p>
              )}
              {tauxManquants.length > 0 && (
                <p style={{ margin: 0 }}>
                  TauxHoraire vide pour {tauxManquants.map((i) => i.nom).join(", ")} :{" "}
                  {tarifHoraire(SALAIRE_BRUT_DEFAUT)} brut utilisé par défaut.
                </p>
              )}
            </div>
          </section>
        )}

        <section className="cp-card a-card">
          <h2 className="cp-title">À facturer aux familles</h2>
          {familles.length === 0 ? (
            <p className="cp-empty">Aucun relevé ce mois-ci.</p>
          ) : (
            <div className="f-grille" style={{ marginTop: "var(--cp-s-4)" }}>
              {familles.map((f) => (
                <article className="cp-card a-card" key={f.clientId} style={{ margin: 0 }}>
                  <div className="f-head">
                    <h3 className="cp-title" style={{ fontSize: "var(--cp-fs-lg)" }}>
                      {f.nom}
                    </h3>
                  </div>
                  <p className="f-note" style={{ margin: "-6px 0 10px" }}>
                    {f.heures.toLocaleString("fr-FR")} h d&apos;intervention · tranche {f.tranche}
                  </p>
                  <table className="f-inv">
                    <thead>
                      <tr>
                        <th>Désignation</th>
                        <th>Par heure</th>
                        <th>Montant</th>
                      </tr>
                    </thead>
                    <tbody>
                      {f.lignes.map((l) => (
                        <tr key={l.intervenanteId}>
                          <td>Salaire brut · {l.intervenante}</td>
                          <td>{eur(l.brutHoraire)}</td>
                          <td>{eur(l.salaireBrut)}</td>
                        </tr>
                      ))}
                      {[
                        [`Charges patronales (${f.libelleCharges})`, f.chargesPatronales],
                        ["Frais de mandat Caparel HT", f.fraisMandatHT],
                        ["TVA 20 % sur les frais de mandat", f.tva],
                      ].map(([libelle, montant]) => (
                        <tr key={libelle as string}>
                          <td>{libelle}</td>
                          <td>{parHeure(montant as number, f.heures)}</td>
                          <td>{eur(montant as number)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td>Total TTC</td>
                        <td>{eur(f.tarif)}</td>
                        <td>{eur(f.totalTTC)}</td>
                      </tr>
                    </tfoot>
                  </table>
                  {f.aides && (
                    <div className="f-reel">
                      <table className="f-inv">
                        <tbody>
                          <tr>
                            <td>Facture du mois</td>
                            <td>{eur(f.totalTTC)}</td>
                          </tr>
                          {f.aides.apa > 0 && (
                            <tr>
                              <td>− APA (Département, GIR {f.aides.gir})</td>
                              <td>{eur(f.aides.apa)}</td>
                            </tr>
                          )}
                          <tr>
                            <td>− Crédit d&apos;impôt (moyenne mensuelle)</td>
                            <td>{eur(f.aides.creditImpot)}</td>
                          </tr>
                        </tbody>
                        <tfoot>
                          <tr>
                            <td>Coût réel pour la famille</td>
                            <td>{eur(f.aides.resteACharge)}</td>
                          </tr>
                        </tfoot>
                      </table>
                      <p className="f-note" style={{ margin: "6px 0 0" }}>
                        Soit {eur(f.aides.resteParHeure)} de l&apos;heure.
                        {f.aides.plafondAtteint && " Plafond annuel du crédit d'impôt atteint."}
                        {f.aides.revenusEstimes && " Revenus non renseignés : 1 800 €/mois par défaut."}
                      </p>
                    </div>
                  )}
                  <p className="f-note">
                    <b>Interne :</b> il reste à Caparel {eur(f.fraisMandatHT)} HT (
                    {parHeure(f.fraisMandatHT, f.heures)}/h), soit{" "}
                    {Math.round((100 * f.fraisMandatHT) / (f.totalTTC - f.tva || 1))} % du
                    prix hors TVA. Salaire net estimé : {eur(salaireNet(f.salaireBrut))}.
                  </p>
                </article>
              ))}
            </div>
          )}
        </section>

        {familles.length > 0 && (
          <section className="cp-card a-card">
            <h2 className="cp-title">Chiffre d&apos;affaires Caparel</h2>
            <table className="f-inv" style={{ marginTop: "var(--cp-s-3)" }}>
              <thead>
                <tr>
                  <th>Famille</th>
                  <th>Heures</th>
                  <th>Frais de mandat HT</th>
                </tr>
              </thead>
              <tbody>
                {familles.map((f) => (
                  <tr key={f.clientId}>
                    <td>{f.nom}</td>
                    <td>{formatHeures(f.heures)}</td>
                    <td>{eur(f.fraisMandatHT)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>Total HT</td>
                  <td>{formatHeures(totaux.heures)}</td>
                  <td>{eur(totaux.fraisMandatHT)}</td>
                </tr>
              </tfoot>
            </table>
            <p className="f-note">
              Soit {eur(totaux.fraisMandatTTC)} TTC, dont {eur(totaux.tva)} de TVA.
              {totaux.resteACharge !== undefined &&
                ` Coût réel pour l'ensemble des familles, après APA (${eur(totaux.apa ?? 0)}) et crédit d'impôt (${eur(totaux.creditImpot ?? 0)}) : ${eur(totaux.resteACharge)}.`}
            </p>
          </section>
        )}

        <section className="cp-card a-card">
          <h2 className="cp-title">À payer aux intervenantes</h2>
          {intervenantes.length === 0 ? (
            <p className="cp-empty">Aucune heure ce mois-ci.</p>
          ) : (
            <table className="f-inv" style={{ marginTop: "var(--cp-s-3)" }}>
              <thead>
                <tr>
                  <th>Intervenante</th>
                  <th>Heures</th>
                  <th>Brut</th>
                  <th>Net estimé</th>
                </tr>
              </thead>
              <tbody>
                {intervenantes.map((i) => (
                  <tr key={i.id}>
                    <td>{i.nom}</td>
                    <td>{formatHeures(i.heures)}</td>
                    <td>{eur(i.salaireBrut)}</td>
                    <td>{eur(i.salaireNet)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="f-note">
            Estimation aux barèmes du simulateur d&apos;aides. Les fiches de
            paie font foi.
          </p>
        </section>
      </main>
    </div>
  );
}
