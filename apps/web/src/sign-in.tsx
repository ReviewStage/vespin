import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import { type SocialProvider, socialProviderFromState } from "@repo/features/sign-in-provider";
import { AuthMark, SIGN_IN_UNFINISHED, SocialSignInCard } from "@repo/ui";
import { createAuthClient } from "better-auth/react";
import { useEffect, useRef, useState } from "react";
import { captureSiteEvent, SITE_EVENT, startSiteAnalytics } from "./analytics";
import { useSocialSignIn } from "./sign-in-choices";
import "./styles.css";
import { APP_HOME_LINK } from "@repo/features/link-home";
import { LINK_PLATFORM } from "@repo/features/link-open";
import { previewSignInReturn } from "@repo/features/preview-sign-in";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { readLastSignIn } from "@repo/panel/last-sign-in";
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
 * What the card reads from this browser alone: the provider it last signed
 * in with, and the way to the Mac app, offered on a Mac where the page
 * carries no flow to go on with (an app's authorization, a preview's
 * return), as the app's own gate offers it. Note that both are read once the
 * page has mounted, because the page is prerendered with neither and its
 * markup must hydrate as it stands.
 */
function useBrowserSignIn(): { lastUsed?: SocialProvider; macAppLink?: string } {
  const [browser, setBrowser] = useState<{ lastUsed?: SocialProvider; macAppLink?: string }>({});

  useEffect(() => {
    const search = window.location.search;
    const lastUsed = readLastSignIn();

    const onlySignIn =
      !new URLSearchParams(search).has(AUTHORIZATION_PARAM) &&
      previewSignInReturn(search) === undefined;

    setBrowser({
      ...(lastUsed === undefined ? undefined : { lastUsed }),
      ...(onlySignIn && browserLinkPlatform() === LINK_PLATFORM.MAC
        ? { macAppLink: APP_HOME_LINK }
        : undefined),
    });
  }, []);

  return browser;
}

/**
 * The page is `@repo/ui`'s one sign-in card, the same one the app's gate
 * draws. Where the desktop's `state` names the provider its card chose, it
 * opens on that provider's mark offering that provider's button alone, and
 * starts that sign-in at once. Otherwise, a page opened by hand or an
 * authorization whose `state` names no provider, another client's, opens on
 * the app's mark and offers every provider, the one last used here marked;
 * either sign-in resumes the authorization, which goes on to consent. It
 * drops the closing note there, since the browser goes on to that client
 * rather than back to the app.
 */
function SignIn(): React.JSX.Element {
  const [provider] = useState(providerHint);

  const { pending, failed, begin } = useSocialSignIn(authClient, {
    // Note that a preview's sign-in step sends its browser here and asks to be returned to, so it can go on to the preview.
    callbackURL: () => previewSignInReturn(window.location.search),
    onBegin: () => captureSiteEvent(SITE_EVENT.SIGN_IN_START),
  });

  const browser = useBrowserSignIn();
  const startedFromHint = useRef(false);

  useEffect(() => {
    if (!provider || startedFromHint.current) return;
    startedFromHint.current = true;
    begin(provider);
  }, [provider, begin]);

  const error = failed ? { words: SIGN_IN_UNFINISHED, failure: UNREPORTED.NO_REPORTER } : undefined;

  if (!provider) {
    return (
      <SocialSignInCard
        title={`Sign in to ${PRODUCT_NAME}`}
        error={error}
        lastUsed={browser.lastUsed}
        macAppLink={browser.macAppLink}
        pending={pending}
        onPress={begin}
      />
    );
  }

  return (
    <SocialSignInCard
      mark={<AuthMark provider={provider} />}
      title={`Sign in to ${PRODUCT_NAME}`}
      error={error}
      footnote={`You can close this window after ${PRODUCT_NAME} confirms the sign-in.`}
      providers={[provider]}
      pending={pending}
      onPress={begin}
    />
  );
}

startSiteAnalytics();

mountPrerenderedPage(<SignIn />);
