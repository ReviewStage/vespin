import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const ROOT_BUDGET = 2500;
const NESTED_BUDGET = 4500;

const AGENT_DOC =
  /^(?:AGENTS|REVIEW)\.md$|\/AGENTS\.md$|^(?:packages|apps\/web\/server)\/(?:.*\/)?README\.md$|^packages\/service\/docs\//u;

const FILE_NAME =
  /^[\w@.()-]+(?:\/[\w@.()-]+)*\.(?:css|html|json|md|mjs|sh|swift|ts|tsx|yaml|yml)$/u;

const LINK = /\]\((?!https?:|mailto:|#)([^)#\s]+)(?:#[^)]*)?\)/gu;

const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
  encoding: "utf8",
  maxBuffer: 2 ** 28,
})
  .split("\n")
  .filter((file) => file.length > 0 && existsSync(file));

const tracked = new Set(files);
const names = new Set(files.map((file) => path.posix.basename(file)));
const rules = new Set(Object.keys(JSON.parse(readFileSync(".oxlintrc.json", "utf8")).rules));

function stands(doc, name) {
  if (name.startsWith("node_modules/")) return true;

  if (!name.includes("/")) return names.has(name);

  return (
    tracked.has(name) ||
    tracked.has(path.posix.join(path.posix.dirname(doc), name)) ||
    files.some((file) => file.endsWith(`/${name}`))
  );
}

const problems = [];

for (const doc of files.filter((file) => AGENT_DOC.test(file))) {
  const text = readFileSync(doc, "utf8");

  if (path.posix.basename(doc) === "AGENTS.md") {
    const claude = path.posix.join(path.posix.dirname(doc), "CLAUDE.md");

    if (!tracked.has(claude)) {
      problems.push(`${doc} has no ${claude} beside it, so Claude never loads it. Link one to it`);
    }

    const budget = doc === "AGENTS.md" ? ROOT_BUDGET : NESTED_BUDGET;
    const bytes = Buffer.byteLength(text);

    if (bytes > budget) {
      problems.push(
        `${doc} is ${bytes} bytes, over its ${budget}: every agent that loads it pays for it on every turn. Hold the rule in a lint, a type, or a test, or cut a line for the one you add`,
      );
    }
  }

  for (const [, quoted] of text.matchAll(/`([^`\n]+)`/gu)) {
    const name = quoted.replace(/^\.\//u, "");

    if (/^vespin\/[a-z-]+$/u.test(name) && !rules.has(name)) {
      problems.push(`${doc} names the lint rule ${name}, which .oxlintrc.json does not hold`);
    }

    if (FILE_NAME.test(name) && !stands(doc, name)) {
      problems.push(`${doc} names ${name}, which is not in the repository`);
    }
  }

  for (const [, target] of text.matchAll(LINK)) {
    if (!existsSync(path.posix.join(path.posix.dirname(doc), target))) {
      problems.push(`${doc} links to ${target}, which is not in the repository`);
    }
  }
}

if (problems.length > 0) {
  process.stderr.write(`${problems.map((problem) => `error: ${problem}`).join("\n")}\n`);
  process.exitCode = 1;
}
