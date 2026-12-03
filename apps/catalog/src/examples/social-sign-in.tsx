import { SOCIAL_PROVIDER } from "@repo/features/sign-in-provider";
import { GAP, SocialSignInChoices, Stack } from "@repo/ui";
import type { Example } from "../example";
import { CatalogSection } from "../section";

/**
 * social-sign-in.tsx -- a button for every social provider, GitHub used
 * last, then one opening while the others stand unavailable, and one
 * provider's button on its own.
 */

function SocialSignIn(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="social-sign-in-choices" title="Every provider, then one opening">
        <Stack gap={GAP.CONTROL}>
          <SocialSignInChoices
            pending={undefined}
            lastUsed={SOCIAL_PROVIDER.GITHUB}
            onPress={() => undefined}
          />
        </Stack>
        <Stack gap={GAP.CONTROL}>
          <SocialSignInChoices
            pending={Object.values(SOCIAL_PROVIDER)[0]}
            onPress={() => undefined}
          />
        </Stack>
      </CatalogSection>
      <CatalogSection id="social-provider-button" title="One provider's button">
        <Stack gap={GAP.CONTROL}>
          <SocialSignInChoices
            providers={[SOCIAL_PROVIDER.GITHUB]}
            pending={undefined}
            onPress={() => undefined}
          />
        </Stack>
      </CatalogSection>
    </>
  );
}

export const SOCIAL_SIGN_IN_EXAMPLE: Example = {
  id: "social-sign-in",
  title: "Social sign-in",
  Render: SocialSignIn,
};
