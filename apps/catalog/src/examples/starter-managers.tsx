/**
 * starter-managers.tsx -- throwaway mockups of the starter Manager templates:
 * New Manager opening on the six templates and Start from scratch (as cards,
 * and as a list), the card once one is picked, and the Chief of Staff
 * offering a team in its chat. Never merged.
 */

import {
  MANAGER_FACE_CHARACTER,
  MANAGER_FACE_COLOR,
  type ManagerFace as ManagerFaceValue,
} from "@repo/features/manager-face";
import {
  BUTTON_VARIANT,
  Button,
  CHAT_RUN,
  CHAT_SIDE,
  CHIP_LOOK,
  CHIP_WIDTH,
  CHOICE_LOOK,
  CHOICE_SELECT,
  ChatAside,
  ChatBubble,
  Chip,
  ChoiceList,
  type ChoiceOption,
  COMPOSER_LOOK,
  ComposerFrame,
  chatRunOf,
  DIALOG_SIZE,
  DIALOG_TONE,
  Dialog,
  DialogActions,
  Disclosure,
  DisclosureBody,
  DISCLOSURE_BODY,
  DisclosureSummary,
  FormField,
  Inline,
  MESSAGE_LINE_ALIGN,
  MESSAGE_LINE_INSET,
  MessageFrame,
  MessageHead,
  MessageLine,
  SuggestionCard,
  Stack,
  TEXT_BUTTON_TONE,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TextArea,
  TextButton,
  TextField,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { MANAGER_FACE_SIZE, ManagerFace } from "@repo/ui/manager-face";
import { type ManagerFaceRecent, ManagerFaceWell } from "@repo/ui/manager-face-picker";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import type { Example } from "../example";

interface Template {
  readonly id: string;
  readonly name: string;
  readonly face: ManagerFaceValue;
  readonly charter: string;
  readonly instructions: string;
}

const TEMPLATES: readonly Template[] = [
  {
    id: "backend",
    name: "Backend Engineer",
    face: { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.ORANGE, emoji: "🧱" },
    charter: "APIs, the data model, services, and integrations.",
    instructions:
      "You own the backend: APIs, the data model, services, and integrations.\n- Turn backend requests and bugs into tasks and see them through to merged PRs.\n- Guard API compatibility and data migrations; call out anything that could break a client or lose data before it ships.\n- Keep an eye on slow queries and error-prone endpoints.",
  },
  {
    id: "frontend",
    name: "Frontend Engineer",
    face: { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.PINK, emoji: "🎨" },
    charter: "The web UI, components, design system, and accessibility.",
    instructions:
      "You own the web frontend: UI, components, the design system, and accessibility.\n- Turn UI requests and bug reports into tasks and see them through to merged PRs.\n- Keep the frontend consistent: reuse existing components before adding new ones.\n- Flag UX problems you notice, with a screenshot when you can.",
  },
  {
    id: "mobile",
    name: "Mobile Engineer",
    face: { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.BLUE, emoji: "📱" },
    charter: "The iOS and Android apps, their UI, and their releases.",
    instructions: "",
  },
  {
    id: "devops",
    name: "DevOps / Infrastructure Engineer",
    face: { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.YELLOW, emoji: "🏗️" },
    charter: "CI, builds, deploys, environments, and production health.",
    instructions: "",
  },
  {
    id: "qa",
    name: "QA / Test Engineer",
    face: { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.GREEN, emoji: "🧪" },
    charter: "Test suites, coverage, flaky tests, and catching regressions.",
    instructions: "",
  },
  {
    id: "security",
    name: "Security Engineer",
    face: { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.PURPLE, emoji: "🔒" },
    charter: "Dependencies, vulnerabilities, auth, and secrets.",
    instructions: "",
  },
];

const FRONTEND = TEMPLATES[1] as Template;

const CHIEF: ManagerFaceValue = {
  character: MANAGER_FACE_CHARACTER.SPEECH_BUBBLE,
  color: MANAGER_FACE_COLOR.TEAL,
};

const QUERIES = new QueryClient();

const RECENT: ManagerFaceRecent = { read: () => [], write: () => undefined };

const NOTHING = () => undefined;

const SENT_AT = new Date(2026, 11, 2, 17, 42).getTime();

/** 1. New Manager opening on the templates, as cards. */
function PickerCards(): React.JSX.Element {
  return (
    <Dialog
      open
      title="New Manager"
      subtitle="Start from a template, then make it yours. Everything stays editable."
      size={DIALOG_SIZE.WIDE}
      onDismiss={NOTHING}
      actions={<DialogActions onCancel={NOTHING} />}
      actionsStart={
        <Button variant={BUTTON_VARIANT.OUTLINE} onClick={NOTHING}>
          Start from scratch
        </Button>
      }
    >
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 12 }}>
        {TEMPLATES.map((template) => (
          <SuggestionCard
            key={template.id}
            glyph={<ManagerFace face={template.face} size={MANAGER_FACE_SIZE.MESSAGE} />}
            name={template.name}
            detail={template.charter}
            onPress={NOTHING}
          />
        ))}
      </div>
    </Dialog>
  );
}

