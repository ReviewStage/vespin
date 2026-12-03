import type { AccountSnapshot } from "@repo/credentials/snapshot";
import { ACCOUNT_STATUS, type AccountProvider } from "@repo/credentials/snapshot";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { SIGN_IN_FAILURE, SIGN_IN_FAILURE_WORDS, type SignInFailure } from "@repo/features/words";
import { ANNOUNCE, SocialSignInCard } from "@repo/ui";
import { failureShown } from "./failure-report.js";
import { useAnnounceShown } from "./use-announce-shown.js";

/**
 * Each sign-in failure as the answer its report carries, whose key is the
 * report's code, so a failed sign-in says why in Sentry. Note that each is one
 * object for good, because a report is matched by its cause's identity and a
 * new object on every draw would report the same failure again.
 */
// SAFETY: the entries are one per SIGN_IN_FAILURE value, each under its own code.
const SIGN_IN_FAILURE_ANSWERS = Object.fromEntries(
  Object.values(SIGN_IN_FAILURE).map((failure) => [failure, { failure }]),
) as Record<SignInFailure, { readonly failure: SignInFailure }>;

/** What the waited button says. */
const WAITING_FOR_BROWSER = () => "Waiting for browser";

/** What the gate says while it waits on the browser. */
const FINISH_IN_BROWSER = "Finish in your browser.";

/**
 * The sign-in, alone in the window on `@repo/ui`'s one sign-in card, the
 * same card the site's `/sign-in` draws: the product's mark over the two ways in.
 * A press sends the browser to the provider and the gate waits in place —
 * the pressed button says so, the other stands disabled, and Cancel at the
 * waited button's trailing edge takes the wait back — because the browser
 * holds the actual work and there is nothing else here to do meanwhile.
 * Note that the wait adds no line to the card, because the card is centered
 * in the window and a line arriving under the buttons would move them; a
 * reader hears "Finish in your browser." through the announcer instead. The way in this Mac took last is the filled one
 * and says so; with none kept, Google is. The two never trade places, so the
 * hand that knows where GitHub is still finds it there.
 */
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
  /** Whose sign-in the gate is waiting on; absent while none was begun here. */
  waiting?: AccountProvider;
  /** Why the last attempt ended without landing, from the flow's owner. */
  failure?: SignInFailure;
  /** The provider this Mac last signed in with; absent while none is kept. */
  lastUsed?: AccountProvider;
  /** The link that opens the Mac app instead, which a shell that is not the Mac app offers; absent in the Mac app. */
  macAppLink?: string;
  /** Sends the browser to the provider; the gate then waits on it. */
  onBegin: (provider: AccountProvider) => void;
  onCancel: () => void;
}): React.JSX.Element {
  // A sign-in begun from no press of this gate still holds both buttons.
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
