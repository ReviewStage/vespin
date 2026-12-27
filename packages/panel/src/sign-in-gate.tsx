import {
  ACCOUNT_STATUS,
  type AccountProvider,
  type AccountSnapshot,
} from "@repo/credentials/snapshot";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { SIGN_IN_FAILURE, SIGN_IN_FAILURE_WORDS, type SignInFailure } from "@repo/features/words";
import { ANNOUNCE } from "@repo/ui";
import { SocialSignInCard } from "./auth-page/social-sign-in.js";
import { failureShown } from "./failure-report.js";
import { useAnnounceShown } from "./use-announce-shown.js";

// SAFETY: the entries are one per SIGN_IN_FAILURE value, each under its own code.
const SIGN_IN_FAILURE_ANSWERS = Object.fromEntries(
  Object.values(SIGN_IN_FAILURE).map((failure) => [failure, { failure }]),
) as Record<SignInFailure, { readonly failure: SignInFailure }>;

const WAITING_FOR_BROWSER = () => "Waiting for browser";

const FINISH_IN_BROWSER = "Finish in your browser.";

export function SignInGate({
  account,
  waiting,
  failure,
  lastUsed,
  macAppLink,
  onBegin,
  onCancel,
}: {
  account: AccountSnapshot;
  waiting?: AccountProvider;
  failure?: SignInFailure;
  lastUsed?: AccountProvider;
  macAppLink?: string;
  onBegin: (provider: AccountProvider) => void;
  onCancel: () => void;
}): React.JSX.Element {
  const held = account.status === ACCOUNT_STATUS.SIGNING_IN;
  useAnnounceShown(ANNOUNCE.POLITE, waiting ? FINISH_IN_BROWSER : "");

  return (
    <SocialSignInCard
      title={`Sign in to ${PRODUCT_NAME}`}
      error={
        failure === undefined
          ? undefined
          : {
              words: SIGN_IN_FAILURE_WORDS[failure],
              failure: failureShown({
                surface: FAILURE_SURFACE.ACCOUNT_SIGN_IN,
                cause: SIGN_IN_FAILURE_ANSWERS[failure],
                refused: true,
              }),
            }
      }
      macAppLink={macAppLink}
      pending={waiting}
      busyLabel={WAITING_FOR_BROWSER}
      held={held}
      lastUsed={lastUsed}
      cancel={{ label: "Cancel", onPress: onCancel }}
      onPress={onBegin}
    />
  );
}
