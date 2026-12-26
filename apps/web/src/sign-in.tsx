import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import { type SocialProvider, socialProviderFromState } from "@repo/features/sign-in-provider";
import { SIGN_IN_UNFINISHED, SocialSignInCard } from "@repo/panel/auth-page/social-sign-in";
import { createAuthClient } from "better-auth/react";
import { useEffect, useRef, useState } from "react";
import { captureSiteEvent, SITE_EVENT, startSiteAnalytics } from "./analytics";
import { useSocialSignIn } from "./sign-in-choices";
import "./styles.css";
import { APP_HOME_LINK } from "@repo/features/link-home";
import { LINK_PLATFORM } from "@repo/features/link-open";
import { signInStepReturn } from "@repo/features/preview-sign-in";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { UNREPORTED } from "@repo/ui/reported-failure";
import { browserLinkPlatform } from "./link-platform";
import { mountPrerenderedPage } from "./mount-page";

const authClient = createAuthClient({ plugins: [oauthProviderClient()] });

const AUTHORIZATION_PARAM = "client_id";

function providerHint(): SocialProvider | undefined {
  return socialProviderFromState(new URLSearchParams(window.location.search).get("state"));
}

function useMacAppLink(): string | undefined {
  const [link, setLink] = useState<string>();

  useEffect(() => {
    const search = window.location.search;

    const onlySignIn =
      !new URLSearchParams(search).has(AUTHORIZATION_PARAM) &&
      signInStepReturn(search) === undefined;

    if (onlySignIn && browserLinkPlatform() === LINK_PLATFORM.MAC) setLink(APP_HOME_LINK);
  }, []);

  return link;
}

function SignIn(): React.JSX.Element {
  const [provider] = useState(providerHint);

  const { pending, failed, lastUsed, begin } = useSocialSignIn(authClient, {
    callbackURL: () => signInStepReturn(window.location.search),
    onBegin: () => captureSiteEvent(SITE_EVENT.SIGN_IN_START),
    onFailed: (provider) => captureSiteEvent(SITE_EVENT.SIGN_IN_FAIL, { provider }),
  });

  const macAppLink = useMacAppLink();
  const startedFromHint = useRef(false);

  useEffect(() => {
    if (!provider || startedFromHint.current) return;
    startedFromHint.current = true;
    begin(provider);
  }, [provider, begin]);

  return (
    <SocialSignInCard
      title={`Sign in to ${PRODUCT_NAME}`}
      error={failed ? { words: SIGN_IN_UNFINISHED, failure: UNREPORTED.NO_REPORTER } : undefined}
      footnote={
        provider === undefined
          ? undefined
          : `You can close this tab after ${PRODUCT_NAME} confirms the sign-in.`
      }
      providers={provider === undefined ? undefined : [provider]}
      lastUsed={lastUsed}
      macAppLink={macAppLink}
      pending={pending}
      onPress={begin}
    />
  );
}

startSiteAnalytics();

mountPrerenderedPage(<SignIn />);
