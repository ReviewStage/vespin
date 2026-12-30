import { managerCreateRefusalWords, startFailureWords } from "@repo/features/agent-refusal-words";
import { AGENT_CALL_FAILURE, type AgentCallFailure } from "@repo/features/agent-view";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { MANAGER_TEMPLATE_DRAFT, type ManagerTemplate } from "@repo/features/manager-templates";
import { macsIn, pickableMacs } from "@repo/features/models-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import {
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  CARD_HOVER,
  CARD_LOOK,
  CARD_SHADOW,
  Card,
  CardPress,
  LIST_VARIANT,
  List,
  ListRow,
  STATUS_TONE,
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
} from "@repo/ui";
import { CheckIcon, GLYPH } from "@repo/ui/icons";
import { rejectionWords, useAsyncAction } from "@repo/ui/use-async-action";
import { useMutation } from "@tanstack/react-query";
import { type ReactNode, useMemo, useRef, useState } from "react";
import { useAgentDefault } from "../account-choices.js";
import { unreachedAs } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { useDraftWriter } from "../composer-drafts.js";
import { MANAGER_FACE_SIZE, ManagerFace } from "../manager-face/manager-face.js";
import { useMemberDirectory } from "../member-directory.js";
import { usePhoneRoom } from "../stage-room.js";
import { useToast } from "../toast.js";
import { newTaskRunsOn, useNewTaskRunsOn } from "./runs-on.js";
import { STARTER_PICKS, STARTER_TEAM } from "./starter-team.js";
import { agentDraftPlace } from "./use-agent-composer.js";
import type { AgentsControl } from "./use-agents.js";
import { useOpenPlace } from "./use-open-link.js";

export const HIRE_WORDS = {
  TITLE: "Hire your team",
  WHAT: "Each manager owns one area. It starts agents on the work and asks you when something needs a decision.",
  HIRE: (count: number) =>
    count === 0 ? "Hire" : `Hire ${String(count)} ${count === 1 ? "manager" : "managers"}`,
  HIRING: "Hiring",
  UNSURE: "Not sure who to hire?",
  SUGGEST_COST: "Chief of Staff reads your repositories. Takes a few minutes and uses your plan.",
  SUGGEST: "Suggest a team",
  READY: "Your team is ready. Give someone a first job.",
  TEAM: "Your team",
  GIVE_JOB: "Give this job",
  FIRST_JOBS: "What should I start with?",
  TRY_AGAIN: "Try again",
} as const;

export interface Hired {
  readonly template: ManagerTemplate;
  readonly agentId: string;
}

interface Hires {
  readonly chiefId: string;
  readonly hired: readonly Hired[];
}

export interface TeamHire {
  readonly hiring: boolean;
  readonly hired: readonly Hired[];
  readonly ready: boolean;
  readonly hire: (templates: readonly ManagerTemplate[]) => void;
}

function refusalWords(failure: AgentCallFailure): string {
  return managerCreateRefusalWords(failure) ?? startFailureWords(failure);
}

