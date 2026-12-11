import { REPOSITORY_URL } from "@repo/features/desktop-download";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import {
  ANNOUNCE,
  Announcer,
  ArrowUpRightIcon,
  BUTTON_VARIANT,
  Button,
  ButtonLink,
  HarnessMark,
  MARK_PROVIDER,
  ProviderMark,
  TEXT_ELEMENT,
  TEXT_VARIANT,
  Text,
  TextLink,
  useAnnounce,
} from "@repo/ui";
import { useId, useState } from "react";
import {
  SITE_PAGE,
  SiteDownload,
  SiteFooterLinks,
  SiteNavigation,
  WEB_APP_URL,
} from "./SiteChrome";
import "./flight.css";

const AGENTS = [
  { name: "Claude Code", provider: MODEL_PROVIDER.ANTHROPIC },
  { name: "Codex", provider: MODEL_PROVIDER.OPENAI },
  { name: "Cursor", provider: MODEL_PROVIDER.CURSOR },
  { name: "Gemini", provider: MODEL_PROVIDER.GOOGLE },
] as const;

const RELEASE = [
  {
    action: "Plan",
    title: "Plan with your Chief of Staff.",
    detail:
      "Describe the change in the app, in a Slack thread, or from the CLI. Your Chief of Staff breaks it into tasks and brings in the Managers who own each area.",
    entries: [
      ["You", "Let customers export their invoices as a CSV."],
      [
        "Chief of Staff",
        "I’ll ask Billing to build the export and Web to add it to the invoices page.",
      ],
    ],
  },
  {
    action: "Build",
    title: "Give each area an owner.",
    detail:
      "Managers remember your conventions and coordinate coding agents across tasks. Run them in cloud sandboxes, on your Mac, or on your own Linux host.",
    entries: [
      [
        "Billing Manager → Codex",
        "Build the CSV endpoint. Check account access before reading invoices.",
      ],
      ["Web Manager → Claude Code", "Add an export action that respects the current date filter."],
    ],
  },
  {
    action: "Review",
    title: "Merge from one Inbox.",
    detail:
      "Your Inbox brings together questions and pull requests across agents. Review the changes, ask for another pass, and merge when you’re ready.",
    entries: [
      ["Codex · Pull request #214", "Export invoices as CSV and test account isolation"],
      ["Claude Code · Pull request #215", "Download invoices for the selected date range"],
    ],
  },
] as const;

function ReleaseExample(): React.JSX.Element {
  const descriptionId = useId();
  const logId = useId();
  const [stage, setStage] = useState<(typeof RELEASE)[number]>(RELEASE[0]);
  useAnnounce(ANNOUNCE.POLITE, stage.title);

  return (
    <section className="flight-width flight-example" aria-label="Example workflow">
      <div>
        <div className="flight-switch">
          {RELEASE.map((step) => (
            <Button
              key={step.action}
              variant={step === stage ? BUTTON_VARIANT.INK : BUTTON_VARIANT.QUIET}
              aria-controls={`${descriptionId} ${logId}`}
              pressed={step === stage}
              onClick={() => setStage(step)}
            >
              {step.action}
            </Button>
          ))}
        </div>
        <div id={descriptionId}>
          <Text as={TEXT_ELEMENT.H2} variant={TEXT_VARIANT.INHERIT}>
            {stage.title}
          </Text>
          <p>{stage.detail}</p>
        </div>
      </div>
      <div id={logId} className="flight-log">
        <Text as={TEXT_ELEMENT.H3} variant={TEXT_VARIANT.INHERIT}>
          Example task / Invoice export
        </Text>
        {stage.entries.map(([author, message]) => (
          <div key={author}>
            <strong>{author}</strong>
            <p>{message}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

export function App(): React.JSX.Element {
  return (
    <div className="flight">
      <Announcer />
      <div className="flight-mast">
        <header className="flight-width">
          <SiteNavigation current={{ page: SITE_PAGE.HOME }} />
        </header>
      </div>
      <main>
        <section className="flight-poster">
          <img
            src="/assets/swallow-flight.webp"
            alt=""
            fetchPriority="high"
            width="1774"
            height="887"
          />
          <div className="flight-width">
            <div className="flight-label">
              <TextLink href={REPOSITORY_URL}>
                <span className="flight-source">
                  Open source on GitHub <ArrowUpRightIcon />
                </span>
              </TextLink>
            </div>
            <Text as={TEXT_ELEMENT.H1} variant={TEXT_VARIANT.INHERIT}>
              Ship with a team
              <br />
              of <em>coding agents.</em>
            </Text>
            <p>
              Plan tasks with your Chief of Staff, run agents in parallel, and review their pull
              requests in one Inbox.
            </p>
            <div className="flight-actions">
              <SiteDownload variant={BUTTON_VARIANT.INK} />
              <ButtonLink
                href={WEB_APP_URL}
                variant={BUTTON_VARIANT.OUTLINE}
                endIcon={<ArrowUpRightIcon />}
              >
                Continue on web
              </ButtonLink>
            </div>
          </div>
        </section>
        <section className="flight-width flight-agents" aria-label="Supported coding agents">
          <Text as={TEXT_ELEMENT.H2} variant={TEXT_VARIANT.INHERIT}>
            Works with
          </Text>
          {AGENTS.map(({ name, provider }) => (
            <span key={provider}>
              <HarnessMark provider={provider} />
              {name}
            </span>
          ))}
        </section>
        <ReleaseExample />
        <section className="flight-close">
          <Text as={TEXT_ELEMENT.H2} variant={TEXT_VARIANT.INHERIT}>
            Start your first task.
          </Text>
          <div className="flight-actions">
            <SiteDownload variant={BUTTON_VARIANT.INK} />
            <ButtonLink
              href={REPOSITORY_URL}
              variant={BUTTON_VARIANT.OUTLINE}
              icon={<ProviderMark provider={MARK_PROVIDER.GITHUB} />}
            >
              View on GitHub
            </ButtonLink>
          </div>
          <TextLink href="https://www.ycombinator.com/companies/vespin">
            Backed by Y Combinator
          </TextLink>
        </section>
      </main>
      <footer className="flight-width">
        <SiteFooterLinks current={{ page: SITE_PAGE.HOME }} />
      </footer>
    </div>
  );
}
