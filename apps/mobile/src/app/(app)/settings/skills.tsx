import { signedInAccountId } from "@repo/credentials/snapshot";
import type { InstalledSkillSummary } from "@repo/features/installed-skill-route-wire";
import { INSTALLED_SKILL_SCOPE } from "@repo/features/installed-skill-wire";
import { PENDING_SKILL_LINE } from "@repo/features/pending-skills-model";
import {
  failureLine,
  removeSkillQuestion,
  SKILLS_LINE,
  type SkillRow,
  skillGroups,
} from "@repo/features/skills-settings-words";
import { loadingWords } from "@repo/features/words";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { selectAccount } from "@repo/host/app-state-reads";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import {
  installedSkillsQuery,
  useRead,
  useTransportLiveRead,
  workspaceMembersQuery,
} from "@repo/host/react";
import { SETTINGS_SCOPE_HEADING } from "@repo/settings/settings-views";
import {
  ConfirmAsk,
  EmptyState,
  GLYPH,
  glyphSymbol,
  ListSection,
  NoteRow,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
  useColors,
} from "@repo/ui-native";

import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import { useChosenWorkspace } from "../../../chosen-workspace.js";
import { useHostActs } from "../../../host/host-provider.js";
import { useAppState, useWorkspaces } from "../../../host/use-app-state.js";
import { EDITABLE, SETTINGS_ROUTE } from "../../../settings-button.js";
import { useWrite } from "../../../use-write.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const SKILLS_SYMBOL = GLYPH.SKILL;

const READING = loadingWords("your skills");

export default function SkillsScreen() {
  const workspaces = useWorkspaces();
  const { chosen } = useChosenWorkspace(workspaces);

  if (chosen === undefined) return null;

  return <SkillsPage key={chosen.id} workspace={chosen} />;
}

function SkillsPage({ workspace }: { readonly workspace: Workspace }) {
  const colors = useColors();
  const acts = useHostActs();
  const write = useWrite();
  const router = useRouter();
  const workspaceId = workspace.id;
  const [asked, setAsked] = useState<InstalledSkillSummary | undefined>(undefined);
  const account = useAppState(selectAccount);
  const readerId = account === undefined ? undefined : signedInAccountId(account);
  const { held, retry } = useTransportLiveRead(installedSkillsQuery(workspaceId));
  const members = heldValue(useRead(workspaceMembersQuery(workspaceId)))?.members;
  const skills = heldValue(held);

  if (asked !== undefined && skills !== undefined && !skills.some((each) => each.id === asked.id)) {
    setAsked(undefined);
  }

  const question = removeSkillQuestion(
    asked ?? { name: "", scope: INSTALLED_SKILL_SCOPE.PERSONAL },
    workspace,
  );

  const rowOf = (row: SkillRow) =>
    row.skill.pending === true ? (
      <NoteRow
        key={row.skill.id}
        symbol={SKILLS_SYMBOL}
        words={row.skill.name}
        detail={row.skill.description}
        line={PENDING_SKILL_LINE}
      />
    ) : (
      <NoteRow
        key={row.skill.id}
        symbol={SKILLS_SYMBOL}
        words={row.skill.name}
        detail={row.skill.description}
        line={row.line}
        onPress={() =>
          router.push({
            pathname: SETTINGS_ROUTE.SKILL,
            params: {
              skill: row.skill.id,
              name: row.skill.name,
              ...(row.skill.manageable ? { editable: EDITABLE } : undefined),
            },
          })
        }
        edit={
          row.skill.manageable
            ? {
                label: SKILLS_LINE.EDIT,
                onPress: () =>
                  router.push({
                    pathname: SETTINGS_ROUTE.SKILL_EDIT,
                    params: { skill: row.skill.id },
                  }),
              }
            : undefined
        }
        remove={
          row.skill.manageable
            ? { label: SKILLS_LINE.REMOVE, onPress: () => setAsked(row.skill) }
            : undefined
        }
      />
    );

  const group = (title: string, rows: readonly SkillRow[]) => (
    <ListSection
      key={title}
      title={title}
      count={rows.length}
      footer={rows.length === 0 ? SKILLS_LINE.NONE : undefined}
    >
      {rows.map(rowOf)}
    </ListSection>
  );

  const groups = skills === undefined ? undefined : skillGroups(skills, readerId, members);

  const body =
    groups === undefined ? (
      held.standing === HELD_STANDING.NEVER_FAILED ? (
        <EmptyState
          title={SKILLS_LINE.READ_FAILED}
          symbol={GLYPH.FAILED}
          readFailed
          retry={() => void retry()}
        />
      ) : (
        <EmptyState title={READING} symbol={SKILLS_SYMBOL} loading />
      )
    ) : groups.workspace.length === 0 && groups.personal.length === 0 ? (
      <EmptyState
        title={SKILLS_LINE.NONE}
        symbol={SKILLS_SYMBOL}
        action={{
          label: SKILLS_LINE.NEW_SKILL,
          onPress: () => router.push(SETTINGS_ROUTE.SKILL_EDIT),
        }}
      />
    ) : (
      <SettingsForm>
        {group(SETTINGS_SCOPE_HEADING.YOU, groups.personal)}
        {workspace.personal === true
          ? null
          : group(SETTINGS_SCOPE_HEADING.WORKSPACE, groups.workspace)}
      </SettingsForm>
    );

  return (
    <>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          icon={glyphSymbol(GLYPH.ADD)}
          tintColor={colors.TEXT}
          accessibilityLabel={SKILLS_LINE.NEW_SKILL}
          onPress={() => router.push(SETTINGS_ROUTE.SKILL_EDIT)}
        >
          {SKILLS_LINE.NEW_SKILL}
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <Screen ground={SCREEN_GROUND.GROUPED}>{body}</Screen>
      <ConfirmAsk
        title={question.title}
        message={question.body}
        act={question.verb}
        destructive
        presented={asked !== undefined}
        onDismiss={() => setAsked(undefined)}
        onAct={() => {
          if (asked === undefined) return;
          const skillId = asked.id;
          setAsked(undefined);
          void write(() => acts[ACT_KIND.INSTALLED_SKILLS_REMOVE]({ skillId }), {
            refused: (answer) => ("failure" in answer ? failureLine(answer) : undefined),
          });
        }}
      />
    </>
  );
}
