import { LANDING_TONE, type LandingTone } from "@repo/features/landing-outcome";
import { APP_HOME_LINK, IOS_APP_HOME_LINK } from "@repo/features/link-home";
import { LINK_PLATFORM, type LinkPlatform, OPEN_IN_APP } from "@repo/features/link-open";
import {
  INVITATION_OFFER_QUERY,
  INVITATION_OFFER_REFUSAL,
  type InvitationAcceptQuery,
  invitationAcceptQuery,
  type WorkspaceInvitation,
} from "@repo/features/workspace-invitation-wire";
import { AuthMark, AuthWorkspaceMark } from "@repo/panel/auth-page/auth-mark";
import { SIGN_IN_UNFINISHED, SocialSignInCard } from "@repo/panel/auth-page/social-sign-in";
import { QUERY_ROOT } from "@repo/panel/query-keys";
import { AuthPage, BUTTON_VARIANT, Button, ButtonLink } from "@repo/ui";
import { queryOptions, skipToken, useMutation, useQuery } from "@tanstack/react-query";
import { organizationClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import { useEffect, useState } from "react";
import { captureSiteEvent, INVITATION_WAY, SITE_EVENT, startSiteAnalytics } from "./analytics";
import { browserLinkPlatform } from "./link-platform";
import { OPEN_APP } from "./open-app";
import { SiteDownload, WEB_APP_URL } from "./SiteChrome";
import { useSocialSignIn } from "./sign-in-choices";
import { browserClient } from "./web-browser-client";
import "./styles.css";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { INVITED_ROLE_WORDS } from "@repo/features/workspace-settings-words";
import { UNREPORTED } from "@repo/ui/reported-failure";
import { mountPrerenderedPage } from "./mount-page";

const authClient = createAuthClient({ plugins: [organizationClient()] });

const INVITATION_ERROR = {
  NOT_RECIPIENT: "YOU_ARE_NOT_THE_RECIPIENT_OF_THE_INVITATION",
  UNVERIFIED_ACCEPT: "EMAIL_VERIFICATION_REQUIRED_BEFORE_ACCEPTING_OR_REJECTING_INVITATION",
} as const;

const SPENT_STATUS = 400;

const VIEW = {
  WORKING: "working",
  SIGN_IN: "sign-in",
  OFFER: "offer",
  SAID: "said",
  OPENING: "opening",
} as const;

type View =
  | { readonly kind: typeof VIEW.WORKING }
  | {
      readonly kind: typeof VIEW.SIGN_IN;
      readonly title: string;
      readonly body: string;
      readonly footnote?: string;
    }
  | {
      readonly kind: typeof VIEW.SAID;
      readonly title: string;
      readonly body: string;
      readonly tone: LandingTone | undefined;
    }
  | {
      readonly kind: typeof VIEW.OPENING;
      readonly title: string;
      readonly workspace: JoinedWorkspace;
    }
  | ({
      readonly kind: typeof VIEW.OFFER;
      readonly id: string;
      readonly inviter: string | undefined;
      readonly role: WorkspaceInvitation["role"];
    } & JoinedWorkspace);

interface JoinedWorkspace {
  readonly name: string;
  readonly pictureUrl: string | undefined;
}

interface OfferedWorkspace extends JoinedWorkspace {
  readonly id: string;
}

const WORKING: View = { kind: VIEW.WORKING };

const SPENT: View = said(
  "This invitation is no longer valid",
  "It has expired, already been used, or been canceled.",
  LANDING_TONE.DANGER,
);

function said(title: string, body: string, tone?: LandingTone): View {
  return { kind: VIEW.SAID, title, body, tone };
}

function signIn(title: string, body: string, footnote?: string): View {
  return footnote === undefined
    ? { kind: VIEW.SIGN_IN, title, body }
    : { kind: VIEW.SIGN_IN, title, body, footnote };
}

function inWorkspace(title: string, workspace: JoinedWorkspace): View {
  return { kind: VIEW.OPENING, title, workspace };
}

interface Addresses {
  readonly invited: string | undefined;
  readonly signedIn: string;
}

function otherAddress({ invited, signedIn }: Addresses): View {
  if (invited === undefined) {
    return signIn(
      "This invitation is for someone else",
      `You're signed in as ${signedIn}. Sign in with the account at the address you were invited at.`,
    );
  }

  return signIn(
    `This invitation is for ${invited}`,
    `You're signed in as ${signedIn}. Sign in with the account that uses ${invited}: your Google and GitHub accounts may use different addresses.`,
  );
}

function unverified(email: string): View {
  return signIn(
    "Your address isn't verified",
    `Google or GitHub has not verified ${email}. Verify it there, or sign in with an account whose address is verified.`,
  );
}

const UNREACHED: View = said(
  `${PRODUCT_NAME} could not be reached`,
  "Reload this page to try again.",
  LANDING_TONE.DANGER,
);

function refused(
  error: { readonly status: number; readonly code?: string | undefined },
  addresses: Addresses,
): View {
  if (error.code === INVITATION_ERROR.NOT_RECIPIENT) return otherAddress(addresses);

  if (error.code === INVITATION_ERROR.UNVERIFIED_ACCEPT) return unverified(addresses.signedIn);

  if (error.status === SPENT_STATUS) return SPENT;

  return UNREACHED;
}

function invitationOfferQuery(
  id: string | undefined,
  signedIn: string | undefined,
  verified: boolean | undefined,
) {
  return queryOptions({
    queryKey: [QUERY_ROOT.INVITATION_OFFER, id, signedIn, verified],
    queryFn:
      id === undefined || signedIn === undefined
        ? skipToken
        : () => browserClient.workspaceInvitations.offer({ [INVITATION_OFFER_QUERY.ID]: id }),
    staleTime: Infinity,
    retry: false,
  });
}

type OfferAnswer = Awaited<ReturnType<typeof browserClient.workspaceInvitations.offer>>;

function offerView(
  answer: OfferAnswer,
  id: string,
  query: InvitationAcceptQuery,
  signedIn: string,
): View {
  if ("member" in answer) {
    const { workspaceName, pictureUrl } = answer.member;

    return inWorkspace(`You're already in ${workspaceName}`, { name: workspaceName, pictureUrl });
  }

  if ("refused" in answer) {
    if (answer.refused === INVITATION_OFFER_REFUSAL.NOT_RECIPIENT) {
      return otherAddress({ invited: query.email, signedIn });
    }

    if (answer.refused === INVITATION_OFFER_REFUSAL.UNVERIFIED) return unverified(signedIn);

    return SPENT;
  }

  return {
    kind: VIEW.OFFER,
    id,
    name: answer.offer.workspaceName,
    pictureUrl: answer.offer.pictureUrl,
    inviter: answer.offer.inviter?.name,
    role: answer.offer.role,
  };
}

function readView(
  query: InvitationAcceptQuery,
  signedIn: string | undefined,
  failed: boolean,
  answer: OfferAnswer | undefined,
): View {
  if (signedIn === undefined) {
    return signIn(
      "Sign in to accept your invitation",
      `Use the Google or GitHub account at ${query.email ?? "the address you were invited at"}.`,
    );
  }

  if (query.id === undefined) {
    return said(
      "Nothing to accept",
      "Open the invitation link you were sent.",
      LANDING_TONE.DANGER,
    );
  }

  if (failed) return UNREACHED;

  if (answer === undefined) return WORKING;

  return offerView(answer, query.id, query, signedIn);
}

async function accept(offer: OfferedWorkspace, addresses: Addresses): Promise<View> {
  const accepted = await authClient.organization.acceptInvitation({ invitationId: offer.id });

  if (accepted.error) return refused(accepted.error, addresses);

  return inWorkspace(`You joined ${offer.name}`, {
    name: offer.name,
    pictureUrl: offer.pictureUrl,
  });
}

function titleOf(view: View): string {
  if (view.kind === VIEW.WORKING) return "Opening your invitation…";

  if (view.kind === VIEW.OFFER) return `Join ${view.name}`;

  return view.title;
}

const NEXT_WORDS: Record<LinkPlatform, string> = {
  [LINK_PLATFORM.MAC]: `Open ${PRODUCT_NAME} on your Mac to get started.`,
  [LINK_PLATFORM.IOS]: `Open ${PRODUCT_NAME} to get started, or continue in your browser.`,
  [LINK_PLATFORM.OTHER]: `Taking you to ${PRODUCT_NAME} in your browser.`,
};

function descriptionOf(view: View, platform: LinkPlatform): React.ReactNode {
  if (view.kind === VIEW.WORKING) return undefined;

  if (view.kind === VIEW.OPENING) return NEXT_WORDS[platform];

  if (view.kind !== VIEW.OFFER) return view.body;
  const as = INVITED_ROLE_WORDS[view.role];

  if (view.inviter === undefined) {
    return `You're invited to join ${view.name} on ${PRODUCT_NAME}${as}.`;
  }

  return `${view.inviter} invited you to join ${view.name} on ${PRODUCT_NAME}${as}.`;
}

function joiningAs(email: string): string {
  return `You'll join as ${email}.`;
}

function markOf(view: View): React.JSX.Element {
  if (view.kind === VIEW.OFFER) return <AuthWorkspaceMark name={view.name} src={view.pictureUrl} />;

  if (view.kind === VIEW.OPENING) {
    return (
      <AuthWorkspaceMark
        name={view.workspace.name}
        src={view.workspace.pictureUrl}
        tone={LANDING_TONE.COMPLETE}
      />
    );
  }

  return <AuthMark tone={view.kind === VIEW.SAID ? view.tone : undefined} />;
}

const OPEN_ON: Record<LinkPlatform, string | undefined> = {
  [LINK_PLATFORM.MAC]: APP_HOME_LINK,
  [LINK_PLATFORM.IOS]: undefined,
  [LINK_PLATFORM.OTHER]: WEB_APP_URL,
};

function useOpenWorkspace(view: View, platform: LinkPlatform): void {
  const opening = view.kind === VIEW.OPENING;
  const destination = OPEN_ON[platform];
  useEffect(() => {
    if (!opening || destination === undefined) return;
    window.location.replace(destination);
  }, [opening, destination]);
}

function WaysIn({ platform }: { platform: LinkPlatform }): React.JSX.Element {
  const browser = (
    <ButtonLink
      href={WEB_APP_URL}
      variant={platform === LINK_PLATFORM.MAC ? BUTTON_VARIANT.QUIET : BUTTON_VARIANT.PRIMARY}
      onClick={() =>
        captureSiteEvent(SITE_EVENT.INVITATION_OPEN_PRESS, { way: INVITATION_WAY.BROWSER })
      }
    >
      Continue in your browser
    </ButtonLink>
  );

  if (platform === LINK_PLATFORM.IOS) {
    return (
      <>
        {browser}
        <ButtonLink href={IOS_APP_HOME_LINK} variant={BUTTON_VARIANT.OUTLINE}>
          {OPEN_IN_APP}
        </ButtonLink>
      </>
    );
  }

  if (platform !== LINK_PLATFORM.MAC) return browser;

  return (
    <>
      <ButtonLink
        href={APP_HOME_LINK}
        variant={BUTTON_VARIANT.PRIMARY}
        onClick={() =>
          captureSiteEvent(SITE_EVENT.INVITATION_OPEN_PRESS, { way: INVITATION_WAY.MAC_APP })
        }
      >
        {OPEN_APP}
      </ButtonLink>
      <SiteDownload variant={BUTTON_VARIANT.OUTLINE} />
      {browser}
    </>
  );
}

function SignInCard({
  title,
  body,
  footnote,
}: {
  title: string;
  body: string;
  footnote: string | undefined;
}): React.JSX.Element {
  const { pending, failed, lastUsed, begin } = useSocialSignIn(authClient);

  return (
    <SocialSignInCard
      title={title}
      description={body}
      footnote={footnote}
      lastUsed={lastUsed}
      pending={pending}
      error={failed ? { words: SIGN_IN_UNFINISHED, failure: UNREPORTED.NO_REPORTER } : undefined}
      onPress={begin}
    />
  );
}

function AcceptInvitation(): React.JSX.Element {
  const [query] = useState(() => invitationAcceptQuery(window.location.search));
  const [platform] = useState(browserLinkPlatform);
  const session = authClient.useSession();
  const signedIn = session.data?.user.email;
  const verified = session.data?.user.emailVerified;
  const offer = useQuery(invitationOfferQuery(query.id, signedIn, verified));

  const joining = useMutation({
    mutationFn: (invitation: OfferedWorkspace) =>
      accept(invitation, { invited: query.email, signedIn: signedIn ?? "" }),
  });

  const view =
    joining.data ??
    (session.isPending ? WORKING : readView(query, signedIn, offer.isError, offer.data));

  useOpenWorkspace(view, platform);

  const join = (invitation: OfferedWorkspace) => {
    if (joining.isPending) return;
    joining.mutate(invitation);
  };

  if (view.kind === VIEW.SIGN_IN) {
    return <SignInCard title={view.title} body={view.body} footnote={view.footnote} />;
  }

  return (
    <AuthPage
      mark={markOf(view)}
      title={titleOf(view)}
      description={descriptionOf(view, platform)}
      footnote={
        view.kind === VIEW.OFFER && signedIn !== undefined ? joiningAs(signedIn) : undefined
      }
    >
      {view.kind === VIEW.OFFER ? (
        <Button
          variant={BUTTON_VARIANT.PRIMARY}
          busy={joining.isPending}
          busyLabel="Joining"
          onClick={() => join(view)}
        >
          Accept invitation
        </Button>
      ) : null}
      {view.kind === VIEW.OPENING ? <WaysIn platform={platform} /> : null}
    </AuthPage>
  );
}

startSiteAnalytics();

mountPrerenderedPage(<AcceptInvitation />);