export function useTeamHire(
  chiefId: string,
  control: Pick<AgentsControl, "macs" | "teammateMacs">,
): TeamHire {
  const { workspaceId } = useMemberDirectory();
  const { choice } = useAgentDefault();
  const toast = useToast();

  const machines = useMemo(
    () =>
      control.macs === undefined
        ? []
        : pickableMacs(macsIn(control.macs, control.teammateMacs, workspaceId)),
    [control.macs, control.teammateMacs, workspaceId],
  );

  const runsOn = useNewTaskRunsOn(machines);
  const keys = useRef(new Map<string, string>());
  const [hires, setHires] = useState<Hires>({ chiefId, hired: [] });
  const { mutateAsync: createManager } = useMutation(actMutation(ACT_KIND.AGENTS_CREATE_MANAGER));

  const keyOf = (template: ManagerTemplate): string => {
    const subject = `${chiefId}:${template}`;
    const key = keys.current.get(subject) ?? crypto.randomUUID();
    keys.current.set(subject, key);

    return key;
  };

  const hiring = useAsyncAction(rejectionWords);

  const hire = (templates: readonly ManagerTemplate[]) =>
    void hiring.run(async () => {
      if (workspaceId === undefined || choice === undefined) return;

      const answers = await Promise.all(
        STARTER_TEAM.filter(({ template }) => templates.includes(template)).map(
          async ({ template, name }) => {
            const { face, instructions } = MANAGER_TEMPLATE_DRAFT[template];

            const answer = await createManager({
              idempotencyKey: keyOf(template),
              workspaceId,
              name,
              face,
              instructions,
              model: choice.model,
              effort: choice.effort,
              runsOn: newTaskRunsOn(runsOn.device),
            }).catch(unreachedAs(AGENT_CALL_FAILURE.UNANSWERED));

            return { template, answer };
          },
        ),
      );

      const hired = answers.flatMap(({ template, answer }) =>
        "agent" in answer ? [{ template, agentId: answer.agent.id }] : [],
      );

      setHires((was) => ({
        chiefId,
        hired: [...(was.chiefId === chiefId ? was.hired : []), ...hired],
      }));

      const refused = answers.flatMap(({ template, answer }) =>
        "failure" in answer ? [{ template, answer }] : [],
      );

      const [first] = refused;

      if (first === undefined) return;

      toast({
        words: refusalWords(first.answer.failure),
        tone: STATUS_TONE.DANGER,
        failure: { surface: FAILURE_SURFACE.MANAGER_CREATE, cause: first.answer },
        action: {
          label: HIRE_WORDS.TRY_AGAIN,
          onPress: () => hire(refused.map(({ template }) => template)),
        },
        persists: true,
      });
    });

  return {
    hiring: hiring.running,
    hired: hires.chiefId === chiefId ? hires.hired : [],
    ready: workspaceId !== undefined && choice !== undefined && !runsOn.unread,
    hire,
  };
}

function RoleTile({
  template,
  name,
  picked,
  disabled,
  compact,
  onPick,
}: {
  template: ManagerTemplate;
  name: string;
  picked: boolean;
  disabled: boolean;
  compact: boolean;
  onPick: () => void;
}): React.JSX.Element {
  const { face, charter } = MANAGER_TEMPLATE_DRAFT[template];

  return (
    <Card
      look={picked ? CARD_LOOK.SURFACE : CARD_LOOK.OUTLINE}
      hover={picked || disabled ? CARD_HOVER.NONE : CARD_HOVER.WASH}
      shadow={CARD_SHADOW.NONE}
      className={`relative flex min-w-0 flex-col ${picked ? "border-border-selected" : ""}`}
    >
      <CardPress aria-pressed={picked} label={name} disabled={disabled} onPress={() => onPick()}>
        <span className="flex flex-col gap-ui-8">
          <span className="flex items-start justify-between">
            <span className="inline-flex size-ui-32 [&>.ui-manager-face]:size-full">
              <ManagerFace face={face} size={MANAGER_FACE_SIZE.HEADER} />
            </span>
            <span
              className={`flex size-ui-16 items-center justify-center rounded-choice-box border border-solid ${
                picked
                  ? "border-accent-fill bg-accent-fill text-on-accent"
                  : "border-muted-foreground"
              }`}
            >
              {picked ? <CheckIcon className="size-ui-12" strokeWidth={3} /> : null}
            </span>
          </span>
          <span className="flex flex-col gap-ui-4">
            <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.LABEL}>
              {name}
            </Text>
            {compact ? null : (
              <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
                {charter}
              </Text>
            )}
          </span>
        </span>
      </CardPress>
    </Card>
  );
}

