import ExpoModulesCore
import UIKit

final class MenuButtonView: ExpoView {
  let onPressPlace = EventDispatcher()

  let button = UIButton(type: .custom)

  var menu = "" {
    didSet {
      guard menu != oldValue else { return }
      button.menu = treeUIMenu(menu) { [weak self] place in self?.onPressPlace(["path": place]) }
    }
  }

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    button.showsMenuAsPrimaryAction = true
    button.isAccessibilityElement = true
    addSubview(button)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    button.frame = bounds
  }
}
