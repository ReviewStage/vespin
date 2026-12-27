import UIKit

let menuCommandPosted = Notification.Name("dev.vespin.menu-commands.command")

private enum Place {
  case application, file, view, navigate, sidebar, subject, later, help
}

private struct Command {
  let id: String
  let place: Place
  var title = ""
  var toggledTitle: String? = nil
  let symbol: String?
  var toggledSymbol: String? = nil
  var input: String? = nil
  var modifiers: UIKeyModifierFlags = .command
  var nonRepeatable = false
  var keyFor: String? = nil

  var acts: String { keyFor ?? id }
}

private func glyph(_ name: String?) -> UIImage? {
  guard let name else { return nil }
  return UIImage(named: name) ?? UIImage(systemName: name)
}

private let noKey: String? = nil

private let commands: [Command] = [
  Command(
    id: "settings", place: .application, title: "Vespin Settings…", symbol: "Settings",
    input: ",", nonRepeatable: true),
  Command(
    id: "signOut", place: .application, title: "Sign Out…",
    symbol: "LogOut", input: noKey, nonRepeatable: true),
  Command(
    id: "messageChief", place: .file, title: "Message Chief of Staff", symbol: "SquarePen",
    input: "n", nonRepeatable: true),
  Command(
    id: "newAgent", place: .file, title: "New Agent", symbol: "Plus", input: "t",
    nonRepeatable: true),
  Command(id: "tasks", place: .view, title: "Tasks", symbol: "ListTodo", input: "1"),
  Command(id: "search", place: .view, title: "Search", symbol: "Search", input: "2"),
  Command(
    id: "searchKey", place: .view, title: "Search", symbol: "Search", input: "k",
    keyFor: "search"),
  Command(id: "back", place: .navigate, title: "Back", symbol: nil, input: "["),
  Command(
    id: "previousItem", place: .navigate, title: "Previous Inbox Item", symbol: "ChevronUp",
    input: "k", modifiers: []),
  Command(
    id: "nextItem", place: .navigate, title: "Next Inbox Item", symbol: "ChevronDown",
    input: "j", modifiers: []),
  Command(
    id: "sidebar", place: .sidebar, title: "Hide Sidebar", toggledTitle: "Show Sidebar",
    symbol: "PanelLeft", input: "s", modifiers: [.command, .control]),
  Command(
    id: "markDone", place: .subject, title: "Mark Done", symbol: "Check", input: "d",
    modifiers: [.command, .shift], nonRepeatable: true),
  Command(
    id: "resolve", place: .subject, title: "Resolve", symbol: "CircleCheck", input: "a",
    modifiers: [.command, .control], nonRepeatable: true),
  Command(
    id: "stopAgent", place: .subject, title: "Stop", symbol: "CircleStop", input: ".",
    nonRepeatable: true),
  Command(
    id: "toggleRead", place: .subject, title: "Mark as Unread", toggledTitle: "Mark as Read",
    symbol: "Mail", toggledSymbol: "MailOpen", input: "u",
    modifiers: [.command, .shift]),
  Command(
    id: "pin", place: .subject, title: "Pin", toggledTitle: "Unpin", symbol: "Pin",
    toggledSymbol: "PinOff", input: "p", modifiers: [.command, .shift]),
  Command(id: "laterSetAside", place: .later, symbol: "Bookmark"),
  Command(id: "laterHour", place: .later, symbol: "Hourglass"),
  Command(id: "laterTomorrow", place: .later, symbol: "sunrise"),
  Command(id: "laterNextWeek", place: .later, symbol: "calendar"),
  Command(id: "laterPick", place: .later, symbol: "clock"),
  Command(id: "laterRemove", place: .later, symbol: "Inbox"),
  Command(
    id: "openInBrowser", place: .subject, title: "Open in Browser", symbol: "ExternalLink", input: "o",
    modifiers: [.command, .alternate]),
  Command(id: "help", place: .help, title: "Vespin Help", symbol: nil),
  Command(id: "feedback", place: .help, title: "Send Feedback", symbol: "MessageSquare"),
]

private let subjectTitles = ["thread": "Thread", "task": "Task", "agent": "Agent"]
private let subjectMenu = UIMenu.Identifier("dev.vespin.menu.subject")
private let settingsGroup = UIMenu.Identifier("dev.vespin.menu.settings")
private let workspacesGroup = UIMenu.Identifier("dev.vespin.menu.workspaces")

let switchWorkspaceCommand = "switchWorkspace"
private let keyedWorkspaces = 9

