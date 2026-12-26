import { TRY_AGAIN_LABEL, TRYING_AGAIN_LABEL } from "@repo/features/agent-end-line";
import {
  BANNER_GLYPH,
  BUTTON_VARIANT,
  Button,
  NoticeCard,
  Snippet,
  SnippetAddon,
  SnippetCopyButton,
  SnippetInput,
  SnippetText,
  STATUS_TONE,
  TEXT_ELEMENT,
  TEXT_FONT,
  TEXT_VARIANT,
  Text,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { rejectionWords, useAsyncAction } from "@repo/ui/use-async-action";
import { useRef, useState } from "react";
import { OnMachine } from "./on-machine.js";

const GITHUB_SIGN_IN_WORDS = {
  UNNAMED_MAC: "This Mac",
  UNNAMED_REPOSITORY: "the repository",
  HOW: "Sign in on that Mac, then try again:",
  COMMAND: "gh auth login",
  COMMAND_LABEL: "Sign-in command",
  COMMAND_WHAT: "command",
} as const;

export interface GitHubSignInDoors {
  readonly host: { readonly name: string; readonly deviceId?: string | undefined } | undefined;
  readonly repository: string | undefined;
  readonly onRetry: () => Promise<boolean>;
  readonly copy: (text: string) => Promise<void>;
}

export function GitHubSignInCard({
  host,
  repository,
  onRetry,
  copy,
}: GitHubSignInDoors): React.JSX.Element {
  const taken = useRef(false);
  const [retried, setRetried] = useState(false);
  const retry = useAsyncAction(rejectionWords);

  const pressRetry = () => {
    if (taken.current) return;
    void retry.run(() =>
      onRetry().then((took) => {
        taken.current = took;
        setRetried(took);
      }),
    );
  };

  return (
    <NoticeCard
      tone={STATUS_TONE.DANGER}
      glyph={<GLYPH.FAILED />}
      glyphLook={BANNER_GLYPH.MARK}
      actions={
        <Button
          variant={BUTTON_VARIANT.PRIMARY}
          busy={retry.running}
          busyLabel={TRYING_AGAIN_LABEL}
          disabled={retried}
          onClick={pressRetry}
        >
          {TRY_AGAIN_LABEL}
        </Button>
      }
      title={
        <>
          {host === undefined ? (
            GITHUB_SIGN_IN_WORDS.UNNAMED_MAC
          ) : host.deviceId === undefined ? (
            host.name
          ) : (
            <OnMachine machine={{ id: host.deviceId, name: host.name }} />
          )}{" "}
          can't reach{" "}
          {repository === undefined ? (
            GITHUB_SIGN_IN_WORDS.UNNAMED_REPOSITORY
          ) : (
            <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.INHERIT} font={TEXT_FONT.MONO}>
              {repository}
            </Text>
          )}{" "}
          on GitHub.
        </>
      }
      line={GITHUB_SIGN_IN_WORDS.HOW}
    >
      <Snippet code={GITHUB_SIGN_IN_WORDS.COMMAND}>
        <SnippetAddon>
          <SnippetText>$</SnippetText>
        </SnippetAddon>
        <SnippetInput label={GITHUB_SIGN_IN_WORDS.COMMAND_LABEL} />
        <SnippetAddon>
          <SnippetCopyButton what={GITHUB_SIGN_IN_WORDS.COMMAND_WHAT} copy={copy} />
        </SnippetAddon>
      </Snippet>
    </NoticeCard>
  );
}
