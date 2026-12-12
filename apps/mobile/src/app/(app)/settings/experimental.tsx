import { loadingWords } from "@repo/features/words";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import {
  selectAppSettingsView,
  selectExperimentSwitch,
  selectInboxView,
  selectStoredExperimentChoices,
  selectWorkspaces,
} from "@repo/host/app-state-reads";
import { CLIENT_GAP, type ClientGap, iosExperimentGap } from "@repo/host/contract";
import { EXPERIMENT, type ExperimentEntry, LISTED_EXPERIMENTS } from "@repo/settings";
import {
  type AccountExperimentEntry,
  EXPERIMENTAL_WORDS,
  experimentChangedLine,
  experimentFlipAsk,
  experimentGroups,
  type WorkspaceExperimentEntry,
} from "@repo/settings/experimental-page";
import { INBOX_VIEW_LABEL, inboxViewWrites, isInboxView } from "@repo/settings/inbox-view";
import {
  ConfirmAsk,
  EmptyState,
  GLYPH,
  ListSection,
  LoadingRow,
  PickRows,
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
import { IOS_INBOX_VIEWS } from "../../../inbox/inbox-view-menu.js";
import { SETTINGS_ROUTE } from "../../../settings-button.js";
import { useWrite } from "../../../use-write.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const GROUPS = experimentGroups(LISTED_EXPERIMENTS);

const SWITCHED = GROUPS.account.filter((entry) => entry.key !== EXPERIMENT.INBOX_VIEWS);

const INBOX_VIEW_ENTRY = GROUPS.account.find((entry) => entry.key === EXPERIMENT.INBOX_VIEWS);

const INBOX_VIEW_OPTIONS = IOS_INBOX_VIEWS.map((view) => ({
  id: view,
  label: INBOX_VIEW_LABEL[view],
}));

const GAP_WORDS = {
  [CLIENT_GAP.BY_DESIGN]: "Only on the desktop and the web.",
  [CLIENT_GAP.NOT_YET]: "Not on iPhone and iPad yet.",
} as const satisfies Record<ClientGap, string>;

interface AskedFlip {
  readonly entry: WorkspaceExperimentEntry;
  readonly on: boolean;
  readonly workspace: Workspace;
}

function detailOf(entry: ExperimentEntry, changed: string | undefined): string {
  const gap = iosExperimentGap(entry.key);

  return [entry.detail, changed, gap === undefined ? undefined : GAP_WORDS[gap]]
    .filter((line) => line !== undefined)
    .join("\n");
}

function useFeedbackLink(entry: ExperimentEntry) {
  const router = useRouter();

  return {
    label: EXPERIMENTAL_WORDS.SEND_FEEDBACK,
    onPress: () =>
      router.push({ pathname: SETTINGS_ROUTE.FEEDBACK, params: { experiment: entry.key } }),
  };
}

function WorkspaceExperimentRow({
  entry,
  workspace,
  round,
  onAsk,
}: {
  readonly entry: WorkspaceExperimentEntry;
  readonly workspace: Workspace;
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

function AccountExperimentRow({ entry }: { readonly entry: AccountExperimentEntry }) {
  const acts = useHostActs();
  const write = useWrite();
  const select = selectExperimentSwitch(entry.key);
  const on = useQuery({ ...appStateQuery, select }).data === true;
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

function InboxViewSection({ entry }: { readonly entry: AccountExperimentEntry }) {
  const acts = useHostActs();
  const write = useWrite();
  const { data: chosen } = useQuery({ ...appStateQuery, select: selectInboxView });
  const { data: choices } = useQuery({ ...appStateQuery, select: selectStoredExperimentChoices });

  const pick = async (id: string) => {
    if (!isInboxView(id) || choices === undefined) return;

    for (const each of inboxViewWrites(choices, id)) {
      const went = await write(() => acts[ACT_KIND.EXPERIMENT_SET]({ ...each }), {
        refused: actionRefused,
      });

      if (!went) return;
    }
  };

  return (
    <ListSection title={entry.name} footer={detailOf(entry, undefined)}>
      <PickRows options={INBOX_VIEW_OPTIONS} picked={chosen} onPick={(id) => void pick(id)} />
    </ListSection>
  );
}

export default function ExperimentalScreen() {
  const acts = useHostActs();
  const write = useWrite();
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const { chosen } = useChosenWorkspace(workspaces);
  const { data: settings } = useQuery({ ...appStateQuery, select: selectAppSettingsView });
  const [asked, setAsked] = useState<AskedFlip | undefined>(undefined);
  const [round, setRound] = useState(0);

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
          {SWITCHED.length === 0 ? null : (
            <ListSection title={EXPERIMENTAL_WORDS.ACCOUNT_TITLE}>
              {settings === undefined ? (
                <LoadingRow words={loadingWords("your settings")} />
              ) : (
                SWITCHED.map((entry) => <AccountExperimentRow key={entry.key} entry={entry} />)
              )}
            </ListSection>
          )}
          {INBOX_VIEW_ENTRY === undefined || settings === undefined ? null : (
            <InboxViewSection entry={INBOX_VIEW_ENTRY} />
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
