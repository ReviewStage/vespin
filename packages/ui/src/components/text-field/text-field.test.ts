// @vitest-environment jsdom

import assert from "node:assert/strict";
import { act, createElement, type ReactElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { inputProblem } from "../../reported-failure.js";
import { FormField } from "../form-field/form-field.js";
import { SettingsRow } from "../settings-row/settings-row.js";
import {
  ENTER_KEY_HINT,
  TEXT_AREA_SUBMIT,
  TEXT_FIELD_AUTO_COMPLETE,
  TEXT_FIELD_TYPE,
  TEXT_FIELD_WIDTH,
  TextArea,
  type TextAreaSubmit,
  TextField,
} from "./text-field.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

function render(element: ReactElement): HTMLElement {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(element));

  return container;
}

function type(field: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const prototype =
    field instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;

  const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
  act(() => {
    setter?.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function press(field: HTMLElement, init: KeyboardEventInit): void {
  act(() => {
    field.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, ...init }));
  });
}

function Name(): React.JSX.Element {
  const [name, setName] = useState("");
  const [enters, setEnters] = useState(0);

  return createElement(
    "div",
    null,
    createElement(TextField, {
      label: "Name",
      value: name,
      onChange: setName,
      onEnter: () => setEnters((count) => count + 1),
    }),
    createElement("button", { type: "button", onClick: () => setName("") }, "Clear"),
    createElement("output", { "data-name": name }, String(enters)),
  );
}

function fieldNamed(page: HTMLElement, name: string): HTMLInputElement {
  const field = page.querySelector<HTMLInputElement>(`input[aria-label="${name}"]`);

  return field ?? assert.fail(`no field named ${name}`);
}

test("a text field draws what its caller holds and hands back every change", () => {
  const page = render(createElement(Name));
  const field = fieldNamed(page, "Name");
  type(field, "Ada");
  assert.equal(page.querySelector("output")?.getAttribute("data-name"), "Ada");
  act(() => page.querySelector("button")?.click());
  assert.equal(field.value, "");
});

test("Enter answers onEnter, except the Enter that commits an input method's composition", () => {
  const page = render(createElement(Name));
  const field = fieldNamed(page, "Name");
  press(field, { key: "Enter" });
  press(field, { key: "Enter", isComposing: true });
  press(field, { key: "Enter", keyCode: 229 });
  assert.equal(page.querySelector("output")?.textContent, "1");
});

test("Escape answers onEscape, except an input method's composing Escape, and every one reaches the window marked taken", () => {
  const escapes: string[] = [];

  const page = render(
    createElement(
      "div",
      null,
      createElement(TextField, {
        label: "Name",
        value: "",
        onChange: () => undefined,
        onEscape: () => escapes.push("name"),
      }),
      createElement(TextArea, {
        label: "Notes",
        value: "",
        onChange: () => undefined,
        onEscape: () => escapes.push("notes"),
      }),
    ),
  );

  const pageEscapes: KeyboardEvent[] = [];
  const listen = (event: KeyboardEvent) => pageEscapes.push(event);
  window.addEventListener("keydown", listen);
  const area = page.querySelector("textarea") ?? assert.fail("no text area");

  const presses: { field: HTMLElement; init: KeyboardEventInit }[] = [
    { field: fieldNamed(page, "Name"), init: {} },
    { field: area, init: {} },
    { field: area, init: { isComposing: true } },
    { field: area, init: { keyCode: 229 } },
  ];

  for (const { field, init } of presses) {
    const event = new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
      ...init,
    });

    act(() => {
      field.dispatchEvent(event);
    });
  }

  window.removeEventListener("keydown", listen);
  assert.deepEqual(escapes, ["name", "notes"]);
  assert.deepEqual(
    pageEscapes.map((event) => event.defaultPrevented),
    [true, true, true, true],
    "every Escape reaches the window, marked taken",
  );
});

test("a text area holds the many lines its caller holds and hands back every change", () => {
  function Notes(): React.JSX.Element {
    const [notes, setNotes] = useState("");

    return createElement(
      "div",
      null,
      createElement(TextArea, { label: "Notes", value: notes, onChange: setNotes }),
      createElement("output", null, notes.split("\n").length),
    );
  }

  const page = render(createElement(Notes));
  const area = page.querySelector("textarea") ?? assert.fail("no text area");
  type(area, "One\nTwo");
  assert.equal(page.querySelector("output")?.textContent, "2");
  assert.equal(area.value, "One\nTwo");
});