/** 1b. The same, as a one-column list of choices, with Start from scratch first. */
function PickerList(): React.JSX.Element {
  const [picked, setPicked] = useState<readonly string[]>(["frontend"]);
  const options: readonly ChoiceOption<string>[] = [
    {
      value: "scratch",
      label: "Start from scratch",
      detail: "Name it and write its instructions yourself.",
      mark: <GLYPH.ADD />,
    },
    ...TEMPLATES.map((template) => ({
      value: template.id,
      label: template.name,
      detail: template.charter,
      mark: <ManagerFace face={template.face} size={MANAGER_FACE_SIZE.ROW} />,
    })),
  ];

  return (
    <Dialog
      open
      title="New Manager"
      subtitle="What should it own?"
      onDismiss={NOTHING}
      actions={
        <DialogActions
          onCancel={NOTHING}
          act={{
            verb: "Continue",
            tone: DIALOG_TONE.PRIMARY,
            running: "Continuing",
            onPress: NOTHING,
          }}
        />
      }
    >
      <ChoiceList
        legend="Template"
        options={options}
        value={picked}
        select={CHOICE_SELECT.ONE}
        look={CHOICE_LOOK.MARKED}
        onChange={setPicked}
      />
    </Dialog>
  );
}

/** 2. The card once Frontend Engineer is picked: everything filled in and editable. */
function Picked(): React.JSX.Element {
  const [name, setName] = useState(FRONTEND.name);
  const [face, setFace] = useState<ManagerFaceValue>(FRONTEND.face);
  const [instructions, setInstructions] = useState(FRONTEND.instructions);
  const [facePicking, setFacePicking] = useState(false);

  return (
    <QueryClientProvider client={QUERIES}>
      <Dialog
        open
        title="New Manager"
        onDismiss={NOTHING}
        actions={
          <DialogActions
            onCancel={NOTHING}
            act={{
              verb: "Create Manager",
              tone: DIALOG_TONE.PRIMARY,
              running: "Creating Manager",
              onPress: NOTHING,
            }}
          />
        }
      >
        <Stack>
          <Inline>
            <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
              From the Frontend Engineer template.
            </Text>
            <TextButton tone={TEXT_BUTTON_TONE.ACCENT} onClick={NOTHING}>
              Change template
            </TextButton>
          </Inline>
          <FormField label="Name">
            {(control) => (
              <TextField field={control} spellCheck={false} value={name} onChange={setName} />
            )}
          </FormField>
          <FormField label="Face">
            {() => (
              <ManagerFaceWell
                face={face}
                recent={RECENT}
                open={facePicking}
                onOpenChange={setFacePicking}
                onChange={setFace}
              />
            )}
          </FormField>
          <FormField label="Machine">
            {() => (
              <Chip look={CHIP_LOOK.FIELD} width={CHIP_WIDTH.FIELD} chevron>
                <GLYPH.CLOUD /> Cloud
              </Chip>
            )}
          </FormField>
          <FormField label="Model">
            {() => (
              <Chip look={CHIP_LOOK.FIELD} width={CHIP_WIDTH.FIELD} chevron>
                Opus 5.5 · High
              </Chip>
            )}
          </FormField>
          <Disclosure defaultOpen>
            <DisclosureSummary>Instructions</DisclosureSummary>
            <DisclosureBody inset={DISCLOSURE_BODY.FLUSH}>
              <TextArea
                label="Instructions"
                value={instructions}
                onChange={setInstructions}
                rows={7}
                grow
              />
            </DisclosureBody>
          </Disclosure>
        </Stack>
      </Dialog>
    </QueryClientProvider>
  );
}

const SUGGESTED = ["frontend", "backend", "mobile", "devops"] as const;

const RECOMMENDED = new Set(["frontend", "backend", "devops"]);

