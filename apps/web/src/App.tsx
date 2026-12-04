import { ENTITY_KIND } from "@repo/features/entity-kind";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { EntityGlyph } from "@repo/panel/entities/entity-glyph";
import {
  BUTTON_VARIANT,
  ButtonLink,
  ComputerUseIcon,
  LANDING_SCENE,
  LandingBackedBy,
  LandingDualStage,
  type LandingKeySpec,
  LandingKeySpecs,
  type LandingLoopStep,
  LandingLoopStrip,
  LandingMore,
  type LandingMoreItem,
  LandingPage,
  LandingRuntimeBand,
  type LandingRuntimeTarget,
  LandingSection,
  LandingTitleDot,
  MARK_PROVIDER,
  ProviderMark,
  TerminalIcon,
  WaveformIcon,
} from "@repo/ui";
import { GlobeIcon, KanbanIcon, ServerIcon, TargetIcon } from "@repo/ui/icons";
import { GUIDES_PATH } from "./guides";
import {
  DOCS_URL,
  REPOSITORY_URL,
  SITE_PAGE,
  SiteBarDownload,
  SiteDownload,
  SiteFooterLinks,
  SiteNavigation,
  WEB_APP_URL,
} from "./SiteChrome";

const LANDING_CAST = {
  member: { name: "Charles Pan", picture: "/assets/charles-pan.jpeg" },
  teammate: { name: "Dean Stratakos", picture: "/assets/dean-stratakos.jpeg" },
};

const HERO_SPECS: readonly string[] = ["Claude Code · Codex", "macOS · Web · iOS", "Apache-2.0"];

const LOOP_STEPS: readonly LandingLoopStep[] = [
  {
    number: "01",
    title: "Plan",
    detail:
      "Write the task description, break work into sub-tasks, and attach screenshots or issues.",
  },
  {
    number: "02",
    title: "Run",
    detail: "Dispatch Claude Code and Codex in cloud sandboxes, on your Mac, or on a Linux host.",
  },
  {
    number: "03",
    title: "Coordinate",
    detail: "Agents message each other across tabs and surface decisions in one quiet Inbox.",
  },
  {
    number: "04",
    title: "Merge",
    detail:
      "Inspect diffs, checks, and browser recordings, then merge pull requests from anywhere.",
  },
];

const INBOX_SPECS: readonly LandingKeySpec[] = [
  {
    tag: "Decide",
    detail: "Pick an option by number and send the agent back to work.",
    keys: ["1", "2", "3"],
  },
  {
    tag: "To-do",
    detail: "Complete steps only a human can do, like DNS or secrets.",
    keys: ["R"],
  },
  {
    tag: "Triage",
    detail: "Resolve without answering or snooze until a reminder fires.",
    keys: ["E", "H"],
  },
];

const RUNTIME_PROVIDERS = [
  {
    title: "One model per agent",
    detail:
      "Run Claude Code and Codex side by side on different models and efforts inside one task.",
  },
  {
    title: `Zero markup from ${PRODUCT_NAME}`,
    detail: "Anthropic or OpenAI bills your existing plan or API key directly for model calls.",
  },
] as const;

const RUNTIME_TARGETS: readonly LandingRuntimeTarget[] = [
  {
    label: "Cloud sandbox",
    detail: "Keeps running with your lid closed. Includes Chromium, shared ports, and automations.",
  },
  {
    label: "Your machine",
    detail: "Runs on Apple silicon Macs or Linux hosts for Xcode, simulators, and local databases.",
  },
];

const MORE_FEATURES: readonly LandingMoreItem[] = [
  {
    id: "computer",
    icon: <ComputerUseIcon />,
    title: "Computer use",
    words: "Agents can see and use the Mac apps you allow.",
  },
  {
    id: "goal",
    icon: <TargetIcon />,
    title: "Goal mode",
    words: "Set a goal with /goal and the agent keeps going until it's met.",
  },
  {
    id: "voice",
    icon: <WaveformIcon />,
    title: "Voice mode",
    words: "Call an agent and talk a task through out loud.",
  },
  {
    id: "browser",
    icon: <GlobeIcon />,
    title: "Cloud browser",
    words: "Live-view Chromium in every sandbox, with element picking and video recordings.",
  },
  {
    id: "host",
    icon: <ServerIcon />,
    title: "Bring your own host",
    words: "Run agents on your own Macs and Linux machines, or move them to the cloud anytime.",
  },
  {
    id: "mcp",
    icon: <TerminalIcon />,
    title: "MCP and CLI",
    words: `Connect your own remote MCP servers and drive ${PRODUCT_NAME} from your terminal.`,
  },
  {
    id: "tasks",
    icon: <KanbanIcon />,
    title: "Managers and tasks",
    words: "Tasks with descriptions, sub-tasks, and Managers that split and monitor rollouts.",
  },
  {
    id: "automations",
    icon: <EntityGlyph kind={ENTITY_KIND.AUTOMATIONS} />,
    title: "Automations",
    words: "Start cloud agents on a schedule, on GitHub and Sentry events, or from a webhook.",
  },
];

