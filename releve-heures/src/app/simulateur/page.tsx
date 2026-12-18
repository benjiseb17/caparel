import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import Header from "@/components/charte/Header";
import { navReferent } from "@/lib/navigation";
import { getCompteById } from "@/lib/airtable";

export const metadata: Metadata = {
  title: "Simulateur d'aides — Caparel",
  robots: { index: false, follow: false },
};

export default async function SimulateurPage() {
  const session = await auth();

  if (!session?.user?.id) {
    redirect("/login");
  }

  // Même garde que « Mes familles » : rôle relu dans Airtable à chaque visite.
  const profil = await getCompteById(session.user.id);

  if (profil?.role !== "referent") {
    redirect("/");
  }

  return (
    <div
      className="cp-root"
      style={{ display: "flex", flexDirection: "column", height: "100dvh" }}
    >
      <Header liens={navReferent(profil.accesComplet)} actif="/simulateur" />
      <iframe
        src="/simulateur/contenu"
        title="Simulateur d'aides Caparel"
        style={{ flex: 1, width: "100%", border: 0, display: "block" }}
      />
    </div>
  );
}
