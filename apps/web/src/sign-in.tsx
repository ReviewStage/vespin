import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import { type SocialProvider, socialProviderFromState } from "@repo/features/sign-in-provider";
import { SIGN_IN_UNFINISHED, SocialSignInCard } from "@repo/ui";
import { createAuthClient } from "better-auth/react";
import { useEffect, useRef, useState } from "react";
import { captureSiteEvent, SITE_EVENT, startSiteAnalytics } from "./analytics";
import { useSocialSignIn } from "./sign-in-choices";
import "./styles.css";
import { APP_HOME_LINK } from "@repo/features/link-home";
import { LINK_PLATFORM } from "@repo/features/link-open";
import { previewSignInReturn } from "@repo/features/preview-sign-in";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { UNREPORTED } from "@repo/ui/reported-failure";
import { browserLinkPlatform } from "./link-platform";
import { mountPrerenderedPage } from "./mount-page";

// The provider client forwards the authorization server's signed `oauth_query`
// through social sign-in, so the new Better Auth session resumes this exact
// authorization request, the desktop's or another client's, when Google or
// GitHub returns.
const authClient = createAuthClient({ plugins: [oauthProviderClient()] });

/** The query an authorization request carries to the sign-in page, naming the app asking for it. */
const AUTHORIZATION_PARAM = "client_id";

function providerHint(): SocialProvider | undefined {
  return socialProviderFromState(new URLSearchParams(window.location.search).get("state"));
}

/**
 * The way to the Mac app, offered on a Mac where the page carries no flow
 * to go on with (an app's authorization, a preview's return), as the app's
 * own gate offers it. Note that it is read once the page has mounted,
 * because the page is prerendered without it and its markup must hydrate as
 * it stands.
 */
function useMacAppLink(): string | undefined {
  const [link, setLink] = useState<string>();

  useEffect(() => {
    const search = window.location.search;

    const onlySignIn =
      !new URLSearchParams(search).has(AUTHORIZATION_PARAM) &&
      previewSignInReturn(search) === undefined;

    if (onlySignIn && browserLinkPlatform() === LINK_PLATFORM.MAC) setLink(APP_HOME_LINK);
  }, []);

  return link;
}

/**
 * The page is `@repo/ui`'s one sign-in card, the same one the app's gate
 * draws, offering every provider with the one last used here marked. Where
 * the desktop's `state` names the provider its card chose, it offers that
 * provider alone and starts that sign-in at once, because the desktop files
 * the account under the provider it chose, and says the window may be
 * closed once the app confirms. Either sign-in resumes the authorization the
 * page was opened for, if any, which goes on to consent.
 */
function SignIn(): React.JSX.Element {
  const [provider] = useState(providerHint);

  const { pending, failed, lastUsed, begin } = useSocialSignIn(authClient, {
    // Note that a preview's sign-in step sends its browser here and asks to be returned to, so it can go on to the preview.
    callbackURL: () => previewSignInReturn(window.location.search),
    onBegin: () => captureSiteEvent(SITE_EVENT.SIGN_IN_START),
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
          : `You can close this window after ${PRODUCT_NAME} confirms the sign-in.`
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
