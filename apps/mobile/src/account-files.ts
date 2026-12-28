import { selectAccountId } from "@repo/host/app-state-reads";

import { File, Paths } from "expo-file-system";
import { useEffect } from "react";
import { useAppState } from "./host/use-app-state.js";
import { forgetPictureFiles } from "./picture-files.js";
import { forgetServiceFiles } from "./service-file.js";

const ACCOUNT_MARK = "kept-files-account";

function keptAccount(mark: File): string | undefined {
  return mark.exists ? mark.textSync() : undefined;
}

export function useAccountFiles(): void {
  const accountId = useAppState(selectAccountId);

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
