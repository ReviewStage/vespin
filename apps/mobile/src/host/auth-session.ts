import { AUTH_SESSION_END, type AuthSession } from "@repo/credentials";
import { dismissAuthSession, openAuthSessionAsync } from "expo-web-browser";

export const webAuthSession: AuthSession = {
  open: async (url, callbackUrl) => {
    const result = await openAuthSessionAsync(url, callbackUrl, {
      preferEphemeralSession: false,
      preferUniversalLinks: true,
    });

    return result.type === "success"
      ? { end: AUTH_SESSION_END.REDIRECTED, url: result.url }
      : { end: AUTH_SESSION_END.CLOSED };
  },
  dismiss: () => {
    dismissAuthSession();
  },
};

export async function openSignInSheet(url: string, landing: string): Promise<void> {
  await openAuthSessionAsync(url, landing, {
    preferEphemeralSession: false,
    preferUniversalLinks: true,
  }).catch((cause: unknown) => {
    console.error("The sign-in sheet did not open.", cause);
    throw cause;
  });
}

export function openSheetUntilClosed(url: string, landing: string): Promise<void> {
  return openAuthSessionAsync(url, landing, {
    preferEphemeralSession: false,
    preferUniversalLinks: true,
  }).then(() => undefined);
}