@MainActor
enum MenuBar {
  private static var enabled: Set<String> = []
  private static var toggled: Set<String> = []
  private static var subject = ""
  private static var workspaces: [String] = []
  private static var chosenWorkspace = -1
  private static var laterTitle = ""
  private static var titles: [String: String] = [:]

  static func install() {
    guard #available(iOS 26.0, *) else { return }
    let configuration = UIMainMenuSystem.Configuration()
    configuration.newScenePreference = .removed
    configuration.documentPreference = .removed
    configuration.printingPreference = .removed
    configuration.toolbarPreference = .removed
    configuration.inspectorPreference = .removed
    configuration.textFormattingPreference = .removed
    configuration.sidebarPreference = .removed
    configuration.findingPreference = .included
    configuration.findingConfiguration.style = .search
    UIMainMenuSystem.shared.setBuildConfiguration(configuration) { builder in
      MainActor.assumeIsolated { build(builder) }
    }
  }

  static func update(
    subject: String, enabled: [String], toggled: [String], workspaces: [String], chosenWorkspace: Int,
    laterTitle: String, titles: [String: String]
  ) {
    self.subject = subject
    self.laterTitle = laterTitle
    self.titles = titles
    self.workspaces = workspaces
    self.chosenWorkspace = chosenWorkspace
    self.enabled = Set(enabled)
    self.toggled = Set(toggled)
    guard #available(iOS 26.0, *) else { return }
    UIMainMenuSystem.shared.setNeedsRebuild()
    UIMainMenuSystem.shared.setNeedsRevalidate()
  }

  static func validate(_ command: UICommand, id: String) {
    guard let known = commands.first(where: { $0.id == id }) else { return }
    let shown = look(of: known)
    command.title = shown.title
    command.image = shown.image
    let hidden: UIMenuElement.Attributes = known.keyFor == nil ? [] : .hidden
    command.attributes = shown.enabled ? hidden : hidden.union(.disabled)
  }

  static func mayAct(_ id: String) -> Bool {
    enabled.contains(id)
  }

  static func acts(_ id: String) -> String {
    commands.first(where: { $0.id == id })?.acts ?? id
  }

  private static func build(_ builder: UIMenuBuilder) {
    let mine = elements(.application)
    let settings = mine.filter { ($0 as? UICommand)?.propertyList as? String == "settings" }
    let system = builder.menu(for: .preferences).map { withoutKeys($0.children) } ?? []
    let settingsMenu = UIMenu(
      identifier: settingsGroup, options: .displayInline, children: system + settings)
    if system.isEmpty {
      builder.insertSibling(settingsMenu, afterMenu: .about)
    } else {
      builder.replace(menu: .preferences, with: settingsMenu)
    }
    builder.insertSibling(
      UIMenu(identifier: workspacesGroup, options: .displayInline, children: [switchWorkspace()]),
      afterMenu: settingsGroup)
    builder.insertSibling(inline(mine.filter { !settings.contains($0) }), afterMenu: workspacesGroup)

    insert(elements(.file), atStartOf: .file, title: "File", after: .application, into: builder)
    insert(
      [inline(elements(.view)), inline(elements(.navigate)), inline(elements(.sidebar))],
      atStartOf: .view, title: "View",
      after: .edit, into: builder)

    let later: [UIMenuElement] =
      laterTitle.isEmpty ? [] : [UIMenu(title: laterTitle, image: glyph("clock"), children: elements(.later))]
    let subjectCommands = elements(.subject)
    let menu = UIMenu(
      title: subjectTitles[subject] ?? "Task", identifier: subjectMenu,
      children: [inline(Array(subjectCommands.prefix(3)))] + later + [
        inline(Array(subjectCommands.dropFirst(3)))
      ])
    builder.insertSibling(showingImages(menu), afterMenu: .view)

    insert(elements(.help), atStartOf: .help, title: "Help", after: .window, into: builder)
  }

  private static func switchWorkspace() -> UIMenu {
    let action = #selector(UIApplication.vespinSwitchWorkspace(_:))
    let items = workspaces.enumerated().map { index, name -> UIMenuElement in
      let item: UICommand =
        index < keyedWorkspaces
        ? UIKeyCommand(
          title: name, action: action, input: String(index + 1), modifierFlags: [.command, .alternate],
          propertyList: index)
        : UICommand(title: name, action: action, propertyList: index)
      lookWorkspace(item, index: index)
      return item
    }
    return showingImages(
      UIMenu(
        title: "Switch Workspace", image: glyph("BuildingComplex"), children: items))
  }

  static func lookWorkspace(_ command: UICommand, index: Int) {
    command.state = index == chosenWorkspace ? .on : .off
    command.attributes = enabled.contains(switchWorkspaceCommand) ? [] : .disabled
  }

