/**
 * social-sign-in.tsx -- the one sign-in card every signed-out entry draws: the product's mark, its title, a gate button per provider, and the way to the Mac app.
 *
 * The panel's gate (signed out in the desktop window or a web tab), the
 * site's `/sign-in`, and every page that asks for a sign-in before it goes
 * on draw this card, so a reader meets one sign-in wherever they arrive.
 * Each provider is a gate-size ProviderButton: the way in taken last
 * (`lastUsed`) is the filled one and wears "Last used", and with none kept
 * among those offered the first offered, Google, is filled. The two never trade places, so the hand that knows
 * where GitHub is still finds it there. While one provider's sign-in is out
 * (`pending`), its button says so (`busyLabel`) and the others stand
 * disabled; `held` disables them all for a sign-in begun elsewhere.
 */

import { OPEN_IN_MAC_APP } from "@repo/features/link-open";
import {
  SOCIAL_PROVIDER,
  SOCIAL_PROVIDER_LABEL,
  type SocialProvider,
} from "@repo/features/sign-in-provider";
import { SIGN_IN_FAILURE, SIGN_IN_FAILURE_WORDS } from "@repo/features/words";
import type { ReactNode } from "react";
import { ProductMark } from "../../marks/product-mark.js";
import type { ShownError } from "../../reported-failure.js";
import { said } from "../../said.js";
import {
  PROVIDER_BUTTON_SIZE,
  ProviderButton,
  type ProviderButtonCancel,
} from "../provider-button/provider-button.js";
import { TextLink } from "../text-link/text-link.js";
import { TEXT_LINK_LOOK } from "../text-link/text-link-look.js";
import { AuthPage } from "./auth-page.js";

export const SIGN_IN_UNFINISHED = SIGN_IN_FAILURE_WORDS[SIGN_IN_FAILURE.UNFINISHED];

/** Every provider, in the order the card stands them. */
const EVERY_PROVIDER = Object.values(SOCIAL_PROVIDER);

/** What a pending button says by default: the provider's page being opened. */
const OPENING = (label: string) => `Opening ${label}`;

/** The gate buttons, one per provider, the last used filled and marked. */
export function SocialSignInChoices({
  providers = EVERY_PROVIDER,
  pending,
  busyLabel = OPENING,
  held = false,
  lastUsed,
  cancel,
  onPress,
}: {
  providers?: readonly SocialProvider[] | undefined;
  /** The provider whose sign-in is out, if one is. */
  pending: SocialProvider | undefined;
  /** What the pending button says, from its provider's name; "Opening" it by default. */
  busyLabel?: (label: string) => string;
  /** Whether a sign-in begun elsewhere holds every button. */
  held?: boolean;
  /** The provider this browser or Mac last signed in with; absent while none is kept. */
  lastUsed?: SocialProvider | undefined;
  /** The pending button's way back, where the wait can be taken back here. */
  cancel?: ProviderButtonCancel | undefined;
  onPress: (provider: SocialProvider) => void;
}): React.JSX.Element {
  // Note that the filled one is the last used where it is offered, else the first offered.
  const primary = lastUsed !== undefined && providers.includes(lastUsed) ? lastUsed : providers[0];

  return (
    <>
      {providers.map((provider) => {
        const label = SOCIAL_PROVIDER_LABEL[provider];

        return (
          <ProviderButton
            key={provider}
            provider={provider}
            name={label}
            size={PROVIDER_BUTTON_SIZE.GATE}
            primary={primary === provider}
            lastUsed={lastUsed === provider}
            busy={pending === provider}
            busyLabel={busyLabel(label)}
            cancel={pending === provider ? cancel : undefined}
            disabled={held || pending !== undefined}
            onPress={() => onPress(provider)}
          />
        );
      })}
    </>
  );
}

/** The product's mark at the artwork's size, which the card stands over its title wherever it is drawn. */
function SignInMark(): React.JSX.Element {
  return (
    <span className="ui-sign-in-mark inline-flex size-auth-mark">
      <ProductMark fill />
    </span>
  );
}

/** The card's footnote: the page's own words, then the way to the Mac app where there is one. */
function footnoteOf(footnote: ReactNode, macAppLink: string | undefined): ReactNode {
  const link =
    macAppLink === undefined ? null : (
      <TextLink href={macAppLink} look={TEXT_LINK_LOOK.UNDERLINED}>
        {OPEN_IN_MAC_APP}
      </TextLink>
    );

  if (!said(footnote)) return link;

  return link === null ? (
    footnote
  ) : (
    <>
      {footnote}
      <br />
      {link}
    </>
  );
}

/** The sign-in card, alone on its page: the mark over the title, the providers, and its footnote. */
export function SocialSignInCard({
  title,
  description,
  footnote,
  macAppLink,
  error,
  ...choices
}: Parameters<typeof SocialSignInChoices>[0] & {
  title: ReactNode;
  description?: ReactNode;
  footnote?: ReactNode;
  /** The link that opens the Mac app instead; absent where none is offered. */
  macAppLink?: string | undefined;
  /** Why the last sign-in ended without landing. */
  error?: ShownError | undefined;
}): React.JSX.Element {
  return (
    <AuthPage
      mark={<SignInMark />}
      title={title}
      description={description}
      error={error}
      footnote={footnoteOf(footnote, macAppLink)}
    >
      <SocialSignInChoices {...choices} />
    </AuthPage>
  );
}
