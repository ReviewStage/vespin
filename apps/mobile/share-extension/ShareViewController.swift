// ShareViewController.swift -- the share extension's principal class: the system's share sheet hands it what was shared, and it stands the share page, drawn in SwiftUI (`SharePage.swift`), under the system's own bar.
//
// It reads what was shared and the snapshot the app left as the page stands,
// and stands the bar as the app's stack stands it: the title, the system's
// search field stacked under it, and the close button, which cancels. The
// page sends, keeps a draft for the app where a send did not go, and ends the
// sheet once every place took the share. No public API opens the app from an
// extension, so the way back is the notification and the draft.

import SwiftUI
import UIKit

/// How tall the sheet asks to stand on an iPad, in points: the places to tick over the composer, rather than a form sheet's default.
private let padSheetHeight: CGFloat = 640

final class ShareViewController: UIViewController, UISearchResultsUpdating {
  private let gate = ShareGate()
  private var reading: Task<Void, Never>?
  private var model: SharePageModel?
  private var ended = false

  override func viewDidLoad() {
    super.viewDidLoad()
    gate.start()
    gate.phase(.controller)
    // Note that an iPhone's share sheet stands at the system's own height, while an iPad's form sheet takes the height its controller asks for.
    if traitCollection.userInterfaceIdiom == .pad {
      preferredContentSize = CGSize(width: preferredContentSize.width, height: padSheetHeight)
    }
    let model = SharePageModel { [weak self] in self?.finish() }
    self.model = model
    standPage(model)
    let inputs = (extensionContext?.inputItems as? [NSExtensionItem]) ?? []
    reading = Task { @MainActor in
      let shared = await SharedItems.read(inputs)
      model.read(shared, snapshot: AppGroupFiles.snapshot())
    }
  }

  override func viewDidAppear(_ animated: Bool) {
    super.viewDidAppear(animated)
    // Note that the sheet's cold start is measured to the first frame its page drew, its bar and list before what was shared lands.
    DispatchQueue.main.async { [weak self] in self?.gate.drawn() }
  }

  override func viewDidDisappear(_ animated: Bool) {
    super.viewDidDisappear(animated)
    // Note that a sheet swiped away ends here, with neither finish nor cancel, and leaves a send still out to keep its draft for the app before the system ends the process.
    gate.end()
  }

  /// The page in a navigation controller of its own, under the system's bar with its search field and close button.
  private func standPage(_ model: SharePageModel) {
    let page = UIHostingController(rootView: SharePage(model: model))
    page.navigationItem.title = SharePage.barTitle
    let search = UISearchController(searchResultsController: nil)
    search.searchResultsUpdater = self
    search.obscuresBackgroundDuringPresentation = false
    search.hidesNavigationBarDuringPresentation = false
    search.searchBar.placeholder = SharePage.searchPrompt
    page.navigationItem.searchController = search
    page.navigationItem.hidesSearchBarWhenScrolling = false
    page.navigationItem.preferredSearchBarPlacement = .stacked
    page.navigationItem.largeTitleDisplayMode = .never
    let close = UIBarButtonItem(
      systemItem: .close, primaryAction: UIAction { [weak self] _ in self?.cancel() })
    close.accessibilityLabel = SharePage.closeLabel
    close.accessibilityIdentifier = ShareTestId.close
    page.navigationItem.leftBarButtonItem = close

    let navigation = UINavigationController(rootViewController: page)
    // Note that the bar's buttons wear the ink, as the app's stack tints its own.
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
    gate.phase(.rootView)
  }

  func updateSearchResults(for searchController: UISearchController) {
    model?.search = searchController.searchBar.text ?? ""
  }

  private func finish() {
    guard !ended else { return }
    ended = true
    extensionContext?.completeRequest(returningItems: nil)
    tearDown()
  }

  private func cancel() {
    guard !ended else { return }
    ended = true
    extensionContext?.cancelRequest(
      withError: NSError(domain: NSCocoaErrorDomain, code: NSUserCancelledError))
    tearDown()
  }

  /// Logs the sheet's measurements, and lets what was shared go.
  private func tearDown() {
    gate.end()
    reading?.cancel()
    SharedItems.removePictures()
  }
}
