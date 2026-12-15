import { CONTINUE_LABEL } from "@repo/features/agent-continue-model";
import type { AgentSummary, MessageAttachment } from "@repo/features/agent-wire";
import {
  FAILURE_REASON,
  type Failure,
  rejectedFailure,
  remedyLabel,
} from "@repo/features/failure-remedy";
import { withoutPersistent } from "@repo/features/model-effort";
import type { ModelChoice } from "@repo/features/models-wire";
import {
  ANNOUNCE,
  BANNER_LOOK,
  Banner,
  BUTTON_VARIANT,
  Button,
  ComposerFrame,
  IconButton,
  NOTE_LINE_LOOK,
  NoteLine,
  POPOVER_ALIGN,
  riseAboveEnd,
  TEXT_TONE,
  Text,
  TextButton,
  Tooltip,
  useMenu,
} from "@repo/ui";
import { ACTOR_KIND } from "@repo/ui/actor-model";
import { useAsyncAction } from "@repo/ui/use-async-action";
import { useDisclosure } from "@repo/ui/use-disclosure";
import { ArrowRightIcon, ChevronDownIcon } from "lucide-react";
import { useId, useRef, useState } from "react";
import { ActorMark } from "../actor-ref.js";
import { DRAFT_PLACE, type Draft, EMPTY_DRAFT, useDraftWriter } from "../composer-drafts.js";
import { ActionMenu } from "../desktop/action-menu.js";
import { useAgentArchive } from "../desktop/agent-archive.js";
import { useAnnounceShown } from "../use-announce-shown.js";
import { COMPOSER_ROOM_CLASS } from "./agent-composer.js";
import { CONTINUED_IN, modelLabel, modelsRunOn } from "./agent-model.js";
import { AgentActorRef, type AgentSubject, agentSubject, NOTHING_HELD } from "./agent-ref.js";
import { useContinueDoor, useTakeoverUnavailable } from "./fork-action.js";
import { ModelMenu, settledChoice } from "./model-menu.js";
import { refusalOffer } from "./refusal-offer.js";
import { useRepositoryRemedy } from "./repository-remedy.js";
import type { AgentsControl } from "./use-agents.js";

const CONTINUED_CHIPS = 2;

const CONTINUED_COPY = {
  MORE: (count: number) => `+${count} more`,
  EARLIER: "Earlier continuations",
  ARCHIVE: "Archive",
  ARCHIVING: "Archiving",
  STOP: "Stop",
  STOPPING: "Stopping",
  CONTINUING: "Continuing in new agent",
  CONTINUE_ON: (model: string) => `Continue on ${model}`,
  CHOOSE_MODEL: "Choose another model",
  CONNECT_HINT: "Connect another harness to continue on its models.",
} as const;

interface Carried {
  readonly words: string;
  readonly attachments: readonly MessageAttachment[];
}

export interface ContinueCarry {
  readonly now: () => Carried;
  readonly taskId: string | null;
}

const NOTHING_CARRIED: Carried = { words: "", attachments: [] };

function holdsCarried(draft: Draft, carry: Carried): boolean {
  return (
    draft.text === carry.words &&
    draft.attachments.length === carry.attachments.length &&
    draft.attachments.every((file, index) => file === carry.attachments[index])
  );
}

type UseContinueStartResult = {
  readonly busy: boolean;
  readonly note: Failure | undefined;
  readonly start: (choice?: ModelChoice) => void;
  readonly letGo: (carried: Carried) => void;
};

function useContinueStart(
  agentId: string,
  control: Pick<AgentsControl, "continueAgent">,
  carry: ContinueCarry | undefined,
): UseContinueStartResult {
  const starting = useAsyncAction<Failure>(rejectedFailure);
  const note = starting.refusal;
  const writer = useDraftWriter();
  const { continueAgent } = control;
  useAnnounceShown(ANNOUNCE.ALERT, note?.text ?? "");

  const letGo = (carried: Carried) => {
    if (carry === undefined) return;
    writer.update({ kind: DRAFT_PLACE.AGENT, taskId: carry.taskId, agentId }, (now) =>
      holdsCarried(now, carried) ? EMPTY_DRAFT : now,
    );
  };

  const start = (choice?: ModelChoice) => {
    if (continueAgent === undefined) return;
    const carried = carry?.now() ?? NOTHING_CARRIED;
    const words = carried.words.trim();
    void starting.run(() =>
      continueAgent(agentId, words === "" ? undefined : words, carried.attachments, choice).then(
        (failed) => {
          if (failed === undefined) letGo(carried);

          return failed;
        },
      ),
    );
  };

  return { busy: starting.running, note, start, letGo };
}

function UnavailableContinue({
  label,
  words,
}: {
  label: string;
  words: string;
}): React.JSX.Element {
  return (
    <Tooltip label={`${label}: ${words}`}>
      <Button
        variant={BUTTON_VARIANT.OUTLINE}
        icon={<ArrowRightIcon aria-hidden="true" />}
        disabled
        focusableWhenDisabled
      >
        {label}
      </Button>
    </Tooltip>
  );
}

