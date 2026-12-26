import Intents
import React
import ReactAppDependencyProvider
import UIKit

internal import Expo
internal import VespinShareExtension

private let padSheetHeight: CGFloat = 640

private let appearanceChanged = Notification.Name("RCTUserInterfaceStyleDidChangeNotification")
private let appearanceTraitsKey = "traitCollection"

private let pageModuleName = "ShareExtension"

private let bundleLoadedNotice = Notification.Name("RCTInstanceDidLoadBundle")

final class ShareReactDelegate: ExpoReactNativeFactoryDelegate {
  override func sourceURL(for bridge: RCTBridge) -> URL? {
    bundleURL()
  }

  override func bundleURL() -> URL? {
    Bundle.main.url(forResource: "share", withExtension: "jsbundle")
  }
}

private final class ShareNavigationController: UINavigationController {
  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    guard !isNavigationBarHidden, let page = topViewController?.viewIfLoaded else { return }
    ShareExtensionBridge.tellBarRoom(navigationBar.convert(navigationBar.bounds, to: page).maxY)
  }
}

final class ShareViewController: UIViewController, ShareExtensionHost {
  private let gate = ShareGate()
  private var factory: ExpoReactNativeFactory?
  private var factoryDelegate: ShareReactDelegate?
  private var items: Task<[String: Any], Never>?
  private var suggestedConversationId: String?
  private var page: UIViewController?
  private lazy var closeItem: UIBarButtonItem = {
    let item = UIBarButtonItem(
      systemItem: .close, primaryAction: UIAction { [weak self] _ in self?.cancel() })
    item.accessibilityIdentifier = "share-close"
    return item
  }()
  private lazy var backItem: UIBarButtonItem = {
    let item = UIBarButtonItem(
      primaryAction: UIAction(image: UIImage(systemName: "chevron.backward")) { _ in
        ShareExtensionBridge.tellBack()
      })
    item.accessibilityIdentifier = "share-back"
    return item
  }()
  private var ended = false
  private var bundleLoaded: NSObjectProtocol?
  private var renewal: DispatchSemaphore?

  override func viewDidLoad() {
    super.viewDidLoad()
    gate.start()
    gate.phase(.controller)
    if traitCollection.userInterfaceIdiom == .pad {
      preferredContentSize = CGSize(width: preferredContentSize.width, height: padSheetHeight)
    }
    ShareExtensionBridge.host = self
    ShareExtensionBridge.colorScheme = Self.colorScheme(of: UIScreen.main.traitCollection)
    registerForTraitChanges([UITraitUserInterfaceStyle.self]) { (self: Self, _: UITraitCollection) in
      self.tellTraits()
    }
    let inputs = (extensionContext?.inputItems as? [NSExtensionItem]) ?? []
    suggestedConversationId = (extensionContext?.intent as? INSendMessageIntent)?.conversationIdentifier
    items = Task { await SharedItems.read(inputs) }
    standPage()
  }

  override func viewWillTransition(
    to size: CGSize, with coordinator: UIViewControllerTransitionCoordinator
  ) {
    super.viewWillTransition(to: size, with: coordinator)
    coordinator.animate(alongsideTransition: nil) { [weak self] _ in self?.tellTraits() }
  }

  override func viewDidDisappear(_ animated: Bool) {
    super.viewDidDisappear(animated)
    gate.end()
  }

