import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { getCompteByEmail, type RoleCompte } from "@/lib/airtable";

export const { handlers, auth, signIn, signOut } = NextAuth({
  session: { strategy: "jwt" },
  trustHost: true,
  pages: {
    signIn: "/login",
  },
  providers: [
    Credentials({
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Mot de passe", type: "password" },
      },
      async authorize(credentials) {
        const email = credentials?.email as string | undefined;
        const password = credentials?.password as string | undefined;

        if (!email || !password) return null;

        const compte = await getCompteByEmail(email);
        if (!compte || !compte.actif) return null;
        if (!compte.motDePasseHash) return null;

        const valid = await bcrypt.compare(password, compte.motDePasseHash);
        if (!valid) return null;

        return {
          id: compte.id,
          name: compte.nomComplet,
          email: compte.email,
          nomComplet: compte.nomComplet,
          role: compte.role,
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.intervenantId = user.id;
        token.nomComplet = user.nomComplet;
        token.role = user.role;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.intervenantId as string;
        session.user.nomComplet = token.nomComplet as string | undefined;
        session.user.role = token.role as RoleCompte | undefined;
      }
      return session;
    },
  },
});
