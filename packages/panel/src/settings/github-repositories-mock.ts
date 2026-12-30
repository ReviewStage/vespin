import {
  GITHUB_ACCESS,
  GITHUB_REPOSITORY_SELECTION,
} from "@repo/features/github-repositories-wire";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { useSyncExternalStore } from "react";

const AT_LOAD = new URLSearchParams(globalThis.location?.search ?? "");
const params = () => AT_LOAD;
export const mockDesign = () => params().get("mock") ?? undefined;
export const mockData = () => params().get("repos") ?? undefined;

const DAY = 86_400_000;
const AT = Date.parse("2026-10-06T11:00:00Z");

function repo(fullName: string, at: number, open = false, token = false) {
  const [owner = "", name = ""] = fullName.split("/");

  return {
    owner,
    name,
    fullName,
    defaultBranch: "main",
    private: !open,
    updatedAt: AT - at * DAY,
    ...(token && { access: GITHUB_ACCESS.TOKEN }),
  };
}

const list = (owner: string, words: string, open = false, token = false) =>
  words.split(" ").map((name, at) => repo(`${owner}/${name}`, at, open, token));

const FEW = {
  installs: ["stageinc"],
  on: [...list("stageinc", "vespin web api"), repo("stageinc/handbook", 5, true)],
  off: list("stageinc", "docs infra release-notes"),
  held: [
    { name: "stageinc/brand-assets", by: "Charles Pan", mine: false },
    { name: "charleslpan/stage-scripts", by: "Charles Pan", mine: false },
    { name: "dastratakos/dotfiles", by: "Dean Stratakos", mine: true },
    { name: "dastratakos/recipes", by: "Dean Stratakos", mine: true },
  ],
  addable: [
    repo("dastratakos/dotfiles", 1, true, true),
    repo("dastratakos/recipes", 2, false, true),
    repo("dastratakos/notes", 3, false, true),
    repo("dastratakos/garden", 4, true, true),
  ],
};

const MANY = {
  installs: ["stageinc", "stage-labs", "stage-oss", "northwind-eng", "acme-studio"],
  on: [
    ...list(
      "stageinc",
      "vespin web api handbook billing search gateway mobile-shell design-tokens analytics email-templates importer status-page scheduler sandbox-images",
    ),
    ...list("stage-labs", "prompt-bench voice-lab canvas-spike eval-runner"),
    ...list("stage-oss", "cli action-setup sdk-js sdk-python examples", true),
    ...list("northwind-eng", "storefront orders warehouse pricing returns"),
    ...list("acme-studio", "site portal"),
  ],
  off: [
    ...list(
      "stageinc",
      "docs infra release-notes legacy-admin old-landing data-exports load-tests",
    ),
    ...list("stage-labs", "sketches notebook"),
    ...list("stage-oss", "homebrew-tap awesome-stage", true),
    ...list("northwind-eng", "archive terraform"),
    ...list("acme-studio", "brand press-kit"),
  ],
  held: [
    ...FEW.held,
    { name: "openfront/router", by: "Dean Stratakos", mine: true },
    { name: "openfront/docs", by: "Charles Pan", mine: false },
  ],
  addable: [
    ...FEW.addable,
    ...list("dastratakos", "advent-2026 keyboard-layout trip-planner", false, true),
    ...list("openfront", "router website", true, true),
  ],
};

export function mockWorkspace() {
  const which = mockData();

  if (which === undefined) return undefined;
  const from = which === "many" ? MANY : FEW;
  const manages = which !== "member";

  return {
    workspace: {
      role: manages ? WORKSPACE_ROLE.OWNER : WORKSPACE_ROLE.MEMBER,
      github: { login: "stageinc", active: true },
      githubInstallations: from.installs.map((login, at) => ({
        installationId: at + 1,
        login,
        active: true,
      })),
    },
    lists: {
      installed: true,
      repositories: from.on,
      unchecked: from.off,
      addable: from.addable,
      installations: from.installs.map((login, at) => ({
        installationId: at + 1,
        login,
        repositorySelection: GITHUB_REPOSITORY_SELECTION.SELECTED,
      })),
      installationUrl: "https://github.com/apps/vespin-agent/installations/new",
    },
    held: from.held.map((one) => ({
      fullName: one.name,
      addedBy: one.by,
      addedAt: AT,
      removable: manages || one.mine,
    })),
  };
}

let opened = false;
const heard = new Set<() => void>();

export function openMockPage(open: boolean): void {
  opened = open;

  for (const each of heard) each();
}

export function useMockPageOpen(): boolean {
  return useSyncExternalStore(
    (hear) => {
      heard.add(hear);

      return () => heard.delete(hear);
    },
    () => opened,
  );
}
