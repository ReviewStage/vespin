import { REPOSITORY_URL } from "@repo/features/desktop-download";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import {
  ArrowUpRightIcon,
  BUTTON_VARIANT,
  Button,
  ButtonLink,
  HarnessMark,
  MARK_PROVIDER,
  ProviderMark,
  TextLink,
} from "@repo/ui";
import { useState } from "react";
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
      "Describe the change in Vespin, in a Slack thread, or from the CLI. Your Chief of Staff breaks it into tasks and brings in the Managers who own each area.",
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
  const [stage, setStage] = useState<(typeof RELEASE)[number]>(RELEASE[0]);
  return (
    <section className="flight-width flight-example" aria-label="Example workflow">
      <div>
        <div className="flight-switch">
          {RELEASE.map((step) => (
            <Button
              key={step.action}
              variant={step === stage ? BUTTON_VARIANT.INK : BUTTON_VARIANT.QUIET}
              pressed={step === stage}
              onClick={() => setStage(step)}
            >
              {step.action}
            </Button>
          ))}
        </div>
        <h2>{stage.title}</h2>
        <p>{stage.detail}</p>
      </div>
      <div className="flight-log" aria-live="polite">
        <h3 className="flight-label">Example task / Invoice export</h3>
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
            <h1>
              Ship with a team
              <br />
              of <em>coding agents.</em>
            </h1>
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
          <h2 className="flight-label">Works with</h2>
          {AGENTS.map(({ name, provider }) => (
            <span key={provider}>
              <HarnessMark provider={provider} />
              {name}
            </span>
          ))}
        </section>
        <ReleaseExample />
        <section className="flight-close">
          <h2>Start your first task.</h2>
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
