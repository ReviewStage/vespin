import SwiftUI
import UIKit

private let padSheetHeight: CGFloat = 480

final class ShareViewController: UIViewController {
  override func viewDidLoad() {
    super.viewDidLoad()
    if traitCollection.userInterfaceIdiom == .pad {
      preferredContentSize = CGSize(width: preferredContentSize.width, height: padSheetHeight)
    }
    let items = (extensionContext?.inputItems as? [NSExtensionItem]) ?? []
    let sheet = ShareSheet(
      model: ShareSheetModel(snapshot: AppGroupFiles.snapshot()),
      items: items,
      finish: { [weak self] in self?.extensionContext?.completeRequest(returningItems: nil) },
      cancel: { [weak self] in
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
  }
}