  private func standPage() {
    let delegate = ShareReactDelegate()
    let provider = (NSClassFromString("ShareDependencyProvider") as? NSObject.Type)?.init()
    delegate.dependencyProvider = (provider as? RCTAppDependencyProvider) ?? RCTAppDependencyProvider()
    let factory = ExpoReactNativeFactory(delegate: delegate)
    factoryDelegate = delegate
    self.factory = factory
    gate.phase(.factory)
    bundleLoaded = NotificationCenter.default.addObserver(
      forName: bundleLoadedNotice, object: nil, queue: .main
    ) { [weak self] _ in
      MainActor.assumeIsolated { self?.gate.phase(.bundle) }
    }

    let page = UIViewController()
    page.view = factory.rootViewFactory.view(withModuleName: pageModuleName, initialProperties: [:])
    gate.phase(.rootView)
    page.view.backgroundColor = .systemBackground

    page.navigationItem.largeTitleDisplayMode = .never
    page.navigationItem.leftBarButtonItem = closeItem
    self.page = page

    let navigation = ShareNavigationController(rootViewController: page)
    navigation.view.tintColor = .label
    addChild(navigation)
    navigation.view.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(navigation.view)
    NSLayoutConstraint.activate([
      navigation.view.topAnchor.constraint(equalTo: view.topAnchor),
      navigation.view.bottomAnchor.constraint(equalTo: view.bottomAnchor),
      navigation.view.leadingAnchor.constraint(equalTo: view.leadingAnchor),
      navigation.view.trailingAnchor.constraint(equalTo: view.trailingAnchor),
    ])
    navigation.didMove(toParent: self)
  }

  func sharedItems() async -> [String: Any] {
    await items?.value ?? [:]
  }

  func suggestedConversation() -> String? {
    suggestedConversationId
  }

  func snapshot() -> String? {
    AppGroupFiles.snapshot()
  }

  func accessToken() -> String? {
    ShareToken.read()
  }

  func accountTokens() -> String? {
    ShareToken.tokens()
  }

  func keepRenewed(_ tokens: String, token: String, expiresAt: Double) -> Bool {
    ShareToken.keepRenewed(tokens, token: token, expiresAt: expiresAt)
  }

  func renewalBegan() {
    let done = DispatchSemaphore(value: 0)
    renewal = done
    ProcessInfo.processInfo.performExpiringActivity(withReason: "Renewing the sign-in") {
      @Sendable expired in
      if expired { done.signal() } else { done.wait() }
    }
  }

  func renewalEnded() {
    renewal?.signal()
    renewal = nil
    if ended { tearDown() }
  }

  func picture(_ address: String) -> String? {
    SharedItems.picture(address)?.base64EncodedString()
  }

  func keepDraft(_ json: String, pictures: [String]) -> Bool {
    let kept = pictures.compactMap(SharedItems.picture)
    return kept.count == pictures.count && AppGroupFiles.keep(json, pictures: kept)
  }

  func donateManager(
    conversationId: String,
    agentId: String,
    name: String,
    character: String,
    color: String,
    emoji: String?,
    glyph: String?
  ) async {
    await ManagerSuggestion.donate(
      conversationId: conversationId,
      agentId: agentId,
      name: name,
      character: character,
      color: color,
      emoji: emoji,
      glyph: glyph
    )
  }

  func setBar(title: String, close: String, back: String?, hidden: Bool) {
    page?.navigationItem.title = title
    closeItem.accessibilityLabel = close
    backItem.accessibilityLabel = back
    page?.navigationItem.leftBarButtonItem = back == nil ? closeItem : backItem
    page?.navigationController?.setNavigationBarHidden(hidden, animated: false)
  }

  func drawn() {
    gate.drawn()
    tellTraits()
  }

  private func tellTraits() {
    ShareExtensionBridge.colorScheme = Self.colorScheme(of: view.traitCollection)
    NotificationCenter.default.post(
      name: appearanceChanged, object: self, userInfo: [appearanceTraitsKey: view.traitCollection])
  }

  private static func colorScheme(of traits: UITraitCollection) -> String {
    traits.userInterfaceStyle == .dark ? "dark" : "light"
  }

  func finish() {
    guard !ended else { return }
    ended = true
    extensionContext?.completeRequest(returningItems: nil)
    tearDown()
  }

  func cancel() {
    guard !ended else { return }
    ended = true
    extensionContext?.cancelRequest(
      withError: NSError(domain: NSCocoaErrorDomain, code: NSUserCancelledError))
    tearDown()
  }

  private func tearDown() {
    guard renewal == nil else { return }
    gate.end()
    if let bundleLoaded { NotificationCenter.default.removeObserver(bundleLoaded) }
    items?.cancel()
    SharedItems.removePictures()
    page?.view = UIView()
    factory = nil
    factoryDelegate = nil
    if ShareExtensionBridge.host === self { ShareExtensionBridge.host = nil }
  }
}
