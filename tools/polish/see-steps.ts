import { STEP, type Step } from "./scenes.ts";

interface WithinScope {
  readonly role: string;
  readonly name?: string;
}

interface ParsedTarget {
  readonly role: string;
  readonly name: string;
  readonly exact?: true;
  readonly within?: WithinScope;
}

const EXACT_NAME = /^"(.+)"$/u;

function parseWithin(raw: string): WithinScope {
  const trimmed = raw.trim();
  const separator = trimmed.indexOf(":");

  if (separator === -1) {
    if (trimmed === "") throw new Error("Empty `within` scope in step");

    return { role: trimmed };
  }

  const role = trimmed.slice(0, separator).trim();
  const name = trimmed.slice(separator + 1).trim();

  if (role === "" || name === "") {
    throw new Error(`Invalid \`within\` scope "${raw}": expected role or role:name`);
  }

  return { role, name };
}

function parseTarget(raw: string): ParsedTarget {
  const withinIndex = raw.lastIndexOf(" within ");
  const targetPart = withinIndex === -1 ? raw.trim() : raw.slice(0, withinIndex).trim();
  const withinPart = withinIndex === -1 ? undefined : raw.slice(withinIndex + " within ".length);
  const separator = targetPart.indexOf(":");

  if (separator === -1) {
    throw new Error(`Invalid target "${raw}": expected <role>:<name>`);
  }

  const role = targetPart.slice(0, separator).trim();
  const name = targetPart.slice(separator + 1).trim();

  if (role === "" || name === "") {
    throw new Error(`Invalid target "${raw}": expected <role>:<name>`);
  }

  const exactName = EXACT_NAME.exec(name)?.[1];

  return {
    role,
    ...(exactName === undefined ? { name } : { name: exactName, exact: true }),
    ...(withinPart === undefined ? undefined : { within: parseWithin(withinPart) }),
  };
}

export function parseStep(raw: string): Step {
  const trimmed = raw.trim();
  const space = trimmed.indexOf(" ");

  if (space === -1) {
    throw new Error(
      `Invalid step "${raw}": expected "<action> <argument>" (click, right-click, hover, press, type, wait-for-text, scroll)`,
    );
  }

  const action = trimmed.slice(0, space);
  const rest = trimmed.slice(space + 1).trim();

  if (rest === "") throw new Error(`Missing argument for step "${action}"`);

  switch (action) {
    case STEP.CLICK:
      return { kind: STEP.CLICK, ...parseTarget(rest) };
    case STEP.RIGHT_CLICK:
      return { kind: STEP.RIGHT_CLICK, ...parseTarget(rest) };
    case STEP.HOVER:
      return { kind: STEP.HOVER, ...parseTarget(rest) };
    case STEP.PRESS:
      return { kind: STEP.PRESS, keys: rest };
    case STEP.TYPE:
      return { kind: STEP.TYPE, text: rest };
    case STEP.WAIT_FOR_TEXT:
      return { kind: STEP.WAIT_FOR_TEXT, text: rest };
    case STEP.SCROLL: {
      const parts = rest.split(/\s+/);
      const role = parts[0];
      const by = Number(parts[1]);

      if (parts.length !== 2 || role === undefined || !Number.isFinite(by)) {
        throw new Error(`Invalid scroll step "${raw}": expected "scroll <role> <pixels>"`);
      }

      return { kind: STEP.SCROLL, role, by };
    }

    default:
      throw new Error(
        `Unknown step action "${action}": expected one of ${Object.values(STEP).join(", ")}`,
      );
  }
}
