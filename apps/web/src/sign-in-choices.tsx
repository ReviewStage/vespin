import type { SocialProvider } from "@repo/features/sign-in-provider";
import { SIGN_IN_UNFINISHED, SocialSignInCard } from "@repo/panel/auth-page/social-sign-in";
import { readLastSignIn } from "@repo/panel/last-sign-in";
import { UNREPORTED } from "@repo/ui/reported-failure";
import { useMutation } from "@tanstack/react-query";
import type { createAuthClient } from "better-auth/react";
import { useEffect, useState } from "react";

type SocialSignIn = Pick<ReturnType<typeof createAuthClient>, "signIn">;

interface SocialSignInState {
  readonly pending: SocialProvider | undefined;
  readonly failed: boolean;
  readonly lastUsed: SocialProvider | undefined;
  readonly begin: (provider: SocialProvider) => void;
}

interface SocialSignInOptions {
  readonly callbackURL?: () => string | undefined;
  readonly onBegin?: () => void;
  readonly onStarted?: () => void;
  readonly onFailed?: (provider: SocialProvider) => void;
}

const CURRENT_ADDRESS = () => `${window.location.pathname}${window.location.search}`;

export function useSocialSignIn(
  client: SocialSignIn,
  { callbackURL = CURRENT_ADDRESS, onBegin, onStarted, onFailed }: SocialSignInOptions = {},
): SocialSignInState {
  const opening = useMutation({
    mutationFn: async (provider: SocialProvider) => {
      const result = await client.signIn.social({ provider, callbackURL: callbackURL() });

      if (result.error) throw new Error("The sign-in could not start.");
    },
    onMutate: () => onBegin?.(),
    onSuccess: () => onStarted?.(),
    onError: (_error, provider) => onFailed?.(provider),
  });

  const [lastUsed, setLastUsed] = useState<SocialProvider>();

  useEffect(() => setLastUsed(readLastSignIn()), []);

  const begin = (provider: SocialProvider) => {
    if (opening.isPending || opening.isSuccess) return;
    opening.mutate(provider);
  };

  return {
    pending: opening.isPending || opening.isSuccess ? opening.variables : undefined,
    failed: opening.isError,
    lastUsed,
    begin,
  };
}

export function SignInCard({
  client,
  title,
  body,
}: {
  client: SocialSignIn;
  title: string;
  body: string;
}): React.JSX.Element {
  const { pending, failed, lastUsed, begin } = useSocialSignIn(client);

  return (
    <SocialSignInCard
      title={title}
      description={body}
      lastUsed={lastUsed}
      pending={pending}
      error={failed ? { words: SIGN_IN_UNFINISHED, failure: UNREPORTED.NO_REPORTER } : undefined}
      onPress={begin}
    />
  );
}
