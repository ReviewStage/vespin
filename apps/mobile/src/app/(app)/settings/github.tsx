import { INTEGRATION_STATUS_WORDS } from "@repo/features/integration-status-words";
import { INTEGRATION_STATUS } from "@repo/features/integration-wire";
import { noneYetWords, TERM } from "@repo/features/words";
import { selectWorkspaces } from "@repo/host/app-state-reads";
import {
  type ConnectionLine,
  ConnectionRow,
  EmptyState,
  GLYPH,
  ListSection,
  LoadingRow,
  MenuRow,
  PUSH_ROW_GOES,
  PushRow,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useChosenWorkspace } from "../../../chosen-workspace.js";
import {
  GITHUB_MARK,
  GITHUB_WORDS,
  githubLines,
  useGitHubConnection,
} from "../../../github/github-connection.js";
import { appStateQuery } from "../../../host/app-state-query.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const REPOSITORIES = {
  TITLE: "Repositories",
  NONE: noneYetWords(TERM.REPOSITORY),
} as const;

const NO_ACTS = [] as const;

function connectedLines(refusal: string | undefined): readonly ConnectionLine[] {
  return [
    { text: INTEGRATION_STATUS_WORDS[INTEGRATION_STATUS.CONNECTED] },
    ...(refusal === undefined ? [] : [{ text: refusal, problem: true }]),
  ];
}

export default function GitHubScreen() {
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const { chosen } = useChosenWorkspace(workspaces);

  if (chosen === undefined) return null;

  return <GitHubPage key={chosen.id} workspaceId={chosen.id} />;
}

function GitHubPage({ workspaceId }: { readonly workspaceId: string }) {
  const { repositories, install, opening, refusal } = useGitHubConnection(workspaceId);
  const { listed, read, failed, retry } = repositories;

  if (!read) {
    return (
      <Screen ground={SCREEN_GROUND.GROUPED}>
        <SettingsForm>
          <ListSection>
            {failed ? (
              <EmptyState
                title={GITHUB_WORDS.READ_FAILED}
                symbol={GLYPH.FAILED}
                readFailed
                retry={retry}
              />
            ) : (
              <LoadingRow words={GITHUB_WORDS.READING} />
            )}
          </ListSection>
        </SettingsForm>
      </Screen>
    );
  }

  const reached = listed.length > 0;

  return (
    <Screen ground={SCREEN_GROUND.GROUPED}>
      <SettingsForm>
        <ListSection>
          <ConnectionRow
            name={GITHUB_WORDS.NAME}
            mark={GITHUB_MARK}
            lines={reached ? connectedLines(refusal) : githubLines(listed, refusal)}
          />
        </ListSection>
        <ListSection
          title={REPOSITORIES.TITLE}
          count={listed.length}
          footer={reached ? undefined : REPOSITORIES.NONE}
        >
          {listed.map((repository) => (
            <MenuRow key={repository} label={repository} symbol={GLYPH.REPOSITORY} acts={NO_ACTS} />
          ))}
          <PushRow
            label={reached ? GITHUB_WORDS.ADD_OUT : GITHUB_WORDS.INSTALL}
            detail={opening ? GITHUB_WORDS.OPENING : undefined}
            goes={PUSH_ROW_GOES.OUT}
            onPress={install}
          />
        </ListSection>
      </SettingsForm>
    </Screen>
  );
}
