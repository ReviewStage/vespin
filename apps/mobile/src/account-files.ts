import { signedInAccountId } from "@repo/credentials/snapshot";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { useQuery } from "@tanstack/react-query";
import { File, Paths } from "expo-file-system";
import { useEffect } from "react";
import { appStateQuery } from "./host/app-state-query.js";
import { forgetPictureFiles } from "./picture-files.js";
import { forgetServiceFiles } from "./service-file.js";

const ACCOUNT_MARK = "kept-files-account";

function selectAccountId(state: AppStateSnapshot): string | undefined {
  return signedInAccountId(state.account);
}

function keptAccount(mark: File): string | undefined {
  return mark.exists ? mark.textSync() : undefined;
}

export function useAccountFiles(): void {
  const accountId = useQuery({ ...appStateQuery, select: selectAccountId }).data;

  useEffect(() => {
    if (accountId === undefined) return;
    const mark = new File(Paths.cache, ACCOUNT_MARK);

    if (keptAccount(mark) === accountId) return;

    try {
      forgetServiceFiles();
    } catch (cause: unknown) {
      console.error("The kept files were not let go.", cause);
    }

    forgetPictureFiles()
      .catch((cause: unknown) => console.error("The kept pictures were not let go.", cause))
      .finally(() => mark.write(accountId));
  }, [accountId]);
}
