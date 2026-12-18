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
import { LIBELLES_EXONERATION, SALAIRE_BRUT_DEFAUT } from "@/lib/tarifs";

export const metadata: Metadata = {
  title: "Facturation — Caparel",
  robots: { index: false, follow: false },
};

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
              <span className="a-kpi__label">Frais de mandat</span>
              <span className="cp-chip-icon">
                <Icone nom="suivi" />
              </span>
            </div>
            <p className="a-kpi__value a-kpi__value--money">{eur(totaux.fraisMandatHT)}</p>
            <p className="a-kpi__meta">HT · TVA {eur(totaux.tva)}</p>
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
                    <div className="f-head__meta">
                      <span className="cp-badge">
                        Tranche {f.tranche} · {tarifHoraire(f.tarif)}
                      </span>
                      <span className="cp-badge">{LIBELLES_EXONERATION[f.exoneration]}</span>
                    </div>
                  </div>
                  <dl className="f-lignes">
                    <div className="f-ligne f-ligne--total">
                      <dt>Total à régler par la famille</dt>
                      <dd>{eur(f.totalTTC)}</dd>
                    </div>
                    <div className="f-ligne">
                      <dt>
                        {formatHeures(f.heures)} sur {f.interventions} intervention
                        {f.interventions > 1 ? "s" : ""} ({f.heuresParSemaine.toLocaleString("fr-FR")} h/sem.)
                      </dt>
                      <dd>× {tarifHoraire(f.tarif)} TTC</dd>
                    </div>
                    <div className="f-ligne">
                      <dt>dont salaire brut</dt>
                      <dd>{eur(f.salaireBrut)}</dd>
                    </div>
                    {f.lignes.map((l) => (
                      <div className="f-ligne f-ligne--sous" key={l.intervenanteId}>
                        <dt>
                          {l.intervenante} · {formatHeures(l.heures)} × {tarifHoraire(l.brutHoraire)}
                        </dt>
                        <dd>{eur(l.salaireBrut)}</dd>
                      </div>
                    ))}
                    <div className="f-ligne">
                      <dt>dont charges patronales</dt>
                      <dd>{eur(f.chargesPatronales)}</dd>
                    </div>
                    <div className="f-ligne f-ligne--sous">
                      <dt>après exonération de</dt>
                      <dd>− {eur(f.reductionCharges)}</dd>
                    </div>
                    <div className="f-ligne">
                      <dt>dont frais de mandat Caparel TTC</dt>
                      <dd>{eur(f.fraisMandatTTC)}</dd>
                    </div>
                    <div className="f-ligne f-ligne--sous">
                      <dt>HT · TVA 20 %</dt>
                      <dd>
                        {eur(f.fraisMandatHT)} · {eur(f.tva)}
                      </dd>
                    </div>
                  </dl>
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="cp-card a-card">
          <h2 className="cp-title">À payer aux intervenantes</h2>
          {intervenantes.length === 0 ? (
            <p className="cp-empty">Aucune heure ce mois-ci.</p>
          ) : (
            <div className="f-grille" style={{ marginTop: "var(--cp-s-4)" }}>
              {intervenantes.map((i) => (
                <article className="cp-card a-card" key={i.id} style={{ margin: 0 }}>
                  <div className="f-head">
                    <h3 className="cp-title" style={{ fontSize: "var(--cp-fs-lg)" }}>
                      {i.nom}
                    </h3>
                    <div className="f-head__meta">
                      <span className="cp-badge">
                        {tarifHoraire(i.brutHoraire)} brut
                        {i.tauxManquant ? " (par défaut)" : ""}
                      </span>
                    </div>
                  </div>
                  <dl className="f-lignes">
                    <div className="f-ligne f-ligne--total">
                      <dt>Salaire net estimé</dt>
                      <dd>{eur(i.salaireNet)}</dd>
                    </div>
                    <div className="f-ligne">
                      <dt>Salaire brut · {formatHeures(i.heures)}</dt>
                      <dd>{eur(i.salaireBrut)}</dd>
                    </div>
                    {i.parFamille.map((p) => (
                      <div className="f-ligne f-ligne--sous" key={p.clientId}>
                        <dt>
                          chez {p.nom} · {formatHeures(p.heures)}
                        </dt>
                        <dd>{eur(p.salaireBrut)} brut</dd>
                      </div>
                    ))}
                  </dl>
                </article>
              ))}
            </div>
          )}
          <p className="f-note">
            Estimation avec les barèmes du simulateur d&apos;aides : tarif selon
            la moyenne d&apos;heures par semaine sur le mois (35,50 € jusqu&apos;à
            25 h, 34,50 € jusqu&apos;à 40 h, 33,00 € au-delà), charges
            patronales 47,502 % du brut avant exonération, charges salariales
            21,87 %. En mandataire, chaque famille est l&apos;employeur : le
            salaire se déclare famille par famille. Les fiches de paie font foi.
          </p>
        </section>
      </main>
    </div>
  );
}
