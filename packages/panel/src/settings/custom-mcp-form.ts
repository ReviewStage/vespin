/**
 * custom-mcp-form.ts -- the Add MCP server form as Settings › Integrations' Custom servers fills it in: its words, what each field's problem is, the request it sends, and where an add's refusal is said.
 *
 * A name and an address are checked here by the wire's own rules
 * (`@repo/features/custom-mcp-wire`) before anything is sent, so the dialog
 * says what is wrong beside the field as it is typed and Save sends only a
 * request the service reads. An add the service refused says why beside the
 * field its reason is about: the name for a name already kept, the address
 * for one that could not be reached, the credential for one refused, and the
 * form's foot for the rest. An OAuth server takes a client ID, and a secret
 * beside it, only where the member registered one with its authorization
 * server themselves (Advanced client identity); left empty, the service
 * registers one on its own.
 */

import {
  CUSTOM_MCP_ADD_FAILURE,
  CUSTOM_MCP_AUTH,
  CUSTOM_MCP_BOUNDS,
  type CustomMcpAddFailure,
  type CustomMcpAddRequest,
  type CustomMcpAuth,
  customMcpAddRequestSchema,
  customMcpHeaderNameSchema,
  customMcpNameReserved,
  customMcpNameSchema,
  customMcpUrlSchema,
} from "@repo/features/custom-mcp-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { Schema } from "effect";

export const CUSTOM_MCP_WORDS = {
  SECTION: "Custom servers",
  ADD: "Add MCP server",
  NONE: "Add any remote MCP server for your agents to use, signed in with OAuth, a header such as an API key, or nothing.",
  READ_FAILED: "Your MCP servers could not be read.",
  READING: "your MCP servers",
  REMOVE: "Remove",
  NAME: "Name",
  NAME_PLACEHOLDER: "my-server",
  URL: "URL",
  URL_PLACEHOLDER: "https://example.com/mcp",
  AUTH: "Authentication",
  HEADER_NAME: "Header name",
  HEADER_VALUE: "Header value",
  ADVANCED: "Advanced client identity",
  CLIENT_ID: "Client ID",
  CLIENT_SECRET: "Client secret",
  CLIENT_HINT: "Only for a server that doesn't register clients on its own.",
  SIGN_IN: "Sign in",
  WAITING_SIGN_IN: "Waiting for you to sign in",
  EXPIRED: "Sign-in expired",
  DRAFTED: "Drafted by an agent",
  SET_UP: "Set up",
  NOT_OPENED: "Your browser could not be opened to sign in. Choose Sign in on the server's row.",
  SIGN_IN_UNANSWERED: "The sign-in could not be started. Try again.",
  SAVE: "Save",
  CONNECTING: "Connecting…",
  UNANSWERED: "The server could not be added. Try again.",
} as const;

/** The header a credential is sent in where its form names none other. */
const DEFAULT_HEADER_NAME = "Authorization";

/** How the form offers each way to sign in, in the order the menu lists them. */
export const CUSTOM_MCP_AUTH_OPTIONS = [
  { value: CUSTOM_MCP_AUTH.OAUTH, label: "OAuth" },
  { value: CUSTOM_MCP_AUTH.HEADER, label: "Header (API key)" },
  { value: CUSTOM_MCP_AUTH.NONE, label: "None" },
] as const satisfies readonly { readonly value: CustomMcpAuth; readonly label: string }[];

/** The fields of the form a problem or a refusal is said beside. */
export const CUSTOM_MCP_FIELD = {
  NAME: "name",
  URL: "url",
  AUTH: "auth",
  HEADER_NAME: "header-name",
  HEADER_VALUE: "header-value",
  CLIENT_ID: "client-id",
  /** None of them: the form as a whole, said above its foot. */
  FORM: "form",
} as const;

export type CustomMcpField = (typeof CUSTOM_MCP_FIELD)[keyof typeof CUSTOM_MCP_FIELD];

/** What the form holds as it is filled in. */
export interface CustomMcpForm {
  readonly name: string;
  readonly url: string;
  readonly auth: CustomMcpAuth;
  readonly headerName: string;
  readonly headerValue: string;
  /** The OAuth client the member registered themselves, where they did; empty lets the service register one. */
  readonly clientId: string;
  readonly clientSecret: string;
}

