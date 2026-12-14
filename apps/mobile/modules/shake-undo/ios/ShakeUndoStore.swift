import Foundation
import UIKit

let shakeUndoRequested = Notification.Name("dev.vespin.shake-undo.requested")

private final class UndoToken: NSObject {
  let id: String

  init(id: String) {
    self.id = id
  }
}

@MainActor
enum ShakeUndoStore {
  private static let maxEntries = 20
  private static var tokens: [String: UndoToken] = [:]
  private static var order: [String] = []
  private static weak var attachedManager: UndoManager?

  private static func activeUndoManager() -> UndoManager? {
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    let scene =
      scenes.first { $0.activationState == .foregroundActive }
      ?? scenes.first { $0.activationState == .foregroundInactive }
      ?? scenes.first
    let window = scene?.windows.first { $0.isKeyWindow } ?? scene?.windows.first
    return window?.undoManager
  }

  static func register(id: String, actionName: String) {
    guard let undoManager = activeUndoManager() else { return }
    withdraw(id: id)
    attachedManager = undoManager
    let token = UndoToken(id: id)
    tokens[id] = token
    order.append(id)
    while order.count > maxEntries {
      let oldest = order.removeFirst()
      if let dropped = tokens.removeValue(forKey: oldest) {
        attachedManager?.removeAllActions(withTarget: dropped)
        undoManager.removeAllActions(withTarget: dropped)
      }
    }
    undoManager.beginUndoGrouping()
    undoManager.registerUndo(withTarget: token) { target in
      MainActor.assumeIsolated {
        perform(id: target.id)
      }
    }
    undoManager.setActionName(actionName)
    undoManager.endUndoGrouping()
  }

  static func withdraw(id: String) {
    order.removeAll { $0 == id }
    guard let token = tokens.removeValue(forKey: id) else { return }
    attachedManager?.removeAllActions(withTarget: token)
    activeUndoManager()?.removeAllActions(withTarget: token)
  }

  static func clear() {
    let manager = attachedManager
    let current = activeUndoManager()
    for token in tokens.values {
      manager?.removeAllActions(withTarget: token)
      current?.removeAllActions(withTarget: token)
    }
    tokens.removeAll()
    order.removeAll()
  }

  private static func perform(id: String) {
    order.removeAll { $0 == id }
    guard tokens.removeValue(forKey: id) != nil else { return }
    NotificationCenter.default.post(
      name: shakeUndoRequested, object: nil, userInfo: ["id": id])
  }
}
