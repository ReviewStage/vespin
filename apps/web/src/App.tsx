import { REPOSITORY_URL } from "@repo/features/desktop-download";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  ANNOUNCE,
  Announcer,
  ArrowUpRightIcon,
  BUTTON_VARIANT,
  Button,
  ButtonLink,
  HarnessMark,
  InboxIcon,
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
  SiteBarDownload,
  SiteDownload,
  SiteFooterLinks,
  SiteNavigation,
  WEB_APP_URL,
} from "./SiteChrome";
import "./parallel.css";

const AGENT_NAMES = {
  [MODEL_PROVIDER.ANTHROPIC]: "Claude Code",
  [MODEL_PROVIDER.OPENAI]: "Codex",
  [MODEL_PROVIDER.CURSOR]: "Cursor",
  [MODEL_PROVIDER.GOOGLE]: "Gemini",
} as const;

const BRIEFS = [
  {
    name: "Search",
    tasks: {
      [MODEL_PROVIDER.ANTHROPIC]: "Build the search palette and keyboard shortcuts.",
      [MODEL_PROVIDER.OPENAI]: "Index project titles and descriptions.",
      [MODEL_PROVIDER.CURSOR]: "Limit results to projects the user can access.",
      [MODEL_PROVIDER.GOOGLE]: "Test ranking with typos and partial matches.",
    },
    owner: MODEL_PROVIDER.OPENAI,
    question: "Should search include archived projects?",
    choices: [
      { label: "Only active", result: "Index only active project titles and descriptions." },
      {
        label: "Include archived",
        result: "Index active and archived projects with status labels.",
      },
    ],
  },
  {
    name: "Checkout",
    tasks: {
      [MODEL_PROVIDER.ANTHROPIC]: "Reproduce a duplicate charge on a slow connection.",
      [MODEL_PROVIDER.OPENAI]: "Make payment retries reuse the same order.",
      [MODEL_PROVIDER.CURSOR]: "Disable the pay button while a charge is pending.",
      [MODEL_PROVIDER.GOOGLE]: "Test a timeout after the payment succeeds.",
    },
    owner: MODEL_PROVIDER.CURSOR,
    question: "Where should customers land after a successful retry?",
    choices: [
      { label: "Receipt", result: "Lock the pay button and open the receipt on success." },
      { label: "Order history", result: "Lock the pay button and show the paid order in history." },
    ],
  },
  {
    name: "Invites",
    tasks: {
      [MODEL_PROVIDER.ANTHROPIC]: "Build an invite form that accepts multiple emails.",
      [MODEL_PROVIDER.OPENAI]: "Create single-use links that expire in a week.",
      [MODEL_PROVIDER.CURSOR]: "Add a pending invites list to team settings.",
      [MODEL_PROVIDER.GOOGLE]: "Test revoked links and expired invitations.",
    },
    owner: MODEL_PROVIDER.OPENAI,
    question: "Who can invite new teammates?",
    choices: [
      { label: "Admins", result: "Allow only admins to create single-use invite links." },
      { label: "All members", result: "Allow all members to create single-use invite links." },
    ],
  },
] as const;

