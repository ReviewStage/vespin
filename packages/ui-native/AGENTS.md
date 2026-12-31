# `@repo/ui-native`

- Wrap SwiftUI through `@expo/ui`. Draw transcript, thread, and feed rows, and
  any card they share with a SwiftUI page, in React Native. On the SwiftUI page,
  wrap the whole card in one `HostedCard`. A SwiftUI card in one of these rows
  draws in one `Island`, kept by name in `tools/oxlint/vespin/list-hosts.json`.
- `FabricRowList` recycles only what a `FabricRowForEach` draws, and flattens the
  `Fabric` sections it is handed as elements. Build a section in a function or
  hook, never in a component of its own.
- Rows, menus, words, and states match the desktop panel's. Share its view
  models through `@repo/features`.
- A row is one VoiceOver element: its title is its label, its marks are its
  value, and its long-press menu is its actions. Never nest a press inside it.
  What an opened row shows goes in `NativeRowFrame`'s `opened`, outside that
  element.
- Past `useAccessibilitySize`, stack a row's trailing content under its title
  and wrap words rather than cut them.
- Keep logic in a `*-model.ts`, tested without rendering. Maestro flows check
  the components.
