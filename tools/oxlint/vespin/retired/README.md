# Retired classes, glyphs and patterns

`vespin/retired` reads every `*.json` file here. Each file is one kind's
guard: the names that belong to the component that owns them, kept from being
used outside it. A kind adds its own file, named for the kind (`pane-bar.json`),
and never edits another kind's, so guard PRs that land together never touch the
same file.

A name with no remaining owner is deleted, not listed, once its last use is
gone, and so is a file this leaves empty. An empty `allow` is only for a prop or
an import someone would plausibly reach for again.

```json
{
  "instead": "Draw the bar with PaneBar from @repo/ui.",
  "classes": [{ "class": "chapter-head*", "allow": ["packages/ui/src/components/pane-bar/"] }],
  "glyphs": [{ "glyph": "ArrowLeft", "allow": ["packages/ui/src/components/back-button/"] }],
  "patterns": [
    { "prop": "contextMenu", "allow": [] },
    { "import": "cmdk", "names": ["Command"], "allow": ["packages/ui/src/components/command/"] }
  ]
}
```

- `instead` is what the error tells someone to use.
- A **class** is refused in any string that reads as a class list, in a
  `className` or kept in a constant (the oxlint rule), and in a stylesheet's
  selectors (the style guard, `style-guard.ts`). A trailing `*` matches every
  class it starts.
- A **glyph** is a name imported from `@repo/ui/icons` or straight from
  `lucide-react`, Lucide's aliases alike (`ArrowLeft`, `ArrowLeftIcon`,
  `LucideArrowLeft`), or a concept read off the registry (`GLYPH.BACK`).
- A **pattern** is a JSX prop by name, or an import of a module or its
  subpaths; `names` narrows an import to the imported names listed. The
  module is a package (`cmdk`) or a module of the repository by its path from
  the root with no extension (`packages/panel/src/tasks/tab-look`), which a
  relative import reaches whatever it spells (`./tab-look.js`).
- `allow` lists path prefixes from the repository's root where the entry still
  stands: the one component that owns it.
- `baseline` (optional, per entry) maps a file to how many places it may still
  hold. It may only shrink, against the base commit too, so a name added to a
  file the base holds starts clean, and one with uses left brings its own file.
  A file holding more fails, and so does one holding fewer until its count is
  lowered or its row deleted at 0.

A file the schema refuses (a missing or unknown field, a count below 1) fails
the lint run, naming the file. No disable comment silences the rule:
`press-guard-check.ts` refuses one, and an `.oxlintrc.json` that weakens it.
