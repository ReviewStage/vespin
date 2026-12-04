import SwiftUI
import UIKit

private let padSheetHeight: CGFloat = 480

final class ShareViewController: UIViewController {
  private let gate = ShareGate()

  override func viewDidLoad() {
    super.viewDidLoad()
    gate.start()
    gate.phase(.controller)
    if traitCollection.userInterfaceIdiom == .pad {
      preferredContentSize = CGSize(width: preferredContentSize.width, height: padSheetHeight)
    }
    let items = (extensionContext?.inputItems as? [NSExtensionItem]) ?? []
    let sheet = ShareSheet(
      model: ShareSheetModel(snapshot: AppGroupFiles.snapshot()),
      items: items,
      finish: { [weak self] in
        self?.gate.end()
        self?.extensionContext?.completeRequest(returningItems: nil)
      },
      cancel: { [weak self] in
        self?.gate.end()
        self?.extensionContext?.cancelRequest(
          withError: NSError(domain: NSCocoaErrorDomain, code: NSUserCancelledError))
      })
    let hosting = UIHostingController(rootView: sheet)
    addChild(hosting)
    hosting.view.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(hosting.view)
    NSLayoutConstraint.activate([
      hosting.view.topAnchor.constraint(equalTo: view.topAnchor),
      hosting.view.bottomAnchor.constraint(equalTo: view.bottomAnchor),
      hosting.view.leadingAnchor.constraint(equalTo: view.leadingAnchor),
      hosting.view.trailingAnchor.constraint(equalTo: view.trailingAnchor),
    ])
    hosting.didMove(toParent: self)
    gate.phase(.rootView)
  }

  override func viewDidAppear(_ animated: Bool) {
    super.viewDidAppear(animated)
    // Note that the sheet's first frame stands once its view appears, the same moment the React Native sheet's page reported, so the two cold starts compare.
    DispatchQueue.main.async { [weak self] in self?.gate.drawn() }
  }

  override func viewDidDisappear(_ animated: Bool) {
    super.viewDidDisappear(animated)
    gate.end()
  }
}
