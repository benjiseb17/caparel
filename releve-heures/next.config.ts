import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Le simulateur d'aides est lu sur disque par sa route : il faut l'embarquer
  // explicitement dans le paquet déployé.
  outputFileTracingIncludes: {
    "/simulateur/contenu": ["./src/simulateur/**/*"],
  },
};

export default nextConfig;
