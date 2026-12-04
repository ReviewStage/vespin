import ExpoModulesCore
import QuickLook
import UIKit

private final class PreviewItem: NSObject, QLPreviewItem {
  let previewItemURL: URL?
  let previewItemTitle: String?

  init(url: URL, title: String?) {
    previewItemURL = url
    previewItemTitle = title
  }
}

private final class Preview: NSObject, QLPreviewControllerDataSource, QLPreviewControllerDelegate {
  let item: PreviewItem
  let onDismiss: (Preview) -> Void

  init(item: PreviewItem, onDismiss: @escaping (Preview) -> Void) {
    self.item = item
    self.onDismiss = onDismiss
  }

  func numberOfPreviewItems(in controller: QLPreviewController) -> Int { 1 }

  func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem {
    item
  }

  func previewControllerDidDismiss(_ controller: QLPreviewController) {
    onDismiss(self)
  }

  func previewController(_ controller: QLPreviewController, transitionViewFor item: QLPreviewItem) -> UIView? {
    nil
  }
}

private func keyWindow() -> UIWindow? {
  let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
  let front = scenes.filter { $0.activationState == .foregroundActive }
  return front.flatMap(\.windows).first(where: \.isKeyWindow)
    ?? scenes.flatMap(\.windows).first(where: \.isKeyWindow)
}

private func topmost(_ window: UIWindow) -> UIViewController? {
  var top = window.rootViewController
  while let shown = top?.presentedViewController, !shown.isBeingDismissed { top = shown }
  return top
}

public final class QuickLookModule: Module {
  private var shown: [Preview] = []

  public func definition() -> ModuleDefinition {
    Name("QuickLook")

    AsyncFunction("preview") { (uri: String, title: String?) -> Bool in
      guard let url = URL(string: uri), url.isFileURL else { return false }
      let item = PreviewItem(url: url, title: title)

      guard QLPreviewController.canPreview(item) else {
        NSLog("Quick Look can't read the file it was asked to open.")
        return false
      }

      guard let window = keyWindow(), let presenter = topmost(window) else {
        NSLog("Quick Look found no window to stand over.")
        return false
      }

      guard presenter.viewIfLoaded?.window != nil, presenter.presentedViewController == nil else {
        NSLog(
          "Quick Look would not be presented over %@ (in a window: %@), which presents %@.",
          String(describing: type(of: presenter)),
          presenter.viewIfLoaded?.window == nil ? "no" : "yes",
          presenter.presentedViewController.map { String(describing: type(of: $0)) } ?? "nothing"
        )
        return false
      }

      let preview = Preview(item: item) { [weak self] closed in
        self?.shown.removeAll { $0 === closed }
      }
      let controller = QLPreviewController()
      controller.dataSource = preview
      controller.delegate = preview
      controller.modalPresentationStyle = .fullScreen
      controller.preferredTransition = .coverVertical
      shown.append(preview)
      presenter.present(controller, animated: true) {
        NSLog("Quick Look stands over %@.", String(describing: type(of: presenter)))
      }

      return true
    }.runOnQueue(.main)
  }
}