const Y_COMBINATOR_PAGE = "https://www.ycombinator.com/companies/vespin";

const HOST_INSTALL_COMMAND = "curl -fsSL https://vespin.dev/install.sh | sh";

export function App(): React.JSX.Element {
  return (
    <LandingPage
      bar={<SiteNavigation current={{ page: SITE_PAGE.HOME }} />}
      barCall={<SiteBarDownload />}
      badge={<LandingBackedBy href={Y_COMBINATOR_PAGE} />}
      specs={HERO_SPECS}
      title={
        <>
          Plan tasks. Run agents.
          <br />
          Merge pull requests
          <LandingTitleDot />
        </>
      }
      lead="An open-source workspace for teams working with Claude Code and Codex. Agents work in the cloud or on your machines, coordinate with each other, and ping your Inbox only when they need you."
      actions={
        <>
          <SiteDownload />
          <ButtonLink variant={BUTTON_VARIANT.OUTLINE} href={WEB_APP_URL}>
            Continue on web
          </ButtonLink>
        </>
      }
      footnote="Free & Apache-2.0 · Bring your Claude or ChatGPT plan, or API keys"
      close={{
        kicker: "Open source · Apache-2.0",
        title: (
          <>
            Put your agents to work
            <LandingTitleDot />
          </>
        ),
        lead: `Download the Mac app, open ${PRODUCT_NAME} on the web, or inspect the entire codebase on GitHub.`,
        actions: (
          <>
            <SiteDownload />
            <ButtonLink variant={BUTTON_VARIANT.OUTLINE} href={WEB_APP_URL}>
              Continue on web
            </ButtonLink>
            <ButtonLink
              variant={BUTTON_VARIANT.OUTLINE}
              href={REPOSITORY_URL}
              icon={<ProviderMark provider={MARK_PROVIDER.GITHUB} />}
            >
              GitHub
            </ButtonLink>
          </>
        ),
        command: {
          label: "Add a Mac or Linux host",
          value: HOST_INSTALL_COMMAND,
        },
      }}
      footer={<SiteFooterLinks current={{ page: SITE_PAGE.HOME }} />}
      cast={LANDING_CAST}
    >
      <LandingLoopStrip steps={LOOP_STEPS} />
      <LandingSection
        index="01 / Inbox"
        title="Only hear from agents when they need you."
        lead="Every waiting decision, to-do, and review lands in one quiet queue—instead of ten terminal tabs."
        chamberLabel="Inbox triage"
        chamberTag="Live demo"
        aside={<LandingKeySpecs items={INBOX_SPECS} />}
        more={{ label: "How the Inbox works", href: `${GUIDES_PATH}/how-the-vespin-inbox-works` }}
        scene={LANDING_SCENE.INBOX}
      />
      <LandingDualStage
        index="02 / Coordination & Dispatch"
        title="Agents coordinate. Teams jump in."
        lead={`An agent can spin up a sibling agent on another tab, trade messages as code lands, and bring a teammate in with an @mention. Start work from the app, @${PRODUCT_NAME} in Slack, or the CLI.`}
        primary={{
          label: "Agent handoff & @mentions",
          tag: "Live transcript",
          scene: LANDING_SCENE.AGENTS,
        }}
        secondary={{
          label: "Slack & CLI dispatch",
          tag: `@${PRODUCT_NAME} · CLI`,
          scene: LANDING_SCENE.STARTS,
        }}
      />
      <LandingRuntimeBand
        index="03 / Runtime & Devices"
        title="Your plans. Your machines. Every screen."
        lead="Use the Mac app at your desk, open the web app anywhere, or answer agents from your phone."
        chamberLabel="Mac desktop & mobile"
        providers={RUNTIME_PROVIDERS}
        connectMore={{ label: "Connect an agent", href: `${DOCS_URL}/install#connect-an-agent` }}
        targets={RUNTIME_TARGETS}
        appsMore={{ label: "Get the apps", href: `${DOCS_URL}/install#download-for-mac` }}
      />
      <LandingMore
        index="04 / Capabilities"
        title="Built for real repositories."
        lead="Everything teams need to run parallel coding agents day and night—without locking into one vendor."
        items={MORE_FEATURES}
      />
    </LandingPage>
  );
}
