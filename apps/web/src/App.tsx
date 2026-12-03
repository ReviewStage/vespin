import { ENTITY_KIND } from "@repo/features/entity-kind";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { EntityGlyph } from "@repo/panel/entities/entity-glyph";
import {
  BUTTON_VARIANT,
  ButtonLink,
  ComputerUseIcon,
  DocumentIcon,
  LANDING_SCENE,
  LANDING_SECTION_LAYOUT,
  LANDING_SHOT,
  LANDING_SHOT_GROUND,
  LandingBackedBy,
  LandingMore,
  type LandingMoreItem,
  LandingPage,
  LandingSection,
  type LandingShotSource,
  MARK_PROVIDER,
  MemoryIcon,
  ProviderMark,
  TerminalIcon,
  WaveformIcon,
} from "@repo/ui";
import { ServerIcon, TargetIcon } from "@repo/ui/icons";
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

/** The people the landing's mockups are drawn for: our own, their pictures served by the site. */
const LANDING_CAST = {
  member: { name: "Charles Pan", picture: "/assets/charles-pan.jpeg" },
  teammate: { name: "Dean Stratakos", picture: "/assets/dean-stratakos.jpeg" },
};

/**
 * The app's own screens and clips, each shot from the web app's fixture
 * data (an invented workspace), served from `public/landing/`.
 */
const SHOT = {
  CHIEF_OF_STAFF: {
    kind: LANDING_SHOT.PICTURE,
    src: "/landing/chief-of-staff.webp",
    width: 2880,
    height: 1800,
    label:
      "The app open on the Chief of Staff, who hands an export bug and the SSO work to two Managers and says the fix's pull request is ready",
  },
  MANAGER: {
    kind: LANDING_SHOT.PICTURE,
    src: "/landing/manager.webp",
    width: 2216,
    height: 1426,
    label:
      "A Release manager's chat: its agent's pull request is open and passing, and it waits on a teammate's review",
  },
  INBOX: {
    kind: LANDING_SHOT.PICTURE,
    src: "/landing/inbox.webp",
    width: 2216,
    height: 1426,
    label: "The Inbox, open on an agent's question with three answers to pick from",
  },
  SLACK: {
    kind: LANDING_SHOT.VIDEO,
    src: "/landing/slack.mp4",
    poster: "/landing/slack-poster.webp",
    width: 1276,
    height: 956,
    ground: LANDING_SHOT_GROUND.LIGHT,
    label: `A Slack thread where a teammate mentions @${PRODUCT_NAME}, which fixes the bug, posts the pull request with a screenshot, and adds a test when asked`,
  },
  BROWSER: {
    kind: LANDING_SHOT.VIDEO,
    src: "/landing/browser-comment.mp4",
    poster: "/landing/browser-comment-poster.webp",
    width: 1222,
    height: 936,
    ground: LANDING_SHOT_GROUND.LIGHT,
    label:
      "An agent's browser where a button is picked, a comment is typed on it, and the review is sent to the agent, which fixes the button",
  },
} as const satisfies Record<string, LandingShotSource>;

/** The app on a phone, from the same fixture data. */
const PHONE_SHOTS = [
  {
    kind: LANDING_SHOT.PICTURE,
    src: "/landing/phone-chief-of-staff.webp",
    width: 786,
    height: 1610,
    label: "The Chief of Staff's chat on a phone",
  },
  {
    kind: LANDING_SHOT.PICTURE,
    src: "/landing/phone-inbox.webp",
    width: 786,
    height: 1610,
    label: "The Inbox on a phone",
  },
] as const;

/** The features the sections leave out, which the grid under them names in passing. */
const MORE_FEATURES: readonly LandingMoreItem[] = [
  {
    id: "memory",
    icon: <MemoryIcon />,
    title: "Memory",
    words: "Agents keep your team's decisions and conventions, so every later agent knows them.",
  },
  {
    id: "descriptions",
    icon: <DocumentIcon />,
    title: "Task descriptions",
    words: "Every task has a description its agents keep current, with comments and history.",
  },
  {
    id: "automations",
    icon: <EntityGlyph kind={ENTITY_KIND.AUTOMATIONS} />,
    title: "Automations",
    words: "Start agents on a schedule, on GitHub, Sentry, and Slack events, or from a webhook.",
  },
  {
    id: "voice",
    icon: <WaveformIcon />,
    title: "Voice calls",
    words: "Call an agent and talk a task through out loud.",
  },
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
    id: "host",
    icon: <ServerIcon />,
    title: "Bring your own host",
    words: "Run agents on your own Macs and Linux machines, or in our cloud.",
  },
  {
    id: "mcp",
    icon: <TerminalIcon />,
    title: "MCP and CLI",
    words: `Drive ${PRODUCT_NAME} from your favorite harness or your terminal.`,
  },
];

