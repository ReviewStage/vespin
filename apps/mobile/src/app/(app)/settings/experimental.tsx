// experimental.tsx -- Settings' Experimental page, the desktop's drawn natively: the experiments the workspace the app works in turns on for everyone in it, which only its admins switch, each flip asked first, then the account's own, each switch written at once, under any whose feature the phone lacks, that it does, and under each, Send feedback about it.

import { readingWords } from "@repo/features/words";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import {
  selectAppSettingsView,
  selectExperiment,
  selectWorkspaces,
} from "@repo/host/app-state-reads";
import { CLIENT_GAP, type ClientGap, iosExperimentGap } from "@repo/host/contract";
import { type ExperimentEntry, LISTED_EXPERIMENTS } from "@repo/settings";
import {
  type AccountExperimentEntry,
  EXPERIMENTAL_WORDS,
  experimentChangedLine,
  experimentFlipAsk,
  experimentGroups,
  type WorkspaceExperimentEntry,
} from "@repo/settings/experimental-page";
import {
  ConfirmAsk,
  EmptyState,
  GLYPH,
  ListSection,
  LoadingRow,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
  ToggleRow,
  useMinute,
} from "@repo/ui-native";
import { actionRefused } from "@repo/wire";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { useChosenWorkspace } from "../../../chosen-workspace.js";
import { appStateQuery } from "../../../host/app-state-query.js";
import { useHostActs } from "../../../host/host-provider.js";
import { SETTINGS_ROUTE } from "../../../settings-button.js";
import { useWrite } from "../../../use-write.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

/** The page's two groups, each alphabetical by name, as the desktop's page lists them. */
const GROUPS = experimentGroups(LISTED_EXPERIMENTS);

/** What a row says under what it brings where the phone does not offer its feature once it is on (`iosExperimentGap`). */
const GAP_WORDS = {
  [CLIENT_GAP.BY_DESIGN]: "Only on the desktop and the web.",
  [CLIENT_GAP.NOT_YET]: "Not on iPhone and iPad yet.",
} as const satisfies Record<ClientGap, string>;

/** A workspace experiment's flip the reader asked for, in the workspace it was asked in, which its question names until it is answered or let go. */
interface AskedFlip {
  readonly entry: WorkspaceExperimentEntry;
  readonly on: boolean;
  readonly workspace: Workspace;
}

/** A row's lines under its name: what it brings, who last changed it where that is known, and where the phone lacks its feature. */
function detailOf(entry: ExperimentEntry, changed: string | undefined): string {
  const gap = iosExperimentGap(entry.key);

  return [entry.detail, changed, gap === undefined ? undefined : GAP_WORDS[gap]]
    .filter((line) => line !== undefined)
    .join("\n");
}

/** An experiment row's Send feedback, opening Send feedback about that experiment, as the panel's row opens its dialog about it. */
function useFeedbackLink(entry: ExperimentEntry) {
  const router = useRouter();

  return {
    label: EXPERIMENTAL_WORDS.SEND_FEEDBACK,
    onPress: () =>
      router.push({ pathname: SETTINGS_ROUTE.FEEDBACK, params: { experiment: entry.key } }),
  };
}

/** One workspace experiment's switch, dimmed for a member who is no owner or admin; a flip asks first, through the page's one question. */
function WorkspaceExperimentRow({
  entry,
  workspace,
  round,
  onAsk,
}: {
  readonly entry: WorkspaceExperimentEntry;
  readonly workspace: Workspace;
  /** How many questions the page has let go, by which the switch is drawn afresh, since the system's switch keeps a turn its question then let go. */
  readonly round: number;
  readonly onAsk: (asked: AskedFlip) => void;
}) {
  const now = useMinute();
  const link = useFeedbackLink(entry);
  const choice = workspace.experiments?.find((each) => each.experiment === entry.key);

  return (
    <ToggleRow
      key={round}
      label={entry.name}
      detail={detailOf(
        entry,
        choice === undefined ? undefined : experimentChangedLine(choice, now),
      )}
      on={choice?.on === true}
      disabled={workspace.role === WORKSPACE_ROLE.MEMBER}
      onChange={(on) => onAsk({ entry, on, workspace })}
      link={link}
    />
  );
}

/**
 * One of the account's own experiments: its switch, written at once. Note
 * that a refusal is said in the failure notice and puts the switch back, since
 * the system's switch keeps the turn a person made.
 */