export function HireTeam({
  hire,
  connections,
  unpaid,
  suggest,
}: {
  hire: TeamHire;
  connections: ReactNode;
  unpaid: boolean;
  suggest: (() => void) | undefined;
}): React.JSX.Element {
  const phone = usePhoneRoom();
  const [picks, setPicks] = useState(STARTER_PICKS);

  const toggle = (template: ManagerTemplate) =>
    setPicks((was) => {
      const next = new Set(was);

      if (!next.delete(template)) next.add(template);

      return next;
    });

  return (
    <section
      aria-label={HIRE_WORDS.TITLE}
      className="mx-auto flex w-full max-w-[820px] flex-col gap-ui-16"
    >
      <div className="flex flex-col gap-ui-8">
        <Text as={TEXT_ELEMENT.H2} variant={TEXT_VARIANT.TITLE}>
          {HIRE_WORDS.TITLE}
        </Text>
        <Text tone={TEXT_TONE.MUTED}>{HIRE_WORDS.WHAT}</Text>
      </div>
      {connections}
      <div className={`grid gap-ui-12 ${phone ? "grid-cols-2" : "grid-cols-3"}`}>
        {STARTER_TEAM.map(({ template, name }) => (
          <RoleTile
            key={template}
            template={template}
            name={name}
            picked={picks.has(template)}
            disabled={hire.hiring}
            compact={phone}
            onPick={() => toggle(template)}
          />
        ))}
      </div>
      <div className="flex">
        <Button
          variant={BUTTON_VARIANT.INK}
          size={BUTTON_SIZE.PROMINENT}
          disabled={picks.size === 0 || unpaid || !hire.ready}
          busy={hire.hiring}
          busyLabel={HIRE_WORDS.HIRING}
          onClick={() => hire.hire([...picks])}
        >
          {HIRE_WORDS.HIRE(picks.size)}
        </Button>
      </div>
      <List label={HIRE_WORDS.SUGGEST} variant={LIST_VARIANT.CARD}>
        <ListRow
          leading={<GLYPH.SEARCH />}
          title={HIRE_WORDS.UNSURE}
          description={HIRE_WORDS.SUGGEST_COST}
          descriptionWraps
          actions={
            <Button
              variant={BUTTON_VARIANT.SECONDARY}
              size={BUTTON_SIZE.COMPACT}
              disabled={suggest === undefined || hire.hiring}
              onClick={suggest}
            >
              {HIRE_WORDS.SUGGEST}
            </Button>
          }
        />
      </List>
    </section>
  );
}

export function HiredTeam({ hired }: { hired: readonly Hired[] }): React.JSX.Element {
  const drafts = useDraftWriter();
  const openPlace = useOpenPlace();

  const giveJob = (agentId: string, job: string) => {
    drafts.update(agentDraftPlace(null, agentId, undefined), (was) => ({ ...was, text: job }));
    openPlace?.({ kind: LINK_DESTINATION.AGENT, agentId });
  };

  return (
    <div className="flex w-full flex-col gap-ui-8">
      <Text>{HIRE_WORDS.READY}</Text>
      <List label={HIRE_WORDS.TEAM} variant={LIST_VARIANT.CARD}>
        {hired.flatMap(({ template, agentId }) => {
          const role = STARTER_TEAM.find((each) => each.template === template);

          if (role === undefined) return [];
          const [job] = role.jobs;

          return [
            <ListRow
              key={agentId}
              leading={
                <ManagerFace
                  face={MANAGER_TEMPLATE_DRAFT[template].face}
                  size={MANAGER_FACE_SIZE.ROW}
                />
              }
              title={role.name}
              description={job}
              descriptionWraps
              actions={
                <Button
                  variant={BUTTON_VARIANT.INK}
                  size={BUTTON_SIZE.COMPACT}
                  onClick={() => giveJob(agentId, job)}
                >
                  {HIRE_WORDS.GIVE_JOB}
                </Button>
              }
            />,
          ];
        })}
      </List>
    </div>
  );
}

export function FirstJobs({
  jobs,
  onPick,
}: {
  jobs: readonly string[];
  onPick: (job: string) => void;
}): React.JSX.Element {
  return (
    <div className="manager-first-jobs flex w-full flex-col gap-ui-8 pt-ui-16">
      <Text>{HIRE_WORDS.FIRST_JOBS}</Text>
      <List label={HIRE_WORDS.FIRST_JOBS} variant={LIST_VARIANT.CARD}>
        {jobs.map((job) => (
          <ListRow key={job} title={job} chevron onPress={() => onPick(job)} />
        ))}
      </List>
    </div>
  );
}