function ContinueNote({ note }: { note: Failure | undefined }): React.JSX.Element | null {
  return note === undefined ? null : <span className="text-danger">{note.text}</span>;
}

export function ContinueAgent({
  agentId,
  control,
  carry,
  label = CONTINUE_LABEL,
}: {
  agentId: string;
  control: Pick<AgentsControl, "continueAgent">;
  carry?: ContinueCarry | undefined;
  label?: string;
}): React.JSX.Element | null {
  const { busy, note, start, letGo } = useContinueStart(agentId, control, carry);
  const opensDraft = useContinueDoor();
  const unavailable = useTakeoverUnavailable();

  const press = () => {
    if (opensDraft !== undefined && control.continueAgent !== undefined) {
      const carried = carry?.now() ?? NOTHING_CARRIED;
      opensDraft(carried.words, carried.attachments);
      letGo(carried);

      return;
    }

    start();
  };

  if (control.continueAgent === undefined) return null;

  if (unavailable !== undefined) return <UnavailableContinue label={label} words={unavailable} />;

  return (
    <span className="inline-flex flex-wrap items-center gap-x-control-gap gap-y-tight-gap">
      <Button
        variant={BUTTON_VARIANT.OUTLINE}
        icon={<ArrowRightIcon aria-hidden="true" />}
        busy={busy}
        busyLabel={CONTINUED_COPY.CONTINUING}
        onClick={press}
      >
        {label}
      </Button>
      <ContinueNote note={note} />
    </span>
  );
}

export function RefusalContinue({
  agent,
  control,
  carry,
}: {
  agent: Pick<AgentSummary, "id" | "model" | "effort" | "mac">;
  control: Pick<
    AgentsControl,
    "continueAgent" | "models" | "persistentOffered" | "macs" | "modelsFailed" | "readModels"
  >;
  carry: ContinueCarry | undefined;
}): React.JSX.Element | null {
  const { busy, note, start } = useContinueStart(agent.id, control, carry);
  const [picked, setPicked] = useState<ModelChoice | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const drawn = useDisclosure(open);
  const menuId = useId();
  const root = useRef<HTMLSpanElement>(null);
  const remedy = useRepositoryRemedy();
  const unavailable = useTakeoverUnavailable();

  const offersPersistent = control.persistentOffered === true;

  const models = modelsRunOn(
    control.models === undefined || offersPersistent
      ? control.models
      : withoutPersistent(control.models),
    control.macs?.find((device) => device.deviceId === agent.mac?.deviceId),
  );

  if (control.continueAgent === undefined || models === undefined) return null;

  if (unavailable !== undefined) {
    return <UnavailableContinue label={CONTINUE_LABEL} words={unavailable} />;
  }

  const offer = refusalOffer(models, agent);
  const choice = picked ?? offer.choice;

  const connect =
    offer.connect === undefined
      ? undefined
      : {
          reason: FAILURE_REASON.CONNECT_AGENTS,
          text: CONTINUED_COPY.CONNECT_HINT,
          provider: offer.connect,
        };

  const close = () => setOpen(false);

  return (
    <span
      ref={root}
      className="relative inline-flex flex-wrap items-center gap-x-control-gap gap-y-tight-gap"
      data-refusal-offer=""
    >
      {choice === undefined ? null : (
        <span className="inline-flex items-center gap-tight-gap">
          <Button
            variant={BUTTON_VARIANT.OUTLINE}
            icon={<ArrowRightIcon aria-hidden="true" />}
            busy={busy}
            busyLabel={CONTINUED_COPY.CONTINUING}
            onClick={() => start(choice)}
          >
            {CONTINUED_COPY.CONTINUE_ON(modelLabel(choice.model, models))}
          </Button>
          <IconButton
            icon={<ChevronDownIcon aria-hidden="true" />}
            label={CONTINUED_COPY.CHOOSE_MODEL}
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-controls={open ? menuId : undefined}
            onClick={() => setOpen(!open)}
          />
        </span>
      )}
      {connect === undefined ? null : (
        <TextButton onClick={() => remedy(connect)?.()}>{remedyLabel(connect)}</TextButton>
      )}
      <ContinueNote note={note} />
      {drawn.mounted ? (
        <ModelMenu
          leaving={drawn.leaving}
          ref={drawn.ref}
          id={menuId}
          align={POPOVER_ALIGN.START}
          models={models}
          failed={control.modelsFailed}
          onRetry={control.readModels}
          chosen={settledChoice(models, choice)}
          startsNew
          offersPersistent={offersPersistent}
          onChoose={setPicked}
          onClose={close}
          onLeave={(left) => {
            if (!(left instanceof Node && root.current?.contains(left))) close();
          }}
        />
      ) : null}
    </span>
  );
}

interface ContinuedDoors {
  readonly agentIds: readonly string[];
  readonly titles: ReadonlyMap<string, string>;
  readonly control: Pick<AgentsControl, "agents" | "archived" | "models" | "me" | "pullRequests">;
  readonly onOpenAgent: ((agentId: string) => void) | undefined;
}

