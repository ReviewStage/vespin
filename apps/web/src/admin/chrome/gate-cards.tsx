import { PRODUCT_NAME } from "@repo/features/product-name";
import { ADMIN_GATE_WORDS } from "@repo/panel/admin/gate-words";
import { SIGN_IN_CHOSEN } from "@repo/panel/admin/prefs";
import { AuthMark } from "@repo/panel/auth-page/auth-mark";
import { SIGN_IN_UNFINISHED, SocialSignInCard } from "@repo/panel/auth-page/social-sign-in";
import { AuthPage, BUTTON_VARIANT, Button, ViewingAsBanner } from "@repo/ui";
import { UNREPORTED } from "@repo/ui/reported-failure";
import { useMutation } from "@tanstack/react-query";
import { authClient, stopImpersonating } from "../../auth-client";
import { useSocialSignIn } from "../../sign-in-choices";

export function SignInCard(): React.JSX.Element {
  const { pending, failed, lastUsed, begin } = useSocialSignIn(authClient, {
    callbackURL: () => window.location.pathname,
    onStarted: () => SIGN_IN_CHOSEN.write(true),
  });

  return (
    <SocialSignInCard
      title={`${PRODUCT_NAME} admin`}
      lastUsed={lastUsed}
      pending={pending}
      error={failed ? { words: SIGN_IN_UNFINISHED, failure: UNREPORTED.NO_REPORTER } : undefined}
      onPress={begin}
    />
  );
}

export function ForbiddenCard({
  email,
  onSignOut,
}: {
  email: string | undefined;
  onSignOut: () => void;
}): React.JSX.Element {
  const session = authClient.useSession().data;
  const stopping = useMutation({ mutationFn: stopImpersonating });

  const card = (
    <AuthPage
      mark={<AuthMark />}
      title="Not authorized"
      description={ADMIN_GATE_WORDS.forbidden(email)}
    >
      <Button variant={BUTTON_VARIANT.OUTLINE} onClick={onSignOut}>
        Sign out
      </Button>
    </AuthPage>
  );

  if (!session?.session.impersonatedBy) return card;

  return (
    <>
      <ViewingAsBanner
        member={{ name: session.user.name, email: session.user.email }}
        stop={{
          run: () => stopping.mutate(session.user.id),
          busy: stopping.isPending,
          refusal: stopping.data,
          failed: stopping.isError,
        }}
      />
      {card}
    </>
  );
}
