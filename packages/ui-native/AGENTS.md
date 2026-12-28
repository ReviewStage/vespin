# `@repo/ui-native`

- Wrap SwiftUI through `@expo/ui`. Draw transcript rows, and any card they share
  with a SwiftUI page, in React Native. On the SwiftUI page, wrap the whole card
  in one `HostedCard`.
- Rows, menus, words, and states match the desktop panel's. Share its view
  models through `@repo/features`.
- A row is one VoiceOver element: its title is its label, its marks are its
  value, and its long-press menu is its actions. Never nest a press inside it.
- Past `useAccessibilitySize`, stack a row's trailing content under its title
  and wrap words rather than cut them.
- Keep logic in a `*-model.ts`, tested without rendering. Maestro flows check
  the components.