function titledSubject(subject: AgentSubject, title: string | undefined): AgentSubject {
  if (subject.agent !== undefined || title === undefined) return subject;

  if (subject.tile.kind !== ACTOR_KIND.AGENT) return subject;

  return { ...subject, name: title, tile: { ...subject.tile, name: title } };
}

function distinctNames(names: readonly string[]): readonly string[] {
  const taken = new Set(names);
  const given = new Set<string>();

  return names.map((name) => {
    let label = name;

    for (let count = 2; given.has(label) || (label !== name && taken.has(label)); count += 1) {
      label = `${name} · ${count}`;
    }

    given.add(label);

    return label;
  });
}

function ContinuedIn({
  agentIds,
  titles,
  control,
  onOpenAgent,
}: ContinuedDoors): React.JSX.Element {
  const menu = useMenu(true);
  const folds = agentIds.length > CONTINUED_CHIPS + 1;
  const earlier = folds ? agentIds.slice(0, agentIds.length - CONTINUED_CHIPS) : [];
  const chips = folds ? agentIds.slice(-CONTINUED_CHIPS) : agentIds;

  const subjectOf = (agentId: string) =>
    titledSubject(agentSubject(control, agentId, NOTHING_HELD, false), titles.get(agentId));

  const names = distinctNames(earlier.map((agentId) => subjectOf(agentId).name));
  const trigger = menu.trigger(riseAboveEnd);

  return (
    <span className="inline-flex min-w-0 flex-wrap items-baseline gap-tight-gap" data-continued="">
      <span>{CONTINUED_IN}</span>
      {chips.map((agentId, index) => (
        <span key={agentId} className="inline-flex min-w-0 items-baseline">
          <AgentActorRef
            subject={subjectOf(agentId)}
            models={control.models}
            onOpen={() => onOpenAgent?.(agentId)}
          />
          {index === chips.length - 1 && !folds ? null : <span aria-hidden="true">,</span>}
        </span>
      ))}
      {folds ? (
        <TextButton aria-expanded={trigger["aria-expanded"]} onClick={trigger.onClick}>
          {CONTINUED_COPY.MORE(earlier.length)}
        </TextButton>
      ) : null}
      {menu.drawn === undefined ? null : (
        <ActionMenu
          label={CONTINUED_COPY.EARLIER}
          menu={menu.drawn}
          groups={[
            earlier.map((agentId, index) => ({
              label: names[index] ?? agentId,
              icon: <ActorMark actor={subjectOf(agentId).tile} />,
              onSelect: () => onOpenAgent?.(agentId),
              disabled: onOpenAgent === undefined,
            })),
          ]}
          onClose={menu.close}
        />
      )}
    </span>
  );
}

export function ContinuedTrail(doors: ContinuedDoors): React.JSX.Element {
  return (
    <NoteLine look={NOTE_LINE_LOOK.TRAIL} glyph={<ArrowRightIcon />} data-continued-trail="">
      <ContinuedIn {...doors} />
    </NoteLine>
  );
}

export function ContinuedComposerNote({
  agent,
  doors,
  stop,
  control,
  shown,
}: {
  agent: AgentSummary;
  doors: ContinuedDoors;
  stop?: (() => Promise<boolean>) | undefined;
  control: AgentsControl;
  shown: boolean;
}): React.JSX.Element {
  const [stopping, setStopping] = useState(false);

  if (stopping && stop === undefined) setStopping(false);
  const archive = useAgentArchive(agent, control, shown);

  const pressStop = (run: () => Promise<boolean>) => {
    setStopping(true);
    run().then(
      (took) => setStopping(took),
      () => setStopping(false),
    );
  };

  return (
    <>
      <div className={COMPOSER_ROOM_CLASS}>
        <ComposerFrame className="continued-composer py-row-inset pr-row-inset pl-list-inset">
          <Banner
            look={BANNER_LOOK.ROW}
            glyph={<ArrowRightIcon aria-hidden="true" />}
            actions={
              stop === undefined && agent.archivedAt !== undefined ? undefined : (
                <>
                  {stop === undefined ? null : (
                    <Button
                      busy={stopping}
                      busyLabel={CONTINUED_COPY.STOPPING}
                      onClick={() => pressStop(stop)}
                    >
                      {CONTINUED_COPY.STOP}
                    </Button>
                  )}
                  {agent.archivedAt !== undefined ? null : (
                    <Button
                      variant={BUTTON_VARIANT.OUTLINE}
                      busy={archive.reading}
                      busyLabel={CONTINUED_COPY.ARCHIVING}
                      onClick={archive.action.onSelect}
                    >
                      {CONTINUED_COPY.ARCHIVE}
                    </Button>
                  )}
                </>
              )
            }
          >
            <Text tone={TEXT_TONE.MUTED}>
              <ContinuedIn {...doors} />
            </Text>
          </Banner>
        </ComposerFrame>
      </div>
      {archive.dialog}
    </>
  );
}
