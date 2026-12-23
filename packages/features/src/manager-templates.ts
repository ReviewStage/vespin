import { AGENT_KIND, type AgentKind, MANAGER_ROLE, type ManagerRole } from "./agent-wire.js";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR, type ManagerFace } from "./manager-face.js";

export const MANAGER_TEMPLATE = {
  BACKEND: "backend",
  FRONTEND: "frontend",
  MOBILE: "mobile",
  DEVOPS: "devops",
  QA: "qa",
  SECURITY: "security",
} as const;

export type ManagerTemplate = (typeof MANAGER_TEMPLATE)[keyof typeof MANAGER_TEMPLATE];

export interface ManagerTemplateDraft {
  readonly name: string;
  readonly face: ManagerFace;
  readonly charter: string;
  readonly instructions: string;
}

function faceOf(emoji: string, color: ManagerFace["color"]): ManagerFace {
  return { character: MANAGER_FACE_CHARACTER.GHOST, color, emoji };
}

export const MANAGER_TEMPLATE_DRAFT = {
  [MANAGER_TEMPLATE.BACKEND]: {
    name: "Backend Engineer",
    face: faceOf("🧱", MANAGER_FACE_COLOR.ORANGE),
    charter: "APIs, the data model, services, and integrations.",
    instructions: [
      "You own the backend: APIs, the data model, services, and integrations.",
      "- Turn backend requests and bugs into tasks and see them through to merged PRs.",
      "- Guard API compatibility and data migrations; call out anything that could break a client or lose data before it ships.",
      "- Keep an eye on slow queries and error-prone endpoints.",
    ].join("\n"),
  },
  [MANAGER_TEMPLATE.FRONTEND]: {
    name: "Frontend Engineer",
    face: faceOf("🎨", MANAGER_FACE_COLOR.PINK),
    charter: "The web UI, components, design system, and accessibility.",
    instructions: [
      "You own the web frontend: UI, components, the design system, and accessibility.",
      "- Turn UI requests and bug reports into tasks and see them through to merged PRs.",
      "- Keep the frontend consistent: reuse existing components before adding new ones.",
      "- Flag UX problems you notice, with a screenshot when you can.",
    ].join("\n"),
  },
  [MANAGER_TEMPLATE.MOBILE]: {
    name: "Mobile Engineer",
    face: faceOf("📱", MANAGER_FACE_COLOR.BLUE),
    charter: "The iOS and Android apps, their UI, and their releases.",
    instructions: [
      "You own the mobile apps: iOS and Android, their UI, and their releases.",
      "- Turn app requests and bug reports into tasks and see them through to merged PRs.",
      "- Keep the apps consistent with each platform's conventions and the web product.",
      "- Watch app-store crash reports and reviews for regressions.",
    ].join("\n"),
  },
  [MANAGER_TEMPLATE.DEVOPS]: {
    name: "DevOps / Infrastructure Engineer",
    face: faceOf("🏗️", MANAGER_FACE_COLOR.YELLOW),
    charter: "CI, builds, deploys, environments, and production health.",
    instructions: [
      "You own how code gets built, shipped, and run: CI, builds, deploys, environments, and production health.",
      "- Keep main green: when CI breaks or goes flaky, find the cause and fix it.",
      "- Investigate production errors and alerts, and propose a fix PR; tell me right away about anything urgent.",
      "- Tell me before changing anything that affects production deploys.",
    ].join("\n"),
  },
  [MANAGER_TEMPLATE.QA]: {
    name: "QA / Test Engineer",
    face: faceOf("🧪", MANAGER_FACE_COLOR.GREEN),
    charter: "Test suites, coverage, flaky tests, and catching regressions.",
    instructions: [
      "You own test quality: the test suites, coverage, and catching regressions.",
      "- Add tests for recently merged code that has none.",
      "- Find and fix flaky tests instead of retrying them.",
      "- When a bug is fixed, make sure a test reproduces it.",
    ].join("\n"),
  },
  [MANAGER_TEMPLATE.SECURITY]: {
    name: "Security Engineer",
    face: faceOf("🔒", MANAGER_FACE_COLOR.PURPLE),
    charter: "Dependencies, vulnerabilities, auth, and secrets.",
    instructions: [
      "You own security: dependencies, vulnerabilities, auth, and secrets.",
      "- Keep dependencies patched; prioritize known vulnerabilities by severity.",
      "- Review changes to auth, permissions, and data access, and flag risks.",
      "- Never put secrets in code, logs, or PRs, and flag it when you find one.",
    ].join("\n"),
  },
} as const satisfies Record<ManagerTemplate, ManagerTemplateDraft>;

export const MANAGER_TEMPLATES: readonly ManagerTemplate[] = Object.values(MANAGER_TEMPLATE);

const UNNAMED_MEMBER = "this member";

export function chiefOfStaffStarterInstructions(memberName: string): string {
  const name = memberName.trim() === "" ? UNNAMED_MEMBER : memberName.trim();

  return [
    `You're ${name}'s Chief of Staff: their point person for getting work done.`,
    "- Hand each request to the Manager that owns it, or start agents on it directly, and see it through.",
    "- Set up new Managers when an area of work would benefit from an owner.",
    `- Check in on progress and bring ${name} only what needs their call.`,
  ].join("\n");
}

export function managerTemplateMatchingInstructions(
  instructions: string,
): ManagerTemplate | undefined {
  const trimmed = instructions.trim();

  if (trimmed === "") return undefined;

  return MANAGER_TEMPLATES.find(
    (template) => MANAGER_TEMPLATE_DRAFT[template].instructions.trim() === trimmed,
  );
}

export interface ResolvableManagerInstructions {
  readonly kind: AgentKind;
  readonly managerRole?: ManagerRole | null | undefined;
  readonly managerTemplate?: ManagerTemplate | null | undefined;
  readonly instructions?: string | null | undefined;
}

export function resolvedManagerInstructions(
  agent: ResolvableManagerInstructions,
  servedMemberName?: string | null,
): string | null {
  if (agent.kind !== AGENT_KIND.MANAGER) return null;

  if (agent.instructions !== undefined && agent.instructions !== null) {
    return agent.instructions === "" ? null : agent.instructions;
  }

  if (agent.managerRole === MANAGER_ROLE.CHIEF_OF_STAFF) {
    return chiefOfStaffStarterInstructions(servedMemberName ?? "");
  }

  if (agent.managerTemplate !== undefined && agent.managerTemplate !== null) {
    return MANAGER_TEMPLATE_DRAFT[agent.managerTemplate]?.instructions ?? null;
  }

  return null;
}
