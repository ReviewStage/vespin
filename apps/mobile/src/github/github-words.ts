import { loadingWords, readFailedWords } from "@repo/features/words";

export const GITHUB_WORDS = {
  NAME: "GitHub",
  APP: "GitHub App",
  INSTALL: "Install on GitHub",
  ADD: "Add repositories",
  CONNECT: "Connect",
  MANAGE: "Manage on GitHub",
  REPOSITORIES: "Repositories",
  EDIT: "Edit repositories",
  OPENING: "Opening GitHub",
  READING: loadingWords("the repositories"),
  READ_FAILED: readFailedWords("the repositories"),
} as const;
