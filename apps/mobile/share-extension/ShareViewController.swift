import SwiftUI
import UIKit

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
    DispatchQueue.main.async { [weak self] in self?.gate.drawn() }
  }

  override func viewDidDisappear(_ animated: Bool) {
    super.viewDidDisappear(animated)
    gate.end()
  }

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

  private func tearDown() {
    gate.end()
    reading?.cancel()
    SharedItems.removePictures()
  }
}
