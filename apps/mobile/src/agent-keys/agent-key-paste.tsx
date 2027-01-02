import {
  CREDENTIAL_WORDS,
  type CredentialProvider,
  HARNESS_INFO,
  type HarnessInfo,
  iosKeyRejectionWords,
  keysOf,
  pastedKeyRejectionWords,
  planPlacement,
  tokenRejectionWords,
} from "@repo/features/agent-credentials-model";
import { PRODUCT_SURFACE_EVENT } from "@repo/features/analytics";
import {
  GATEWAY_BASE_URL_STATE,
  gatewayBaseUrlWritten,
  sentBaseUrl,
} from "@repo/features/gateway-base-url";
import {
  CREDENTIAL_SAVE_KIND,
  KEY_REJECTION_STAGE,
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_SCOPE,
  takesGatewayBaseUrl,
  validatePastedKey,
} from "@repo/features/provider-key-wire";
import { ACT_KIND } from "@repo/host/acts";
import {
  CodeRow,
  footerToneOf,
  ListSection,
  PUSH_ROW_GOES,
  PushRow,
  Screen,
  SettingsForm,
  useAsyncAction,
  useColors,
  WORDS_LOOK,
  WordsField,
} from "@repo/ui-native";
import { openBrowserAsync } from "expo-web-browser";
import { useRef, useState } from "react";
import { useCloseSheet } from "../close-sheet.js";
import { useHostActs, useHostCount } from "../host/host-provider.js";
import { SheetBar } from "../sheet-bar.js";
import { useTasksWorkspace } from "../tasks/tasks-workspace.js";
import { useWrite } from "../use-write.js";
import { PASTE_KIND, type PasteKind, useAgentKeys } from "./agent-keys.js";

const WORDS = {
  TOKEN_TITLE: "Claude plan",
  KEY_TITLE: (provider: CredentialProvider) => `${HARNESS_INFO[provider].keyName} API key`,
  TOKEN_FOOTER:
    "Run it on any computer with Claude Code installed. It signs in with your Claude plan and prints a token.",
  KEY_FOOTER: (provider: CredentialProvider) => {
    const { keySite, keyRule }: HarnessInfo = HARNESS_INFO[provider];
    const made = `Make one on ${keySite}, then copy it.`;

    return keyRule === undefined ? made : `${made} ${keyRule}`;
  },
  REQUIRED: "Required",
  SAVE: "Save",
} as const;

const SECRET_FIELD_ID = "agent-key-field";
const BASE_URL_FIELD_ID = "agent-key-base-url";