test("a paste reaches a text area's caller, which may take it instead of the text", () => {
  function Note(): React.JSX.Element {
    const [taken, setTaken] = useState(0);

    return createElement(
      "div",
      null,
      createElement(TextArea, {
        label: "Note",
        value: "",
        onChange: () => undefined,
        grow: true,
        onPaste: (event) => {
          event.preventDefault();
          setTaken((count) => count + 1);
        },
      }),
      createElement("output", null, `${String(taken)} taken`),
    );
  }

  const page = render(createElement(Note));
  const area = page.querySelector("textarea") ?? assert.fail("no text area");
  const paste = new Event("paste", { bubbles: true, cancelable: true });
  act(() => {
    area.dispatchEvent(paste);
  });
  assert.equal(page.querySelector("output")?.textContent, "1 taken");
  assert.equal(paste.defaultPrevented, true);
});

test("a text entry asked not to is left out of the system's spell check, and is checked otherwise", () => {
  const page = render(
    createElement(
      "div",
      null,
      createElement(TextField, {
        label: "Name",
        value: "",
        onChange: () => undefined,
        spellCheck: false,
      }),
      createElement(TextArea, {
        label: "Code",
        value: "",
        onChange: () => undefined,
        spellCheck: false,
      }),
      createElement(TextField, { label: "Note", value: "", onChange: () => undefined }),
    ),
  );

  assert.equal(fieldNamed(page, "Name").getAttribute("spellcheck"), "false");
  assert.equal(page.querySelector("textarea")?.getAttribute("spellcheck"), "false");
  assert.equal(fieldNamed(page, "Note").getAttribute("spellcheck"), null);
});

test("a field asked to is left out of the system's autofill, and is the browser's to fill otherwise", () => {
  const page = render(
    createElement(
      "div",
      null,
      createElement(TextField, {
        label: "API key",
        type: TEXT_FIELD_TYPE.PASSWORD,
        autoComplete: TEXT_FIELD_AUTO_COMPLETE.OFF,
        value: "",
        onChange: () => undefined,
      }),
      createElement(TextField, { label: "Note", value: "", onChange: () => undefined }),
    ),
  );

  assert.equal(fieldNamed(page, "API key").autocomplete, "off");
  assert.equal(fieldNamed(page, "Note").getAttribute("autocomplete"), null);
});

test("inside a field, a text entry is named by the label and described by the hint, or by the error in its place", () => {
  const drawn = (error: string | undefined) =>
    createElement(FormField, {
      label: "Workspace name",
      description: "Everyone sees it.",
      error: inputProblem(error),
      children: (field) =>
        createElement(TextField, { field, value: "", onChange: () => undefined }),
    });

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);

  const reads = (error: string | undefined) => {
    act(() => root.render(drawn(error)));
    const field = container.querySelector("input") ?? assert.fail("no field");
    const describedBy = field.getAttribute("aria-describedby") ?? assert.fail("not described");

    return {
      label: container.querySelector(`label[for="${field.id}"]`)?.textContent,
      described: document.getElementById(describedBy)?.textContent,
      invalid: field.getAttribute("aria-invalid"),
    };
  };

  const hinted = { label: "Workspace name", described: "Everyone sees it.", invalid: null };
  assert.deepEqual(reads(undefined), hinted);
  assert.deepEqual(reads("Give it a name."), {
    label: "Workspace name",
    described: "Give it a name.",
    invalid: "true",
  });
  assert.deepEqual(reads(undefined), hinted);
});

test("a counted field is described by its hint and its count", () => {
  const page = render(
    createElement(FormField, {
      label: "Name",
      description: "Everyone sees it.",
      count: { length: 23, limit: 24 },
      children: (field) =>
        createElement(TextField, { field, value: "", onChange: () => undefined }),
    }),
  );

  const describedBy = page.querySelector("input")?.getAttribute("aria-describedby") ?? "";

  assert.deepEqual(
    describedBy.split(" ").map((id) => document.getElementById(id)?.textContent),
    ["Everyone sees it.", "23/24"],
  );
});