/** Our page among Y Combinator's companies, which the hero's backing chip opens. */
const Y_COMBINATOR_PAGE = "https://www.ycombinator.com/companies/vespin";

/**
 * The landing: the line over the app's own Chief of Staff, then a section
 * for each part of the loop (Managers, the Inbox, Slack, the browser, the
 * models, the phone), each over a shot or clip of the real app, the rest in
 * passing, and the close. A reader with an account signs in from the bar, or
 * continues on the web beside the hero's download.
 */
export function App(): React.JSX.Element {
  return (
    <LandingPage
      bar={<SiteNavigation current={{ page: SITE_PAGE.HOME }} />}
      barCall={<SiteBarDownload />}
      badge={<LandingBackedBy href={Y_COMBINATOR_PAGE} />}
      title="Hand off the work. Merge the pull requests."
      lead="Tell your Chief of Staff what you need. Agents work in the cloud and only check in when they need you."
      actions={
        <>
          <SiteDownload />
          <ButtonLink variant={BUTTON_VARIANT.OUTLINE} href={WEB_APP_URL}>
            Continue on web
          </ButtonLink>
        </>
      }
      heroShot={SHOT.CHIEF_OF_STAFF}
      close={{
        title: `Try ${PRODUCT_NAME} today.`,
        lead: "Free to start, and open source under Apache 2.0.",
        actions: (
          <>
            <SiteDownload />
            <ButtonLink
              variant={BUTTON_VARIANT.OUTLINE}
              href={REPOSITORY_URL}
              icon={<ProviderMark provider={MARK_PROVIDER.GITHUB} />}
            >
              GitHub
            </ButtonLink>
          </>
        ),
      }}
      footer={<SiteFooterLinks current={{ page: SITE_PAGE.HOME }} />}
      cast={LANDING_CAST}
    >
      <LandingSection
        layout={LANDING_SECTION_LAYOUT.WIDE}
        title="Give every part of your work a Manager."
        lead="A Manager owns an area, like releases, triage, or docs. It starts agents, follows them through, and pulls in a teammate when it needs one."
        stage={{ shot: SHOT.MANAGER }}
      />
      <LandingSection
        layout={LANDING_SECTION_LAYOUT.WIDE}
        title="Decide in one inbox."
        lead="Agents ask only when they need you. Pick an answer, add a note, and they keep going."
        more={{ label: "Learn more", href: `${GUIDES_PATH}/how-the-vespin-inbox-works` }}
        stage={{ shot: SHOT.INBOX }}
      />
      <LandingSection
        title="Work from Slack."
        lead={`Mention @${PRODUCT_NAME} in any thread. It reads the conversation, opens the pull request, and answers follow-ups right there.`}
        more={{ label: "Set up Slack", href: `${DOCS_URL}/slack` }}
        stage={{ shot: SHOT.SLACK }}
      />
      <LandingSection
        title="Point at the bug."
        lead="Comment on anything in your agent's browser. Your notes reach it in one message, each with a crop of what you meant."
        stage={{ shot: SHOT.BROWSER }}
      />
      <LandingSection
        title="Use any model."
        lead="Run Claude Code, Codex, Gemini, or Cursor on the plans you already pay for, or bring your own API keys."
        more={{ label: "Connect an agent", href: `${DOCS_URL}/install#connect-an-agent` }}
        stage={{ scene: LANDING_SCENE.KEYS }}
      />
      <LandingSection
        title="Check in from anywhere."
        lead="Use the Mac app at your desk, and the web app on your phone."
        more={{ label: "Get the apps", href: `${DOCS_URL}/install#download-for-mac` }}
        stage={{ phones: PHONE_SHOTS }}
      />
      <LandingMore title="And much more." items={MORE_FEATURES} />
    </LandingPage>
  );
}