  static func maySwitchWorkspace(_ index: Int) -> Bool {
    enabled.contains(switchWorkspaceCommand) && workspaces.indices.contains(index)
  }

  private static func insert(
    _ children: [UIMenuElement], atStartOf identifier: UIMenu.Identifier, title: String,
    after sibling: UIMenu.Identifier, into builder: UIMenuBuilder
  ) {
    if builder.menu(for: identifier) != nil {
      builder.insertChild(showingImages(inline(children)), atStartOfMenu: identifier)
    } else {
      builder.insertSibling(
        showingImages(UIMenu(title: title, identifier: identifier, children: children)),
        afterMenu: sibling)
    }
  }

  private static func elements(_ place: Place) -> [UIMenuElement] {
    commands.filter { $0.place == place }.map(element)
  }

  private static func element(_ command: Command) -> UIMenuElement {
    let shown = look(of: command)
    let action = #selector(UIApplication.vespinMenuCommand(_:))
    let made: UICommand
    if let input = command.input {
      made = UIKeyCommand(
        title: shown.title, image: shown.image, action: action, input: input,
        modifierFlags: command.modifiers, propertyList: command.id)
    } else {
      made = UICommand(
        title: shown.title, image: shown.image, action: action, propertyList: command.id)
    }
    if !shown.enabled { made.attributes = .disabled }
    if command.keyFor != nil { made.attributes.insert(.hidden) }
    if command.nonRepeatable, #available(iOS 26.0, *) { made.repeatBehavior = .nonRepeatable }
    return made
  }

  private static func look(of command: Command) -> (title: String, image: UIImage?, enabled: Bool) {
    let on = toggled.contains(command.acts)
    let title = on ? command.toggledTitle ?? command.title : titles[command.id] ?? command.title
    let image = glyph(on ? command.toggledSymbol ?? command.symbol : command.symbol)
    return (title, image, mayAct(command.acts))
  }

  private static func withoutKeys(_ children: [UIMenuElement]) -> [UIMenuElement] {
    children.map { child in
      guard let command = child as? UIKeyCommand, let action = command.action else { return child }
      return UICommand(
        title: command.title, image: command.image, action: action,
        propertyList: command.propertyList, alternates: command.alternates)
    }
  }

  private static func inline(_ children: [UIMenuElement]) -> UIMenu {
    UIMenu(options: .displayInline, children: children)
  }

  private static func showingImages(_ menu: UIMenu) -> UIMenu {
    if #available(iOS 27.0, *) { menu.preferredImageVisibility = .visible }
    return menu
  }
}

private weak var foundResponder: UIResponder?

extension UIResponder {
  @objc fileprivate func vespinNameFirstResponder(_ sender: Any?) {
    foundResponder = self
  }
}

@MainActor
private func typingFocused() -> Bool {
  foundResponder = nil
  UIApplication.shared.sendAction(
    #selector(UIResponder.vespinNameFirstResponder(_:)), to: nil, from: nil, for: nil)
  return foundResponder is UIKeyInput
}

extension UIApplication {
  override public func canPerformAction(_ action: Selector, withSender sender: Any?) -> Bool {
    if action == #selector(vespinMenuCommand(_:)), let command = sender as? UIKeyCommand,
      command.modifierFlags.isEmpty, typingFocused()
    {
      return false
    }
    return super.canPerformAction(action, withSender: sender)
  }

  @objc func vespinMenuCommand(_ sender: UICommand) {
    guard let pressed = sender.propertyList as? String else { return }
    let id = MenuBar.acts(pressed)
    guard MenuBar.mayAct(id) else { return }
    NotificationCenter.default.post(name: menuCommandPosted, object: nil, userInfo: ["command": id])
  }

  @objc func vespinSwitchWorkspace(_ sender: UICommand) {
    guard let index = sender.propertyList as? Int, MenuBar.maySwitchWorkspace(index) else { return }
    NotificationCenter.default.post(
      name: menuCommandPosted, object: nil,
      userInfo: ["command": switchWorkspaceCommand, "index": index])
  }

  override public func validate(_ command: UICommand) {
    if command.action == #selector(vespinSwitchWorkspace(_:)), let index = command.propertyList as? Int {
      return MenuBar.lookWorkspace(command, index: index)
    }
    guard command.action == #selector(vespinMenuCommand(_:)), let id = command.propertyList as? String
    else { return super.validate(command) }
    MenuBar.validate(command, id: id)
  }

  override public func find(_ sender: Any?) {
    NotificationCenter.default.post(
      name: menuCommandPosted, object: nil, userInfo: ["command": "search"])
  }
}
