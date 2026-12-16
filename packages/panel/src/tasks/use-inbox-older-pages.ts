import { inboxOlderPageAsk } from "@repo/features/inbox-older-pages";
import { settledPaging } from "@repo/features/settled-paging";
import { ACT_KIND } from "@repo/host/acts";
import { useEffect, useState } from "react";
import { askAct } from "../act.js";

export interface InboxOlderPages {
  readonly onAtEnd: (atEnd: boolean) => void;
  readonly onRetry: (() => void) | undefined;
  readonly landed: number;
}

export function useInboxOlderPages(
  readerId: string | undefined,
  workspaceId: string | undefined,
  shown: boolean,
): InboxOlderPages {
  const [failed, setFailed] = useState(false);
  const [landed, setLanded] = useState(0);

  const [{ paging, onAtEnd, workspaces }] = useState(() => {
    const workspaceScopes = new Set<string>();

    const ask = inboxOlderPageAsk(
      (page) => askAct(ACT_KIND.AGENTS_INBOX_OLDER_PAGE, page),
      (scope) => (workspaceScopes.has(scope) ? scope : undefined),
    );

    let refused = false;

    const paged = settledPaging<string>(
      (scope, before) =>
        ask(scope, before).then((answer) => {
          if (!("failure" in answer)) setLanded((count) => count + 1);

          return answer;
        }),
      (failure) => {
        refused = failure;
        setFailed(failure);
      },
    );

    const atEnd = (reached: boolean) => {
      if (reached && refused) return;
      paged.onRunEnd(reached);
    };

    return { paging: paged, onAtEnd: atEnd, workspaces: workspaceScopes };
  });

  useEffect(() => {
    if (workspaceId !== undefined) workspaces.add(workspaceId);
    paging.show(shown ? (workspaceId ?? readerId) : undefined);
  });

  useEffect(() => () => paging.show(undefined), [paging]);

  return { onAtEnd, onRetry: failed ? paging.retry : undefined, landed };
}