function AccountExperimentRow({ entry }: { readonly entry: AccountExperimentEntry }) {
  const acts = useHostActs();
  const write = useWrite();
  const on = useQuery({ ...appStateQuery, select: selectExperiment(entry.key) }).data === true;
  const [round, setRound] = useState(0);
  const link = useFeedbackLink(entry);

  const turn = (next: boolean) =>
    void write(() => acts[ACT_KIND.EXPERIMENT_SET]({ experiment: entry.key, on: next }), {
      refused: actionRefused,
    }).then((went) => {
      if (!went) setRound((last) => last + 1);
    });

  return (
    <ToggleRow
      key={round}
      label={entry.name}
      detail={detailOf(entry, undefined)}
      on={on}
      onChange={turn}
      link={link}
    />
  );
}

/**
 * The page: the workspace's group, headed by its name, with why only admins
 * may switch it under it, then the account's own, a spinner in its place
 * while the account's settings are read; the empty state while no
 * experiment stands. A workspace flip asks first, saying what changes for
 * everyone in the workspace and that nothing is deleted, as the desktop's
 * dialog asks, and its choice stands once the workspace's row carries it.
 */
export default function ExperimentalScreen() {
  const acts = useHostActs();
  const write = useWrite();
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const { chosen } = useChosenWorkspace(workspaces);
  const { data: settings } = useQuery({ ...appStateQuery, select: selectAppSettingsView });
  const [asked, setAsked] = useState<AskedFlip | undefined>(undefined);
  const [round, setRound] = useState(0);

  // Note that a question whose workspace stopped being shown is let go, so coming back to that workspace never raises it again.
  const chosenId = chosen?.id;
  useEffect(() => {
    setAsked((held) => (held === undefined || held.workspace.id === chosenId ? held : undefined));
  }, [chosenId]);

  if (GROUPS.workspace.length === 0 && GROUPS.account.length === 0) {
    return (
      <Screen ground={SCREEN_GROUND.GROUPED}>
        <EmptyState title={EXPERIMENTAL_WORDS.NO_EXPERIMENTS} symbol={GLYPH.EXPERIMENTAL} />
      </Screen>
    );
  }

  // Note that a question stands only while its workspace is still the one shown, so a flip asked in one never lands in another the page fell back to.
  const asking = asked !== undefined && asked.workspace.id === chosen?.id ? asked : undefined;

  const question =
    asking === undefined ? undefined : experimentFlipAsk(asking.entry, asking.on, asking.workspace);

  const flip = (flipped: AskedFlip) =>
    void write(
      () =>
        acts[ACT_KIND.WORKSPACE_EXPERIMENT_SET]({
          workspaceId: flipped.workspace.id,
          experiment: flipped.entry.key,
          on: flipped.on,
        }),
      { retry: true },
    );

  return (
    <>
      <Screen ground={SCREEN_GROUND.GROUPED}>
        <SettingsForm>
          {chosen === undefined || GROUPS.workspace.length === 0 ? null : (
            <ListSection
              title={`${EXPERIMENTAL_WORDS.WORKSPACE_TITLE}${chosen.name}`}
              footer={EXPERIMENTAL_WORDS.WORKSPACE_CAPTION}
            >
              {GROUPS.workspace.map((entry) => (
                <WorkspaceExperimentRow
                  key={entry.key}
                  entry={entry}
                  workspace={chosen}
                  round={round}
                  onAsk={setAsked}
                />
              ))}
            </ListSection>
          )}
          {GROUPS.account.length === 0 ? null : (
            <ListSection title={EXPERIMENTAL_WORDS.ACCOUNT_TITLE}>
              {settings === undefined ? (
                <LoadingRow words={readingWords("your settings")} />
              ) : (
                GROUPS.account.map((entry) => (
                  <AccountExperimentRow key={entry.key} entry={entry} />
                ))
              )}
            </ListSection>
          )}
        </SettingsForm>
      </Screen>
      <ConfirmAsk
        title={question?.title}
        message={question?.body}
        act={question?.verb ?? ""}
        presented={question !== undefined}
        onDismiss={() => {
          setAsked(undefined);
          setRound((last) => last + 1);
        }}
        onAct={() => {
          if (asking === undefined) return;
          const flipped = asking;
          setAsked(undefined);
          flip(flipped);
        }}
      />
    </>
  );
}
