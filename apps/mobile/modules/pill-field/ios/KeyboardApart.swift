import UIKit

extension UITextView {
  func changeApartFromKeyboard(_ change: () -> Void) {
    inputDelegate?.textWillChange(self)
    change()
    inputDelegate?.textDidChange(self)
  }
}