test("a text entry standing alone in a settings row is described by the row's description", () => {
  const page = render(
    createElement(SettingsRow, {
      label: "Rules file",
      description: "Read from the base branch.",
      children: (control) =>
        createElement(TextField, {
          label: "Rules file",
          describedBy: control["aria-describedby"],
          value: "",
          onChange: () => undefined,
        }),
    }),
  );

  const field = page.querySelector("input") ?? assert.fail("no field");
  const describedBy = field.getAttribute("aria-describedby") ?? assert.fail("not described");
  assert.equal(document.getElementById(describedBy)?.textContent, "Read from the base branch.");
});

test("a text entry standing alone in a settings row reports itself invalid while the row shows an error, and not otherwise", () => {
  const row = (error: string | undefined) =>
    createElement(SettingsRow, {
      label: "Schedule",
      error: inputProblem(error),
      children: (control) => [
        createElement(TextField, {
          key: "cron",
          label: "Cron",
          describedBy: control["aria-describedby"],
          invalid: control["aria-invalid"],
          value: "every night",
          onChange: () => undefined,
        }),
        createElement(TextArea, {
          key: "note",
          label: "Note",
          describedBy: control["aria-describedby"],
          invalid: control["aria-invalid"],
          value: "",
          onChange: () => undefined,
        }),
      ],
    });

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(row(undefined)));

  const entries = [
    container.querySelector("input") ?? assert.fail("no field"),
    container.querySelector("textarea") ?? assert.fail("no text area"),
  ];

  for (const entry of entries) assert.equal(entry.getAttribute("aria-invalid"), null);

  act(() => root.render(row("That isn't a schedule Vespin can read.")));

  for (const entry of entries) assert.equal(entry.getAttribute("aria-invalid"), "true");

  act(() => root.render(row(undefined)));

  for (const entry of entries) assert.equal(entry.getAttribute("aria-invalid"), null);
});

test("a number field hands back the number typed, and nothing while it is empty or not yet a number", () => {
  const changes: (number | undefined)[] = [];

  const page = render(
    createElement(TextField, {
      label: "Count",
      type: TEXT_FIELD_TYPE.NUMBER,
      value: 3,
      onChange: (value) => changes.push(value),
    }),
  );

  const field = fieldNamed(page, "Count");
  assert.equal(field.value, "3");

  for (const typed of ["12", "", "-", "2.5"]) type(field, typed);
  assert.deepEqual(changes, [12, undefined, undefined, 2.5]);
});

test("a text entry answers the caret leaving it, and says the chord that acts on it", () => {
  const left: string[] = [];

  const page = render(
    createElement(
      "div",
      null,
      createElement(TextField, {
        label: "Title",
        value: "",
        onChange: () => undefined,
        keyShortcuts: "Meta+Enter",
        onBlur: () => left.push("title"),
      }),
      createElement(TextArea, {
        label: "Body",
        value: "",
        onChange: () => undefined,
        onBlur: () => left.push("body"),
      }),
    ),
  );

  const title = fieldNamed(page, "Title");
  const body = page.querySelector("textarea") ?? assert.fail("no text area");
  act(() => title.focus());
  act(() => body.focus());
  act(() => body.blur());
  assert.deepEqual(left, ["title", "body"]);
  assert.equal(title.getAttribute("aria-keyshortcuts"), "Meta+Enter");
});

function submitsOf(submitKey: TextAreaSubmit | undefined, presses: KeyboardEventInit[]): number {
  let submits = 0;

  const page = render(
    createElement(TextArea, {
      label: "Reply",
      value: "Looks good",
      onChange: () => undefined,
      onSubmit: () => {
        submits += 1;
      },
      submitKey,
    }),
  );

  const area = page.querySelector("textarea") ?? assert.fail("no text area");

  for (const init of presses) press(area, { key: "Enter", cancelable: true, ...init });

  return submits;
}

