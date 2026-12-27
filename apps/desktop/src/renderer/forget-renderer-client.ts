import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { appStateIn } from "@repo/panel/use-app-state";
import type { QueryClient } from "@tanstack/react-query";

async function forget(): Promise<void> {
  const { forgetWebStores, tabStorage } = await import("@repo/host/web-store");
  await forgetWebStores(tabStorage());
}

export function forgetRendererClientSignedOut(client: QueryClient, forgets = forget): void {
  let signedOut = false;

  const look = () => {
    const was = signedOut;
    signedOut = appStateIn(client)?.account.status === ACCOUNT_STATUS.SIGNED_OUT;

    if (signedOut && !was) {
      forgets().catch((error) =>
        console.warn("The window's signed-out stores were not cleared", error),
      );
    }
  };

  look();
  client.getQueryCache().subscribe(look);
}
