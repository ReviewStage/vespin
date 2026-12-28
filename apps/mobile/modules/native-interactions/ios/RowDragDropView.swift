import ExpoModulesCore
import UIKit
import UniformTypeIdentifiers

enum RowDropTakes: String, Enumerable {
  case anything
  case link

  var types: [UTType] {
    switch self {
    case .anything: rowDropTypes
    case .link: [.url]
    }
  }
}

final class RowDragDropView: ExpoView, UIDragInteractionDelegate {
  let onTargeted = EventDispatcher()
  let onDropped = EventDispatcher()

  var link: URL? {
    didSet { hold(drag, link != nil) }
  }

  var takes: RowDropTakes? {
    didSet {
      if let takes { target.accepts = takes.types }
      hold(drop, takes != nil)
    }
  }

  private let target = RowDropTarget()
  private lazy var drop = UIDropInteraction(delegate: target)
  private lazy var drag: UIDragInteraction = {
    let drag = UIDragInteraction(delegate: self)
    drag.isEnabled = true
    return drag
  }()

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    target.onTargeted = { [weak self] targeted in self?.onTargeted(["targeted": targeted]) }
    target.onDrop = { [weak self] event in self?.onDropped(event) }
  }

  private func hold(_ interaction: any UIInteraction, _ held: Bool) {
    let holds = interactions.contains { $0 === interaction }
    if held, !holds { addInteraction(interaction) }
    if !held, holds { removeInteraction(interaction) }
  }

  func dragInteraction(_ interaction: UIDragInteraction, itemsForBeginning session: any UIDragSession) -> [UIDragItem] {
    guard let link else { return [] }
    return [UIDragItem(itemProvider: NSItemProvider(object: link as NSURL))]
  }

  func dragInteraction(_ interaction: UIDragInteraction, sessionWillBegin session: any UIDragSession) {
    cancelReactPresses(above: self)
  }
}
