import {
  CLOUD_ENVIRONMENT_HEAD,
  CLOUD_SCRIPT_WORDS,
  scriptLastRunWords,
} from "@repo/features/cloud-environment-words";
import { agoText } from "@repo/features/time-format";
import { loadingWords } from "@repo/features/words";
import { COLORED_CODE_MAX_CHARS } from "@repo/host/acts";
import { selectWorkspaces } from "@repo/host/app-state-reads";
import {
  CODE_LANGUAGE,
  EmptyState,
  GLYPH,
  ListSection,
  SCREEN_GROUND,
  Screen,
  ScriptRow,
  SettingsForm,
  useMinute,
} from "@repo/ui-native";
import { sameRepository } from "@repo/wire";
import { useQuery } from "@tanstack/react-query";
import { Stack, useLocalSearchParams } from "expo-router";
import { useChosenWorkspace } from "../../../chosen-workspace.js";
import { appStateQuery } from "../../../host/app-state-query.js";
import { useSandboxSetup } from "../../../sandbox-setup.js";
import { useBackWhenGone } from "../../../workspace-people.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

export default function ScriptScreen() {
  const { repository } = useLocalSearchParams<{ repository?: string }>();
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const { chosen } = useChosenWorkspace(workspaces);

  return (
    <>
      <Stack.Screen options={{ title: repository ?? CLOUD_ENVIRONMENT_HEAD.INSTALL }} />
      {chosen === undefined ? null : (
        <ScriptPage key={chosen.id} workspaceId={chosen.id} repository={repository} />
      )}
    </>
  );
}

function ScriptPage({
  workspaceId,
  repository,
}: {
  readonly workspaceId: string;
  readonly repository: string | undefined;
}) {
  const now = useMinute();
  const { data: setup, failed, retry } = useSandboxSetup(workspaceId);

  const saved =
    repository === undefined
      ? setup?.install
      : setup?.setups.find((each) => sameRepository(each.repository, repository));

  useBackWhenGone(setup !== undefined && saved == null);

  const run = saved?.lastRun;

  return (
    <Screen ground={SCREEN_GROUND.GROUPED}>
      {saved != null ? (
        <SettingsForm privateContent>
          <ListSection
            title={repository === undefined ? undefined : CLOUD_ENVIRONMENT_HEAD.REPOSITORY_SETUP}
            footer={
              run === undefined
                ? undefined
                : scriptLastRunWords(run, saved.updatedAt, agoText(run.ranAt, now))
            }
          >
            <ScriptRow
              script={saved.script}
              language={
                saved.script.length <= COLORED_CODE_MAX_CHARS ? CODE_LANGUAGE.BASH : undefined
              }
            />
          </ListSection>
        </SettingsForm>
      ) : failed ? (
        <EmptyState
          title={CLOUD_SCRIPT_WORDS.READ_FAILED}
          symbol={GLYPH.FAILED}
          readFailed
          retry={retry}
        />
      ) : setup === undefined ? (
        <EmptyState title={loadingWords("the script")} symbol={GLYPH.ENVIRONMENT} loading />
      ) : null}
    </Screen>
  );
}
