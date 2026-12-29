import type { InstalledSkillSummary } from "@repo/features/installed-skill-route-wire";
import {
  INSTALLED_SKILL_CALL_FAILURE,
  type InstalledSkillCallFailure,
} from "@repo/features/installed-skill-view";
import {
  INSTALLED_SKILL_BOUNDS,
  type InstalledSkillScope,
} from "@repo/features/installed-skill-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  failureLine,
  linkFailureLine,
  noLinkableSkillsIn,
  SKILLS_LINE,
} from "@repo/features/skills-settings-words";
import { loadingWords } from "@repo/features/words";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { heldValue } from "@repo/host/held-read";
import {
  AVATAR_SIZE,
  CHIP_LOOK,
  Chip,
  ChipName,
  ErrorState,
  GAP,
  RepositoryPicture,
  SpinnerRegion,
  Stack,
} from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { actMutation } from "../act-mutations.js";
import { unreadShown } from "../failure-report.js";
import { installedSkillsQuery, useLiveRead } from "../live-reads.js";
import { type RepositoryChooser, RepositoryList } from "../tasks/repository-chip.js";
import { useRepositoryChooser } from "../tasks/task-repository-menus.js";
import { FormLine, NONE_TICKED, SkillPicks, useAddSkillsAtOnce } from "./skill-picks.js";

interface FoundSkill {
  readonly name: string;
  readonly description: string;
  readonly path: string;
  readonly added: boolean;
}

export interface RepositorySkillsFrom {
  readonly repository: string | null;
  readonly chooser: RepositoryChooser;
  readonly failed: InstalledSkillCallFailure | undefined;
  readonly looking: boolean;
  readonly skills: readonly FoundSkill[];
  readonly ticked: readonly string[];
  readonly count: number;
  readonly linkable: boolean;
  readonly choose: (repository: string) => void;
  readonly leave: () => void;
  readonly look: (scope: InstalledSkillScope) => void;
  readonly tick: (ticked: readonly string[]) => void;
  readonly link: () => void;
}

export function useFromRepository({
  workspace,
  scope,
  onWritten,
  onClose,
}: {
  workspace: Workspace;
  scope: InstalledSkillScope;
  onWritten: (skill: InstalledSkillSummary) => void;
  onClose: () => void;
}): RepositorySkillsFrom {
  const { mutateAsync: sendLink } = useMutation(actMutation(ACT_KIND.INSTALLED_SKILLS_INSTALL));

  const { mutate: sendDiscover, ...found } = useMutation(
    actMutation(ACT_KIND.INSTALLED_SKILLS_PREVIEW),
  );

  const addAtOnce = useAddSkillsAtOnce({ onWritten, onClose });
  const chooser = useRepositoryChooser(workspace.id);
  const [repository, setRepository] = useState<string | null>(null);
  const [ticked, setTicked] = useState<readonly string[]>(NONE_TICKED);
  const installed = heldValue(useLiveRead(installedSkillsQuery(workspace.id)).held);

  const added = new Set(
    (installed ?? []).filter((skill) => skill.scope === scope).map((skill) => skill.name),
  );

  const skills =
    found.data !== undefined && "branch" in found.data
      ? found.data.skills.map((skill) => ({ ...skill, added: added.has(skill.name) }))
      : [];

  const picked = skills.filter((skill) => !skill.added && ticked.includes(skill.name));
  const linkable = picked.length > 0 && picked.length <= INSTALLED_SKILL_BOUNDS.MAX_LINKED_AT_ONCE;

  const failed = found.isError
    ? INSTALLED_SKILL_CALL_FAILURE.UNANSWERED
    : found.data !== undefined && "failure" in found.data
      ? found.data.failure
      : undefined;

  const lookIn = (named: string, readFor: InstalledSkillScope) =>
    sendDiscover({ workspaceId: workspace.id, scope: readFor, repository: named });

  return {
    repository,
    chooser,
    failed,
    looking: found.isPending,
    skills,
    ticked: picked.map((skill) => skill.name),
    count: picked.length,
    linkable,
    choose: (next) => {
      setRepository(next);
      setTicked(NONE_TICKED);
      lookIn(next, scope);
    },
    leave: () => {
      setRepository(null);
      setTicked(NONE_TICKED);
    },
    look: (readFor) => {
      if (repository !== null) lookIn(repository, readFor);
    },
    tick: setTicked,
    link: () => {
      if (repository === null || !linkable) return;

      addAtOnce(
        sendLink({
          workspaceId: workspace.id,
          scope,
          repository,
          skills: picked.map(({ name, path }) => ({ name, path })),
        }),
        linkFailureLine,
      );
    },
  };
}

function FoundSkills({
  from,
  repository,
  scope,
}: {
  from: RepositorySkillsFrom;
  repository: string;
  scope: InstalledSkillScope;
}): React.JSX.Element {
  const { failed, skills } = from;

  if (from.looking) return <SpinnerRegion label={loadingWords("skills")} delay />;

  if (failed !== undefined) {
    return (
      <ErrorState
        failure={unreadShown(FAILURE_SURFACE.SKILL_PREVIEW)}
        onRetry={() => from.look(scope)}
      >
        {failureLine({ failure: failed })}
      </ErrorState>
    );
  }

  if (skills.length === 0) {
    return <FormLine text={noLinkableSkillsIn(repository)} attention={false} />;
  }

  return (
    <Stack gap={GAP.FIELD}>
      <SkillPicks
        legend={SKILLS_LINE.PICK_LINKED}
        skills={skills}
        ticked={from.ticked}
        disabled={false}
        onTick={from.tick}
      />
      {from.count > INSTALLED_SKILL_BOUNDS.MAX_LINKED_AT_ONCE ? (
        <FormLine text={SKILLS_LINE.TOO_MANY_LINKED} attention />
      ) : null}
    </Stack>
  );
}

export function FromRepository({
  from,
  scope,
  onClose,
}: {
  from: RepositorySkillsFrom;
  scope: InstalledSkillScope;
  onClose: () => void;
}): React.JSX.Element {
  const { repository, chooser } = from;

  if (repository === null) {
    return <RepositoryList chooser={chooser} onChoose={from.choose} onClose={onClose} />;
  }

  return (
    <Stack gap={GAP.FIELD}>
      <div className="flex min-w-0">
        <Chip
          look={CHIP_LOOK.FIELD}
          chevron
          aria-label={`${SKILLS_LINE.REPOSITORY}: ${repository}`}
          onClick={from.leave}
        >
          <RepositoryPicture
            repository={repository}
            pictures={chooser.pictures}
            size={AVATAR_SIZE.GLYPH}
          />
          <ChipName>
            <ReplayPrivate>{repository}</ReplayPrivate>
          </ChipName>
        </Chip>
      </div>
      <FoundSkills from={from} repository={repository} scope={scope} />
    </Stack>
  );
}
