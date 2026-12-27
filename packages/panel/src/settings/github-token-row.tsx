import { GITHUB_TOKEN_WORDS } from "@repo/features/github-token-words";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { FAILURE_CONDITION, FAILURE_SURFACE } from "@repo/features/shown-failure";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { SETTINGS_SEARCH_ROW, searchAnchorProps } from "@repo/settings/settings-anchors";
import {
  BUTTON_VARIANT,
  Button,
  ErrorState,
  OneLine,
  PROVIDER_MARK_SIZE,
  ProviderMark,
  SETTINGS_ROW_LEAD,
  wholeWordsHint,
} from "@repo/ui";
import { useState } from "react";
import { failureShown } from "../failure-report.js";
import { githubTokenQuery, useLiveRead } from "../live-reads.js";
import { GitHubTokenDialog, TokenFacts, useGitHubTokenDisconnect } from "./github-dialog.js";
import { MenuRow } from "./menu-row.js";

function AddToken(): React.JSX.Element {
  const [adding, setAdding] = useState(false);

  return (
    <>
      <Button variant={BUTTON_VARIANT.OUTLINE} onClick={() => setAdding(true)}>
        {GITHUB_TOKEN_WORDS.ADD}
      </Button>
      <GitHubTokenDialog open={adding} onClose={() => setAdding(false)} />
    </>
  );
}

export function GitHubTokenRow({
  accountId,
}: {
  accountId: string | undefined;
}): React.JSX.Element {
  const { held, retry } = useLiveRead(githubTokenQuery(accountId));
  const token = heldValue(held)?.token;
  const disconnect = useGitHubTokenDisconnect();

  return (
    <div {...searchAnchorProps(SETTINGS_SEARCH_ROW.GITHUB_ACCESS)}>
      <MenuRow
        thing={GITHUB_TOKEN_WORDS.LABEL}
        actions={token ? [disconnect.act] : []}
        row={{
          lead: SETTINGS_ROW_LEAD.FACE,
          leading: (
            <ProviderMark provider={INTEGRATION_PROVIDER.GITHUB} size={PROVIDER_MARK_SIZE.ROW} />
          ),
          label: (
            <OneLine hint={wholeWordsHint(GITHUB_TOKEN_WORDS.LABEL)}>
              {GITHUB_TOKEN_WORDS.LABEL}
            </OneLine>
          ),
          description: token ? <TokenFacts token={token} /> : undefined,
          control: token === null ? <AddToken /> : undefined,
          below:
            held.standing === HELD_STANDING.NEVER_FAILED ? (
              <ErrorState
                failure={failureShown({
                  surface: FAILURE_SURFACE.ACCOUNT_TOKEN_READ,
                  cause: held.cause ?? FAILURE_CONDITION.UNREAD,
                })}
                onRetry={retry}
              >
                {GITHUB_TOKEN_WORDS.READ_FAILED}
              </ErrorState>
            ) : undefined,
        }}
      />
      {token ? disconnect.question : null}
    </div>
  );
}