test("a text area asked to submits on ⌘Return or Ctrl+Enter, never a plain Return or an input method's Return", () => {
  const submits = submitsOf(TEXT_AREA_SUBMIT.MOD_ENTER, [
    { metaKey: true },
    { ctrlKey: true },
    {},
    { shiftKey: true },
    { metaKey: true, isComposing: true },
    { ctrlKey: true, keyCode: 229 },
  ]);

  assert.equal(submits, 2);

  const modPage = render(
    createElement(TextArea, {
      label: "Reply",
      value: "",
      onChange: () => undefined,
      onSubmit: () => undefined,
      submitKey: TEXT_AREA_SUBMIT.MOD_ENTER,
    }),
  );

  assert.equal(
    modPage.querySelector("textarea")?.getAttribute("aria-keyshortcuts"),
    "Meta+Enter Control+Enter",
  );

  const plainPage = render(
    createElement(TextArea, {
      label: "Reply",
      value: "",
      onChange: () => undefined,
      onSubmit: () => undefined,
    }),
  );

  assert.equal(plainPage.querySelector("textarea")?.getAttribute("aria-keyshortcuts"), null);
});

test("a text area submits on a plain Return, leaving Shift-Return and an input method's Return be", () => {
  const submits = submitsOf(undefined, [
    {},
    { shiftKey: true },
    { isComposing: true },
    { keyCode: 229 },
  ]);

  assert.equal(submits, 1);
});

test("a busy text area takes no typing and answers neither its submit key nor Escape, which it still keeps from the page", () => {
  const answered: string[] = [];

  const area = (busy: boolean) =>
    createElement(TextArea, {
      label: "Description",
      value: "Draft",
      onChange: () => undefined,
      busy,
      onSubmit: () => answered.push("submit"),
      onEscape: () => answered.push("escape"),
    });

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(area(true)));
  const field = container.querySelector("textarea") ?? assert.fail("no text area");
  assert.equal(field.readOnly, true);
  assert.equal(field.getAttribute("aria-busy"), "true");
  const held = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  act(() => {
    field.dispatchEvent(held);
  });
  press(field, { key: "Enter", metaKey: true, cancelable: true });
  assert.deepEqual(answered, []);
  assert.equal(held.defaultPrevented, true);

  act(() => root.render(area(false)));
  assert.equal(field.readOnly, false);
  assert.equal(field.getAttribute("aria-busy"), null);
  press(field, { key: "Escape", cancelable: true });
  press(field, { key: "Enter", metaKey: true, cancelable: true });
  assert.deepEqual(answered, ["escape", "submit"]);
});

test("a field asked to selects its words as the caret arrives, and is left out of the system's corrections", () => {
  const page = render(
    createElement(TextField, {
      label: "Address",
      value: "localhost:3000",
      onChange: () => undefined,
      selectOnFocus: true,
      autoCorrect: false,
    }),
  );

  const field = fieldNamed(page, "Address");
  act(() => field.focus());
  assert.equal(field.selectionStart, 0);
  assert.equal(field.selectionEnd, "localhost:3000".length);
  assert.equal(field.getAttribute("autocorrect"), "off");
  assert.equal(field.getAttribute("autocapitalize"), "off");
});

test("a field not asked to leaves the caret where it lands and the system's corrections on", () => {
  const page = render(
    createElement(TextField, { label: "Name", value: "Ada", onChange: () => undefined }),
  );

  const field = fieldNamed(page, "Name");
  act(() => field.focus());
  assert.equal(field.selectionStart, field.selectionEnd);
  assert.equal(field.getAttribute("autocorrect"), null);
});

test("a text area names its return key's label to an on-screen keyboard", () => {
  const page = render(
    createElement(TextArea, {
      label: "Message",
      value: "",
      onChange: () => undefined,
      enterKeyHint: ENTER_KEY_HINT.SEND,
    }),
  );

  assert.equal(page.querySelector("textarea")?.getAttribute("enterkeyhint"), "send");
});

test("a field with a unit shows it beside the value, and leaves it out of the value and the field's name", () => {
  const changes: string[] = [];

  const page = render(
    createElement(TextField, {
      label: "Stop at",
      suffix: "%",
      width: TEXT_FIELD_WIDTH.NUMBER,
      value: "80",
      onChange: (value: string) => changes.push(value),
    }),
  );

  const field = fieldNamed(page, "Stop at");
  type(field, "75");

  expect({
    shown: page.textContent,
    value: field.value,
    changes,
  }).toEqual({ shown: "%", value: "80", changes: ["75"] });
});

