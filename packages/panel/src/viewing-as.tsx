import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { ViewingAsBanner } from "@repo/ui";
import { useMutation } from "@tanstack/react-query";
import { appPlatform } from "./app-platform.js";
import { TopStrip } from "./top-strip.js";
import { selectAccount, useAppStateSlice } from "./use-app-state.js";

export function ViewingAs(): React.JSX.Element | null {
  const account = useAppStateSlice(selectAccount);
  const stop = appPlatform().stopImpersonating;

  if (account?.status !== ACCOUNT_STATUS.SIGNED_IN || account.impersonated !== true) return null;
  const memberId = account.id;

  if (stop === undefined || memberId === undefined) return null;

  return (
    <ViewingAsStrip
      member={{ name: account.name, email: account.email }}
      onStop={() => stop(memberId)}
    />
  );
}

function ViewingAsStrip({
  member,
  onStop,
}: {
  member: { name?: string | undefined; email: string };
  onStop: () => Promise<string | undefined>;
}): React.JSX.Element {
  const stopping = useMutation({ mutationFn: onStop });

  return (
    <TopStrip>
      <ViewingAsBanner
        member={member}
        stop={{
          run: () => stopping.mutate(),
          busy: stopping.isPending,
          refusal: stopping.data,
          failed: stopping.isError,
        }}
      />
    </TopStrip>
  );
}
