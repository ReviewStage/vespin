import { ACCOUNT_PROVIDER, ACCOUNT_STATUS, type AccountProvider } from "@repo/credentials/snapshot";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { SOCIAL_PROVIDER_LABEL } from "@repo/features/sign-in-provider";
import { SIGN_IN_FAILURE, SIGN_IN_FAILURE_WORDS, type SignInFailure } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { AuthPage, PROVIDER_MARK_ASSET, ProviderButton, Screen } from "@repo/ui-native";
import { useState } from "react";
import { noteSignedIn } from "../../app-ready.js";
import { reportSignInEnd, SIGN_IN_END } from "../../crash-reports.js";
import { useHostActs } from "../../host/host-provider.js";

export { ScreenBoundary as ErrorBoundary } from "../../screen-boundary.js";

const WAYS_IN = [
  { provider: ACCOUNT_PROVIDER.GOOGLE, mark: PROVIDER_MARK_ASSET.GOOGLE },
  { provider: ACCOUNT_PROVIDER.GITHUB, mark: PROVIDER_MARK_ASSET.GITHUB },
] as const;

export default function SignInScreen() {
  const acts = useHostActs();
  const [opening, setOpening] = useState<AccountProvider | undefined>(undefined);
  const [failure, setFailure] = useState<SignInFailure | undefined>(undefined);

  const signIn = (provider: AccountProvider) => {
    setOpening(provider);
    setFailure(undefined);
    acts[ACT_KIND.ACCOUNT_BEGIN_SIGN_IN]({ provider })
      .then(
        (answer) => {
          if ("failure" in answer) {
            reportSignInEnd(provider, answer.failure);
            setFailure(answer.failure);

            return;
          }

          if (answer.account.status !== ACCOUNT_STATUS.SIGNED_IN) {
            reportSignInEnd(provider, SIGN_IN_END.CLOSED);

            return;
          }

          noteSignedIn();
        },
        (refusal) => {
          reportSignInEnd(
            provider,
            SIGN_IN_FAILURE.UNFINISHED,
            refusal instanceof Error ? refusal : undefined,
          );
          setFailure(SIGN_IN_FAILURE.UNFINISHED);
        },
      )
      .finally(() => setOpening(undefined));
  };

  return (
    <Screen>
      <AuthPage
        title={`Sign in to ${PRODUCT_NAME}`}
        error={failure === undefined ? undefined : SIGN_IN_FAILURE_WORDS[failure]}
      >
        {WAYS_IN.map(({ provider, mark }) => (
          <ProviderButton
            key={provider}
            label={`${opening === provider ? "Opening" : "Continue with"} ${SOCIAL_PROVIDER_LABEL[provider]}`}
            mark={mark}
            disabled={opening !== undefined}
            onPress={() => signIn(provider)}
          />
        ))}
      </AuthPage>
    </Screen>
  );
}