function buttonNamed(page: HTMLElement, name: string): HTMLButtonElement | null {
  return page.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`);
}

function Held({
  start,
  secret = false,
  ...props
}: { start: string; secret?: boolean } & Partial<
  React.ComponentProps<typeof TextField>
>): React.JSX.Element {
  const [value, setValue] = useState(start);

  return createElement(TextField, {
    clearable: props.clearable,
    copy: props.copy,
    readOnly: props.readOnly,
    onEscape: props.onEscape,
    type: secret ? TEXT_FIELD_TYPE.PASSWORD : TEXT_FIELD_TYPE.TEXT,
    label: "Name",
    value,
    onChange: setValue,
  });
}

test("a field's clear empties it and lands the caret back in it, and stands only while there is something to clear", () => {
  const page = render(createElement(Held, { start: "Ada", clearable: true }));
  const field = fieldNamed(page, "Name");
  act(() => buttonNamed(page, "Clear")?.click());
  assert.equal(field.value, "");
  assert.equal(document.activeElement, field);
  assert.equal(buttonNamed(page, "Clear"), null);
  type(field, "Grace");
  assert.notEqual(buttonNamed(page, "Clear"), null);
  assert.equal(fieldNamed(page, "Name"), field);

  const held = render(createElement(Held, { start: "Ada", clearable: true, readOnly: true }));
  assert.equal(buttonNamed(held, "Clear"), null);
});

test("a revealed password is left out of the system's spell check, announces pressed state, and is masked again once it is emptied", () => {
  const page = render(createElement(Held, { start: "example", secret: true, clearable: true }));
  const field = fieldNamed(page, "Name");
  assert.equal(field.type, "password");
  assert.equal(buttonNamed(page, "Show")?.getAttribute("aria-pressed"), "false");
  act(() => buttonNamed(page, "Show")?.click());
  assert.equal(field.type, "text");
  assert.equal(buttonNamed(page, "Hide")?.getAttribute("aria-pressed"), "true");
  assert.equal(field.getAttribute("spellcheck"), "false");
  assert.equal(field.getAttribute("autocorrect"), "off");
  act(() => buttonNamed(page, "Clear")?.click());
  type(field, "another");
  assert.equal(field.type, "password");
  assert.equal(buttonNamed(page, "Show")?.getAttribute("aria-pressed"), "false");
});

test("Escape empties a clearable field first, and answers onEscape once it is empty", () => {
  let escapes = 0;

  const page = render(
    createElement(Held, {
      start: "Ada",
      clearable: true,
      onEscape: () => {
        escapes += 1;
      },
    }),
  );

  const field = fieldNamed(page, "Name");
  press(field, { key: "Escape" });
  assert.equal(field.value, "");
  assert.equal(escapes, 0);
  press(field, { key: "Escape" });
  assert.equal(escapes, 1);
});

test("a field's copy hands over what it holds and says so, or selects the words where the copy is refused", async () => {
  const copied: string[] = [];
  let refused = false;

  const page = render(
    createElement(Held, {
      start: "Ada",
      copy: async (text: string) => {
        if (refused) throw new Error("no clipboard");
        copied.push(text);
      },
    }),
  );

  const field = fieldNamed(page, "Name");
  type(field, "Grace");
  refused = true;
  await act(async () => buttonNamed(page, "Copy")?.click());
  assert.equal(field.selectionEnd, "Grace".length);
  assert.equal(page.querySelector('[role="status"]')?.textContent, "");
  refused = false;
  await act(async () => buttonNamed(page, "Copy")?.click());
  assert.deepEqual(copied, ["Grace"]);
  assert.equal(page.querySelector('[role="status"]')?.textContent, "Copied");
});

test("a counted field shows its length against its limit and is described by it", () => {
  const page = render(
    createElement(TextField, {
      label: "Name",
      counter: true,
      maxLength: 10,
      value: "Ada",
      onChange: () => undefined,
    }),
  );

  const describedBy =
    fieldNamed(page, "Name").getAttribute("aria-describedby") ?? assert.fail("not described");

  assert.equal(document.getElementById(describedBy)?.textContent, "3/10");
});
