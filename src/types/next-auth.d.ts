// src/types/next-auth.d.ts
import type { DefaultSession, DefaultUser } from "next-auth";

/**
 * NextAuth module augmentation
 * - Adds a stable `id` to `Session.user`, `User`, and `JWT`.
 * - Keep this file as a module (via type import + `export {}`) to avoid global pollution.
 */
declare module "next-auth" {
  interface Session {
    user: {
      /** Your app’s User ID (e.g., Firebase UID or DB PK) */
      id: string;
    } & DefaultSession["user"];
  }

  interface User extends DefaultUser {
    /** Your app’s User ID (e.g., Firebase UID or DB PK) */
    id: string;
    // Add other custom user fields here if you ever need them.
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    /** Carry the same id through the token if you use the JWT strategy */
    id: string;
  }
}

// Ensure this file is treated as a module.
export {};
