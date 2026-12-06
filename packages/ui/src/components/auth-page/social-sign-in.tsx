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
import { ProviderButton, type ProviderButtonCancel } from "../provider-button/provider-button.js";
import { TextLink } from "../text-link/text-link.js";
import { TEXT_LINK_LOOK } from "../text-link/text-link-look.js";
import { AuthPage } from "./auth-page.js";

export const SIGN_IN_UNFINISHED = SIGN_IN_FAILURE_WORDS[SIGN_IN_FAILURE.UNFINISHED];

const EVERY_PROVIDER = Object.values(SOCIAL_PROVIDER);

const OPENING = (label: string) => `Opening ${label}`;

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
  pending: SocialProvider | undefined;
  busyLabel?: (label: string) => string;
  held?: boolean;
  lastUsed?: SocialProvider | undefined;
  cancel?: ProviderButtonCancel | undefined;
  onPress: (provider: SocialProvider) => void;
}): React.JSX.Element {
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

function SignInMark(): React.JSX.Element {
  return (
    <span className="ui-sign-in-mark inline-flex size-auth-mark">
      <ProductMark fill />
    </span>
  );
}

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
  macAppLink?: string | undefined;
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
