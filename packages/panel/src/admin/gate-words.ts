/**
 * gate-words.ts -- what the admin gate says where it refused a read, in the web's standalone page and the app's Admin place alike.
 */

/** The gate's refusals: the session gone, and an account without the admin role, named where the caller knows its email. */
export const ADMIN_GATE_WORDS = {
  SIGNED_OUT: "Your session has ended. Sign in again to read the admin dashboard.",
  forbidden: (email: string | undefined): string =>
    `${email ?? "This account"} does not have the admin role, which is set in the database.`,
} as const;
