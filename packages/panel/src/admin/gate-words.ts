export const ADMIN_GATE_WORDS = {
  SIGNED_OUT: "Your session has ended. Sign in again to read the admin dashboard.",
  forbidden: (email: string | undefined): string =>
    `${email ?? "This account"} does not have the admin role, which is set in the database.`,
} as const;
