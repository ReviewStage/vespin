import { PRODUCT_NAME } from "@repo/features/product-name";
import { TASK_STATUS, type TaskStatus } from "@repo/features/task-wire";
import { THEME } from "@repo/settings";
import { useRef } from "react";
import { cssCustomProperties } from "../../css.js";
import { PlusIcon } from "../../icons/lucide-glyphs.js";
import { TaskStatusMark } from "../../marks/task-marks.js";
import { PROFILE, surfaceAttributes } from "../../tokens/surface.js";
import { AVATAR_SIZE, Avatar, UnassignedAvatar } from "../avatar/avatar.js";
import { BUTTON_SIZE, BUTTON_VARIANT, Button } from "../button/button.js";
import { CHIP_LOOK, ChipName, StaticChip } from "../chip/chip.js";
import { TEXT_ELEMENT, TEXT_TONE, Text } from "../text/text.js";
import { TEXT_VARIANT } from "../text/text-role.js";
import {
  type LandingPerson,
  LandingSearch,
  MANAGER,
  type ManagerId,
  TEAM,
  useLandingMember,
  useLandingTeammate,
  WorkspaceFace,
} from "./landing-desktop.js";
import { still, useTimeline } from "./landing-story.js";

type SharedTask = {
  readonly name: string;
  readonly manager: ManagerId;
  readonly status: TaskStatus;
};

const OWN_TASK: SharedTask = {
  name: "SAML sign-in",
  manager: MANAGER.BACKEND,
  status: TASK_STATUS.IN_PROGRESS,
};

const OPEN_TASKS = {
  FIRST: { name: "Onboarding", manager: MANAGER.FRONTEND, status: TASK_STATUS.TODO },
  SECOND: { name: "Export test", manager: MANAGER.QA, status: TASK_STATUS.TODO },
  THIRD: { name: "Weekly digest", manager: MANAGER.BACKEND, status: TASK_STATUS.TODO },
} as const satisfies Record<string, SharedTask>;

const MAYA: LandingPerson = { name: "Maya Chen" };

const THEO: LandingPerson = { name: "Theo Martin" };

const JOIN_BEATS: readonly number[] = [1600, 1500, 1500, 4800];

function PersonChip({ person }: { person: LandingPerson }): React.JSX.Element {
  return (
    <StaticChip look={CHIP_LOOK.PILL}>
      <Avatar name={person.name} src={person.picture} size={AVATAR_SIZE.INLINE} decorative />
      <ChipName>{person.name.split(" ", 1).join("")}</ChipName>
    </StaticChip>
  );
}

function TaskRow({
  task,
  person,
  place,
  joined,
}: {
  task: SharedTask;
  person: LandingPerson;
  place: number;
  joined: boolean;
}): React.JSX.Element {
  return (
    <li className="ui-landing-shared-task">
      <TaskStatusMark status={joined ? TASK_STATUS.IN_PROGRESS : task.status} />
      <span className="ui-landing-shared-task-words">
        <Text>{task.name}</Text>
        <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          {TEAM[task.manager].name}
        </Text>
      </span>
      <span className="ui-landing-shared-seat">
        {joined ? null : <UnassignedAvatar decorative />}
        <span
          className="ui-landing-shared-chip"
          data-joined={joined || undefined}
          style={cssCustomProperties({ "--ui-landing-shared-place": place })}
        >
          <PersonChip person={person} />
        </span>
      </span>
    </li>
  );
}

export function WorkspaceScene(): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  const joined = useTimeline(ref, JOIN_BEATS);
  const member = useLandingMember();
  const teammate = useLandingTeammate();

  const invited = [
    { person: teammate, task: OPEN_TASKS.FIRST },
    { person: MAYA, task: OPEN_TASKS.SECOND },
    { person: THEO, task: OPEN_TASKS.THIRD },
  ];

  const members = joined + 1;

  return (
    <div
      ref={ref}
      className="ui-landing-scene ui-landing-shared"
      role="img"
      aria-label="Three invited teammates join a workspace one at a time, and each takes one of its open tasks"
      {...surfaceAttributes(PROFILE.DESKTOP, THEME.DARK)}
    >
      <div className="ui-landing-card" inert>
        <div className="ui-landing-card-search">
          <LandingSearch />
        </div>
        <div className="ui-landing-card-sheet">
          <div className="ui-landing-shared-head">
            <span className="ui-landing-shared-mark">
              <WorkspaceFace size={AVATAR_SIZE.CARD} />
            </span>
            <span className="ui-landing-shared-task-words">
              <Text as={TEXT_ELEMENT.H3} variant={TEXT_VARIANT.SECTION}>
                {PRODUCT_NAME}
              </Text>
              <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
                {members === 1 ? "1 member" : `${String(members)} members`}
              </Text>
            </span>
            <span
              className="ui-landing-shared-faces"
              style={cssCustomProperties({
                "--ui-landing-shared-waiting": invited.length - joined,
              })}
            >
              {[member, ...invited.map(({ person }) => person)].map((person, place) => (
                <span
                  key={person.name}
                  className="ui-landing-shared-face"
                  data-joined={place <= joined || undefined}
                >
                  <Avatar
                    name={person.name}
                    src={person.picture}
                    size={AVATAR_SIZE.CARD}
                    decorative
                  />
                </span>
              ))}
            </span>
          </div>
          <ul className="ui-landing-shared-tasks">
            <TaskRow task={OWN_TASK} person={member} place={0} joined />
            {invited.map(({ person, task }, at) => (
              <TaskRow
                key={person.name}
                task={task}
                person={person}
                place={at + 1}
                joined={at < joined}
              />
            ))}
          </ul>
          <div className="ui-landing-shared-invited">
            <Button
              variant={BUTTON_VARIANT.OUTLINE}
              size={BUTTON_SIZE.COMPACT}
              icon={<PlusIcon />}
              onClick={still}
            >
              Invite
            </Button>
            <span className="ui-landing-shared-invites">
              {invited.map(({ person }, at) => (
                <span
                  key={person.name}
                  className="ui-landing-shared-invite"
                  data-joined={at < joined || undefined}
                >
                  <PersonChip person={person} />
                </span>
              ))}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