function AssignmentBoard({ brief }: { brief: (typeof BRIEFS)[number] }): React.JSX.Element {
  const [answer, setAnswer] = useState<string>();
  const taskId = useId();
  useAnnounce(ANNOUNCE.POLITE, answer ? `${AGENT_NAMES[brief.owner]} updated. ${answer}` : "");

  return (
    <>
      <ul className="parallel-lanes">
        {Object.values(MODEL_PROVIDER).map((provider) => (
          <li key={provider}>
            <strong>
              <HarnessMark provider={provider} />
              {AGENT_NAMES[provider]}
            </strong>
            <p id={provider === brief.owner ? taskId : undefined}>
              {provider === brief.owner && answer ? <em>{answer}</em> : brief.tasks[provider]}
            </p>
          </li>
        ))}
      </ul>
      <div className="parallel-inbox">
        <div>
          <span className="parallel-label">
            <InboxIcon /> Inbox
          </span>
          <p>{brief.question}</p>
        </div>
        <div className="parallel-actions">
          {brief.choices.map(({ label, result }) => (
            <Button
              key={label}
              aria-controls={taskId}
              pressed={answer === result}
              variant={answer === result ? BUTTON_VARIANT.PRIMARY : BUTTON_VARIANT.OUTLINE}
              onClick={() => setAnswer(result)}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>
    </>
  );
}

function TaskDemo(): React.JSX.Element {
  const [brief, setBrief] = useState<(typeof BRIEFS)[number]>(BRIEFS[0]);
  const boardId = useId();
  useAnnounce(ANNOUNCE.POLITE, brief.question);

  return (
    <section className="parallel-demo" aria-label="Example workflow">
      <div className="parallel-picker">
        <Text as={TEXT_ELEMENT.H2} variant={TEXT_VARIANT.INHERIT}>
          See how work splits
        </Text>
        <div className="parallel-actions">
          {BRIEFS.map((option) => (
            <Button
              key={option.name}
              aria-controls={boardId}
              pressed={brief === option}
              variant={brief === option ? BUTTON_VARIANT.PRIMARY : BUTTON_VARIANT.QUIET}
              onClick={() => setBrief(option)}
            >
              {option.name}
            </Button>
          ))}
        </div>
      </div>
      <div id={boardId}>
        <AssignmentBoard key={brief.name} brief={brief} />
      </div>
    </section>
  );
}

export function App(): React.JSX.Element {
  return (
    <div className="parallel">
      <Announcer />
      <header>
        <SiteNavigation current={{ page: SITE_PAGE.HOME }} />
        <div className="parallel-download">
          <SiteBarDownload />
        </div>
      </header>
      <main>
        <section className="parallel-hero">
          <div>
            <TextLink href={REPOSITORY_URL}>
              <span className="parallel-label parallel-source">
                Open source on GitHub <ArrowUpRightIcon />
              </span>
            </TextLink>
            <Text as={TEXT_ELEMENT.H1} variant={TEXT_VARIANT.INHERIT}>
              Coding agents
              <br />
              in parallel<span>.</span>
            </Text>
            <p>
              Give your Chief of Staff a task. {PRODUCT_NAME} coordinates your coding agents and
              brings their questions and pull requests to one Inbox.
            </p>
            <div className="parallel-actions">
              <SiteDownload />
              <ButtonLink
                href={WEB_APP_URL}
                variant={BUTTON_VARIANT.OUTLINE}
                endIcon={<ArrowUpRightIcon />}
              >
                Continue on web
              </ButtonLink>
            </div>
          </div>
          <div className="parallel-art">
            <img
              src="/assets/parallel-stack.webp"
              alt=""
              width="1254"
              height="1254"
              fetchPriority="high"
            />
          </div>
        </section>
        <TaskDemo />
        <section className="parallel-details">
          <Text as={TEXT_ELEMENT.H2} variant={TEXT_VARIANT.INHERIT}>
            Your team.
            <br />
            Your setup<span>.</span>
          </Text>
          <dl>
            <div>
              <dt>Start where you work</dt>
              <dd>
                Send a Slack thread, use the CLI, or open {PRODUCT_NAME}. Your Chief of Staff breaks
                the request into tasks.
              </dd>
            </div>
            <div>
              <dt>Give each area a Manager</dt>
              <dd>
                Managers remember how your team works, from naming branches to testing migrations.
                They pass that context to agents on each task.
              </dd>
            </div>
            <div>
              <dt>Choose where agents run</dt>
              <dd>
                Use cloud sandboxes, your Mac, or a Linux host. Connect your existing subscriptions
                or API keys.
              </dd>
            </div>
          </dl>
        </section>
        <section className="parallel-close">
          <Text as={TEXT_ELEMENT.H2} variant={TEXT_VARIANT.INHERIT}>
            Start your first task<span>.</span>
          </Text>
          <div className="parallel-actions">
            <SiteDownload />
            <ButtonLink
              href={REPOSITORY_URL}
              variant={BUTTON_VARIANT.OUTLINE}
              icon={<ProviderMark provider={MARK_PROVIDER.GITHUB} />}
            >
              GitHub
            </ButtonLink>
          </div>
        </section>
      </main>
      <footer>
        <TextLink href="https://www.ycombinator.com/companies/vespin">
          Backed by Y Combinator
        </TextLink>
        <SiteFooterLinks current={{ page: SITE_PAGE.HOME }} />
      </footer>
    </div>
  );
}
