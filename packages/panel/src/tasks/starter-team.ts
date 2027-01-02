import { MANAGER_TEMPLATE_DRAFT, type ManagerTemplate } from "@repo/features/manager-templates";

interface StarterRole {
  readonly template: ManagerTemplate;
  readonly name: string;
  readonly jobs: readonly [string, string];
}

export const STARTER_TEAM: readonly StarterRole[] = [
  {
    template: "frontend",
    name: MANAGER_TEMPLATE_DRAFT.frontend.name,
    jobs: [
      "Check the main screens for accessibility problems and fix the worst one",
      "Find duplicate components and merge one pair",
    ],
  },
  {
    template: "backend",
    name: MANAGER_TEMPLATE_DRAFT.backend.name,
    jobs: ["Find the slowest query and speed it up", "List the endpoints with no error handling"],
  },
  {
    template: "qa",
    name: MANAGER_TEMPLATE_DRAFT.qa.name,
    jobs: ["Add tests for recently merged code that has none", "Find a flaky test and fix it"],
  },
  {
    template: "devops",
    name: "DevOps Engineer",
    jobs: [
      "Find the slowest CI step and speed it up",
      "When main breaks, find the cause and fix it",
    ],
  },
  {
    template: "security",
    name: MANAGER_TEMPLATE_DRAFT.security.name,
    jobs: [
      "Patch the dependency with the most severe known vulnerability",
      "Look for secrets in the code",
    ],
  },
  {
    template: "mobile",
    name: MANAGER_TEMPLATE_DRAFT.mobile.name,
    jobs: ["Find where the iOS and Android apps behave differently", "Fix the most common crash"],
  },
];

export const STARTER_PICKS: ReadonlySet<ManagerTemplate> = new Set(["frontend", "backend"]);

export function firstJobsOf(title: string | null | undefined): readonly string[] {
  const role = STARTER_TEAM.find(
    ({ name, template }) => name === title || MANAGER_TEMPLATE_DRAFT[template].name === title,
  );

  return role?.jobs ?? [];
}