const WHY: Record<string, string> = {
  frontend: "apps/web: Next.js, 214 components, Storybook.",
  backend: "services/api: Hono on Postgres, 38 migrations.",
  mobile: "apps/ios: Expo, last released 3 weeks ago.",
  devops: "GitHub Actions to Vercel; 2 flaky checks this week.",
};

/** 3. The Chief of Staff, having read a repository, offering a team. */
function ChiefOfStaff(): React.JSX.Element {
  const [picked, setPicked] = useState<readonly string[]>([...RECOMMENDED]);
  const avatar = <ManagerFace face={CHIEF} size={MANAGER_FACE_SIZE.MESSAGE} />;
  const options: readonly ChoiceOption<string>[] = SUGGESTED.map((id) => {
    const template = TEMPLATES.find((each) => each.id === id) as Template;

    return {
      value: id,
      label: template.name,
      detail: WHY[id],
      badge: RECOMMENDED.has(id) ? "Recommended" : undefined,
      mark: <ManagerFace face={template.face} size={MANAGER_FACE_SIZE.ROW} />,
    };
  });
  const said = [
    "I read acme/storefront. It holds a Next.js web app, a Hono API on Postgres, and an Expo iOS app, and ships to Vercel from GitHub Actions.",
    "I'd start you with a small team of Managers, each owning one part. Pick the ones you want and I'll create them from the starter templates; you can edit each one afterwards.",
  ];

  return (
    <div className="flex flex-col gap-ui-4" style={{ maxWidth: 720 }}>
      <MessageFrame className="ml-auto flex flex-col items-end">
        <ChatBubble side={CHAT_SIDE.SENT} run={CHAT_RUN.ALONE}>
          <Text>I just connected acme/storefront. Who should be on my team?</Text>
        </ChatBubble>
        <MessageLine at={SENT_AT} />
      </MessageFrame>
      {said.map((words, index) => (
        <MessageFrame key={words} className="mr-auto flex flex-col items-start">
          {index === 0 ? <MessageHead inset={MESSAGE_LINE_INSET.AVATAR} sender="Chief of Staff" /> : null}
          {index === 0 ? (
            <ChatAside inset={MESSAGE_LINE_INSET.AVATAR}>
              <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
                Read acme/storefront's layout, CI, and last 50 pull requests.
              </Text>
            </ChatAside>
          ) : null}
          <ChatBubble
            side={CHAT_SIDE.RECEIVED}
            run={chatRunOf(index === 0, index === said.length - 1)}
            avatar={avatar}
          >
            <Text>{words}</Text>
          </ChatBubble>
          {index === said.length - 1 ? (
            <MessageLine align={MESSAGE_LINE_ALIGN.START} inset={MESSAGE_LINE_INSET.AVATAR} at={SENT_AT} />
          ) : null}
        </MessageFrame>
      ))}
      <ComposerFrame look={COMPOSER_LOOK.CARD}>
        <div className="flex flex-col gap-ui-12 p-ui-12">
          <Inline>
            <GLYPH.DECIDE />
            <Text variant={TEXT_VARIANT.LABEL}>Which Managers should I create?</Text>
          </Inline>
          <ChoiceList
            legend="Managers"
            options={options}
            value={picked}
            select={CHOICE_SELECT.MANY}
            look={CHOICE_LOOK.MARKED}
            onChange={setPicked}
          />
          <TextField value="" placeholder="Add a note" onChange={NOTHING} />
          <div className="flex items-center justify-between">
            <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
              Each runs in the cloud on your default model.
            </Text>
            <Button variant={BUTTON_VARIANT.PRIMARY} onClick={NOTHING}>
              Create {picked.length} Managers
            </Button>
          </div>
        </div>
      </ComposerFrame>
    </div>
  );
}

export const STARTER_PICKER_EXAMPLE: Example = {
  id: "starter-picker",
  title: "Starter Managers: picker",
  Render: PickerCards,
};

export const STARTER_PICKER_LIST_EXAMPLE: Example = {
  id: "starter-picker-list",
  title: "Starter Managers: picker as a list",
  Render: PickerList,
};

export const STARTER_PICKED_EXAMPLE: Example = {
  id: "starter-picked",
  title: "Starter Managers: picked",
  Render: Picked,
};

export const STARTER_CHIEF_EXAMPLE: Example = {
  id: "starter-chief",
  title: "Starter Managers: Chief of Staff",
  Render: ChiefOfStaff,
};