const EMPTY_CUSTOM_MCP_FORM: CustomMcpForm = {
  name: "",
  url: "",
  auth: CUSTOM_MCP_AUTH.OAUTH,
  headerName: DEFAULT_HEADER_NAME,
  headerValue: "",
  clientId: "",
  clientSecret: "",
};

/** Why an add was refused and the field it is said beside. */
export interface CustomMcpRefusal {
  readonly field: CustomMcpField;
  readonly words: string;
}

const PROBLEM = {
  NAME: `Use lowercase letters, digits, and hyphens, starting with a letter, up to ${CUSTOM_MCP_BOUNDS.MAX_NAME_CHARS} characters.`,
  NAME_RESERVED: "A built-in integration already uses this name.",
  URL: "Use an https:// address with no username or password in it.",
  HEADER_NAME: "Use a header name such as Authorization or X-API-Key.",
} as const;

const isName = Schema.is(customMcpNameSchema);

const isUrl = Schema.is(customMcpUrlSchema);

const isHeaderName = Schema.is(customMcpHeaderNameSchema);

const isAddRequest = Schema.is(customMcpAddRequestSchema);

/** What is wrong with the name, where it is typed and wrong; nothing for an empty one, which Save waits on instead. */
export function nameProblem(name: string): string | undefined {
  if (name === "" || isName(name)) return undefined;

  return customMcpNameReserved(name) ? PROBLEM.NAME_RESERVED : PROBLEM.NAME;
}

/** What is wrong with the address, where it is typed and wrong. */
export function urlProblem(url: string): string | undefined {
  const typed = url.trim();

  return typed === "" || isUrl(typed) ? undefined : PROBLEM.URL;
}

/** What is wrong with the header's name, where a header is sent and its name is wrong. */
export function headerNameProblem(form: CustomMcpForm): string | undefined {
  if (form.auth !== CUSTOM_MCP_AUTH.HEADER || isHeaderName(form.headerName.trim())) {
    return undefined;
  }

  return PROBLEM.HEADER_NAME;
}

/** The request Save sends, where every field is filled in by the rules; none holds Save back. */
export function customMcpAddRequest(form: CustomMcpForm): CustomMcpAddRequest | undefined {
  const base = { name: form.name, url: form.url.trim() };

  const request = requestOf(form, base);

  return isAddRequest(request) ? request : undefined;
}

/** The request each way to sign in sends, before the wire's rules check it. */
function requestOf(
  form: CustomMcpForm,
  base: { readonly name: string; readonly url: string },
): CustomMcpAddRequest {
  switch (form.auth) {
    case CUSTOM_MCP_AUTH.HEADER:
      return {
        ...base,
        auth: CUSTOM_MCP_AUTH.HEADER,
        headerName: form.headerName.trim(),
        headerValue: form.headerValue,
      };
    case CUSTOM_MCP_AUTH.OAUTH:
      return { ...base, auth: CUSTOM_MCP_AUTH.OAUTH, ...clientOf(form) };
    case CUSTOM_MCP_AUTH.NONE:
      return { ...base, auth: CUSTOM_MCP_AUTH.NONE };
  }
}

/** The OAuth client the form names, where its ID is filled in; none lets the service register one. */
function clientOf(form: CustomMcpForm) {
  const id = form.clientId.trim();
  const secret = form.clientSecret;

  if (id === "") return undefined;

  return { client: secret === "" ? { id } : { id, secret } };
}