export function AgentKeyPaste({
  provider,
  kind,
  replacing,
  shared,
}: {
  readonly provider: CredentialProvider;
  readonly kind: PasteKind;
  readonly replacing: string | undefined;
  readonly shared: boolean;
}) {
  const colors = useColors();
  const acts = useHostActs();
  const count = useHostCount();
  const write = useWrite();
  const close = useCloseSheet();
  const [pasted, setPasted] = useState("");
  const token = kind === PASTE_KIND.TOKEN && provider === PROVIDER_KEY_PROVIDER.ANTHROPIC;
  const failedWords = token ? CREDENTIAL_WORDS.SAVE_TOKEN_FAILED : CREDENTIAL_WORDS.SAVE_KEY_FAILED;
  const save = useAsyncAction<string>(() => failedWords);
  const { answer: held } = useAgentKeys();

  const [keyWhenOpened] = useState(() =>
    token || replacing === undefined || held === undefined
      ? undefined
      : (shared ? (held.workspaceKeys ?? []) : keysOf(held, provider)).find(
          (key) => key.id === replacing,
        ),
  );

  const takesEndpoint = !token && takesGatewayBaseUrl(provider, PROVIDER_KEY_KIND.API_KEY);
  const addsEndpoint = takesEndpoint && kind === PASTE_KIND.ENDPOINT;
  const showsBaseUrl = addsEndpoint || (takesEndpoint && (shared || keyWhenOpened !== undefined));
  const [baseUrl, setBaseUrl] = useState(keyWhenOpened?.baseUrl ?? "");
  const baseUrlCheck = useAsyncAction<string>(() => CREDENTIAL_WORDS.BASE_URL_INVALID);
  const throughGateway = addsEndpoint || baseUrl.trim() !== "";

  const sentAtOnce = useRef(false);
  const workspaceId = useTasksWorkspace()?.id;

  const note =
    !token && !throughGateway && provider === PROVIDER_KEY_PROVIDER.ANTHROPIC
      ? CREDENTIAL_WORDS.ANTHROPIC_KEY_CHECK
      : undefined;

  const refused = token
    ? tokenRejectionWords
    : (rejection: Parameters<typeof tokenRejectionWords>[0]) =>
        iosKeyRejectionWords(provider, rejection);

  const send = () => {
    const trimmed = pasted.trim();

    if (trimmed === "" || workspaceId === undefined) return;

    const written = gatewayBaseUrlWritten(
      baseUrl,
      throughGateway || (showsBaseUrl && keyWhenOpened !== undefined),
    );

    if (
      written.state === GATEWAY_BASE_URL_STATE.INVALID ||
      (addsEndpoint && written.state !== GATEWAY_BASE_URL_STATE.SET)
    ) {
      baseUrlCheck.refuse(CREDENTIAL_WORDS.BASE_URL_INVALID);

      return;
    }

    const endpoint = sentBaseUrl(written);

    const keyKind = token ? PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN : PROVIDER_KEY_KIND.API_KEY;
    const checked = validatePastedKey(trimmed, { provider, kind: keyKind, throughGateway });

    if (!checked.ok) {
      count(PRODUCT_SURFACE_EVENT.PROVIDER_KEY_CLIENT_REJECT, {
        provider,
        credential_kind: token ? CREDENTIAL_SAVE_KIND.SETUP_TOKEN : CREDENTIAL_SAVE_KIND.API_KEY,
        rejection_stage: KEY_REJECTION_STAGE.CLIENT_FORMAT_CHECK,
        rejection_reason: checked.reason,
      });
      save.refuse(pastedKeyRejectionWords({ provider, kind: keyKind }, checked));

      return;
    }

    const sent = () =>
      acts[ACT_KIND.PROVIDER_KEYS_SAVE](
        token
          ? {
              provider,
              kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
              key: checked.key,
              ...planPlacement(replacing),
              workspaceId,
            }
          : {
              provider,
              key: checked.key,
              ...(replacing === undefined ? undefined : { subscriptionId: replacing }),
              ...(endpoint === undefined ? undefined : { baseUrl: endpoint }),
              ...(shared ? { scope: PROVIDER_KEY_SCOPE.WORKSPACE } : undefined),
              workspaceId,
            },
      );

    const refusedIn = (answer: Awaited<ReturnType<typeof sent>>) =>
      "failure" in answer
        ? failedWords
        : answer.rejected === undefined
          ? undefined
          : refused(answer.rejected);

    if (sentAtOnce.current) return;
    sentAtOnce.current = true;
    close();
    void write(sent, { refused: refusedIn, unanswered: failedWords });
  };

  const baseUrlSection = (
    <ListSection
      title={addsEndpoint ? CREDENTIAL_WORDS.ENDPOINT_BASE_URL : CREDENTIAL_WORDS.BASE_URL_OPTIONAL}
      footer={baseUrlCheck.refusal}
      footerTone={footerToneOf(baseUrlCheck.refusal)}
      footerComesAndGoes
    >
      <WordsField
        look={WORDS_LOOK.LINE}
        label={addsEndpoint ? CREDENTIAL_WORDS.ENDPOINT_BASE_URL : CREDENTIAL_WORDS.BASE_URL}
        placeholder={CREDENTIAL_WORDS.BASE_URL_EXAMPLE}
        initialWords={baseUrl}
        onWords={(words) => {
          setBaseUrl(words);
          baseUrlCheck.clear();
          save.clear();
        }}
        url
        verbatim
        autoFocus={addsEndpoint}
        testId={BASE_URL_FIELD_ID}
      />
    </ListSection>
  );

  return (
    <>
      <SheetBar
        title={
          token
            ? WORDS.TOKEN_TITLE
            : addsEndpoint
              ? CREDENTIAL_WORDS.CUSTOM_ENDPOINT
              : WORDS.KEY_TITLE(provider)
        }
        act={{ words: WORDS.SAVE, disabled: pasted.trim() === "", onPress: send }}
        onCancel={close}
      />
      <Screen>
        <SettingsForm>
          {token ? (
            <ListSection title={CREDENTIAL_WORDS.RUN_SETUP_TOKEN} footer={WORDS.TOKEN_FOOTER}>
              <CodeRow code={CREDENTIAL_WORDS.SETUP_TOKEN_COMMAND} spelled={false} />
            </ListSection>
          ) : addsEndpoint ? (
            baseUrlSection
          ) : (
            <ListSection footer={WORDS.KEY_FOOTER(provider)}>
              <PushRow
                label={CREDENTIAL_WORDS.CREATE_KEY}
                goes={PUSH_ROW_GOES.OUT}
                onPress={() =>
                  void openBrowserAsync(HARNESS_INFO[provider].keyUrl, {
                    controlsColor: colors.ACCENT,
                  }).catch((cause: unknown) =>
                    console.error("The provider's key page did not open.", cause),
                  )
                }
              />
            </ListSection>
          )}
          <ListSection
            title={
              token
                ? CREDENTIAL_WORDS.PASTE_TOKEN
                : throughGateway
                  ? CREDENTIAL_WORDS.AUTH_TOKEN
                  : CREDENTIAL_WORDS.PASTE_KEY
            }
            footer={save.refusal ?? note}
            footerTone={footerToneOf(save.refusal)}
            footerComesAndGoes
          >
            <WordsField
              look={WORDS_LOOK.SECRET}
              placeholder={
                token
                  ? CREDENTIAL_WORDS.TOKEN_EXAMPLE
                  : throughGateway
                    ? WORDS.REQUIRED
                    : HARNESS_INFO[provider].keyExample
              }
              onWords={(words) => {
                setPasted(words);
                save.clear();
              }}
              autoFocus={!addsEndpoint}
              testId={SECRET_FIELD_ID}
            />
          </ListSection>
          {showsBaseUrl && !addsEndpoint ? baseUrlSection : null}
        </SettingsForm>
      </Screen>
    </>
  );
}