/** Why the service saved nothing, beside the field it is about, as the form signed in. */
export function addRefusal(reason: CustomMcpAddFailure, auth: CustomMcpAuth): CustomMcpRefusal {
  switch (reason) {
    case CUSTOM_MCP_ADD_FAILURE.NAME_TAKEN:
      return { field: CUSTOM_MCP_FIELD.NAME, words: "You already have a server with this name." };
    case CUSTOM_MCP_ADD_FAILURE.BLOCKED_ADDRESS:
      return {
        field: CUSTOM_MCP_FIELD.URL,
        words: `This address is on a private network, which ${PRODUCT_NAME} never connects to.`,
      };
    case CUSTOM_MCP_ADD_FAILURE.UNREACHABLE:
      return {
        field: CUSTOM_MCP_FIELD.URL,
        words: "The server didn't answer. Check the URL and try again.",
      };
    case CUSTOM_MCP_ADD_FAILURE.NOT_MCP:
      return {
        field: CUSTOM_MCP_FIELD.URL,
        words: "This address answered, but not as an MCP server.",
      };
    case CUSTOM_MCP_ADD_FAILURE.REFUSED:
      return refusedBy(auth);
    case CUSTOM_MCP_ADD_FAILURE.NO_SIGN_IN:
      return {
        field: CUSTOM_MCP_FIELD.AUTH,
        words:
          "This server doesn't offer an OAuth sign-in we can start. Add a client ID under Advanced client identity, or use a header.",
      };
    case CUSTOM_MCP_ADD_FAILURE.TOO_MANY:
      return {
        field: CUSTOM_MCP_FIELD.FORM,
        words: `You have ${CUSTOM_MCP_BOUNDS.MAX_SERVERS} servers, the most you can keep. Remove one to add another.`,
      };
    case CUSTOM_MCP_ADD_FAILURE.EXPERIMENT_OFF:
      return {
        field: CUSTOM_MCP_FIELD.FORM,
        words: "Custom MCP servers are off in every workspace you're in.",
      };
  }
}

/** Why a server refused the credential, beside the field that holds it. */
function refusedBy(auth: CustomMcpAuth): CustomMcpRefusal {
  switch (auth) {
    case CUSTOM_MCP_AUTH.HEADER:
      return {
        field: CUSTOM_MCP_FIELD.HEADER_VALUE,
        words: "The server refused this header. Check its name and value.",
      };
    case CUSTOM_MCP_AUTH.OAUTH:
      return {
        field: CUSTOM_MCP_FIELD.CLIENT_ID,
        words: "The server refused this client. Check its ID and secret.",
      };
    case CUSTOM_MCP_AUTH.NONE:
      return {
        field: CUSTOM_MCP_FIELD.AUTH,
        words: "The server asks for a credential. Choose OAuth or Header.",
      };
  }
}

/** The form as it opens: empty, or on the name and address of a server an agent drafted, signed in with OAuth until the member chooses otherwise. */
export function draftedForm(
  drafted: { readonly name: string; readonly url: string } | undefined,
): CustomMcpForm {
  return drafted === undefined
    ? EMPTY_CUSTOM_MCP_FORM
    : { ...EMPTY_CUSTOM_MCP_FORM, name: drafted.name, url: drafted.url };
}

/** Whether the form holds anything typed, which a dismissal then keeps: any field moved from how the form opened. */
export function formHeld(form: CustomMcpForm, opened: CustomMcpForm): boolean {
  return (
    form.name !== opened.name ||
    form.url !== opened.url ||
    form.headerName !== opened.headerName ||
    form.headerValue !== opened.headerValue ||
    form.clientId !== opened.clientId ||
    form.clientSecret !== opened.clientSecret
  );
}

/** Why a server's row could not begin its sign-in, said under the row, which offers only Sign in and Remove. */
export function signInRefusal(reason: CustomMcpAddFailure): string {
  switch (reason) {
    case CUSTOM_MCP_ADD_FAILURE.NO_SIGN_IN:
      return "This server doesn't offer an OAuth sign-in we can start. Remove it and add it again with a client ID, or with a header.";
    case CUSTOM_MCP_ADD_FAILURE.REFUSED:
      return "The server refused the sign-in. Remove it and add it again with its client ID and secret.";
    default:
      return addRefusal(reason, CUSTOM_MCP_AUTH.OAUTH).words;
  }
}

/** A server's tool count, as its row says it. */
export function toolCount(tools: number): string {
  return tools === 1 ? "1 tool" : `${tools} tools`;
}

/** What removing a server asks first. */
export function removeQuestion(name: string) {
  return {
    title: `Remove ${name}?`,
    body: "Your agents lose its tools. Adding it again takes its URL and credential again.",
    verb: CUSTOM_MCP_WORDS.REMOVE,
    running: "Removing…",
  } as const;
}

/** What a remove that failed says. */
export function removeRefused(name: string): string {
  return `${name} could not be removed. Try again.`;
}
