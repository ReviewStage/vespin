// SelectableWordsModule.swift -- a message's words selected whole in place, as Messages' Select selects a bubble's: UIKit's own text view, read-only, every word selected the moment it stands, with the selection's handles and the system's edit menu over it.
//
// `@repo/ui-native`'s `MessageWords` stands this view in a message's words'
// place once its menu's Select text is pressed. A drag of either handle
// narrows the selection, and the edit menu holds what the system offers on
// selected words (Copy, Look Up, Translate, Share). The selection ends, and
// the view tells JavaScript so (`onEnd`), once it is let go: a tap in the
// words outside it, a tap anywhere outside the words, or another view taking
// the focus.
//
// Note that it is UIKit's text view rather than React Native's read-only
// `TextInput`, because React Native focuses no `TextInput` whose `editable`
// is false and tells a read-only one's focus to nobody, so its words stood
// with nothing selected; and that the edit menu is presented through UIKit's
// own `UIEditMenuInteraction`, since a selection set from code raises no menu
// of its own. The menu's items are the ones the system suggests for the text
// view, never a list of ours.

import ExpoModulesCore
import UIKit

public final class SelectableWordsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("SelectableWords")

    View(SelectableWordsView.self) {
      Events("onEnd")

      Prop("words") { (view: SelectableWordsView, words: String) in
        view.words = words
      }

      Prop("fontSize") { (view: SelectableWordsView, size: Double) in
        view.fontSize = CGFloat(size)
      }

      Prop("color") { (view: SelectableWordsView, color: UIColor?) in
        view.color = color ?? .label
      }

      Prop("fontFamily") { (view: SelectableWordsView, family: String?) in
        view.fontFamily = family
      }

      Prop("fontWeight") { (view: SelectableWordsView, weight: Double?) in
        view.fontWeight = weight
      }

      Prop("lineHeight") { (view: SelectableWordsView, height: Double?) in
        view.lineHeight = height.map { CGFloat($0) }
      }
    }
  }
}

/// The text view the words stand in, which says when it lets the focus go.
private final class WordsTextView: UITextView {
  var onResign: (() -> Void)?

  override func resignFirstResponder() -> Bool {
    let resigned = super.resignFirstResponder()
    if resigned { onResign?() }
    return resigned
  }
}

/// Where the view stands: waiting to stand in a window with its words, selecting them, or let go.
private enum Stage {
  case waiting
  case selecting
  case ended
}

final class SelectableWordsView: ExpoView, UITextViewDelegate, UIEditMenuInteractionDelegate,
  UIGestureRecognizerDelegate
{
  let onEnd = EventDispatcher()

  private let textView = WordsTextView()
  private lazy var editMenu = UIEditMenuInteraction(delegate: self)
  private var stage = Stage.waiting
  /// The tap anywhere in the window that lets the selection go, as a tap outside a Messages bubble does.
  private var outsideTap: UITapGestureRecognizer?

  var words = "" {
    didSet {
      applyLook()
      startIfReady()
    }
  }

  var fontSize: CGFloat = UIFont.labelFontSize {
    didSet { applyLook() }
  }

  var color: UIColor = .label {
    didSet { applyLook() }
  }

  /// The family the words stand in, the app's embedded face; the system's where none is named or it is missing.
  var fontFamily: String? {
    didSet { applyLook() }
  }

  /// Their weight as CSS numbers it (400 regular, 500 medium), which Bold Text steps a custom face up by.
  var fontWeight: Double? {
    didSet { applyLook() }
  }

  /// How tall each line stands, in points, as the words drawn before them stood; the face's own where none is named.
  var lineHeight: CGFloat? {
    didSet { applyLook() }
  }

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    // Note that the words stand with no inset of the text view's own, so they stand where the words drawn before them stood.
    textView.isEditable = false
    textView.isSelectable = true
    textView.isScrollEnabled = false
    textView.backgroundColor = .clear
    textView.textContainerInset = .zero
    textView.textContainer.lineFragmentPadding = 0
    textView.delegate = self
    textView.onResign = { [weak self] in self?.end() }
    textView.addInteraction(editMenu)
    addSubview(textView)
    applyLook()
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    textView.frame = bounds
    startIfReady()
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window == nil {
      dropOutsideTap()
    } else {
      startIfReady()
    }
  }

  // MARK: - Selecting

  private func applyLook() {
    let font = resolvedFont()
    // Note that the words are set with the line height the drawn words stood at, centered in it as React Native centers them, so they stand where those stood as the selection starts.
    var attributes: [NSAttributedString.Key: Any] = [.font: font, .foregroundColor: color]
    if let lineHeight {
      let paragraph = NSMutableParagraphStyle()
      paragraph.minimumLineHeight = lineHeight
      paragraph.maximumLineHeight = lineHeight
      attributes[.paragraphStyle] = paragraph
      attributes[.baselineOffset] = (lineHeight - font.lineHeight) / 2
    }
    textView.attributedText = NSAttributedString(string: words, attributes: attributes)
  }

  /// The family at the size and weight named, or the system's face at that size where none is named or the family is not installed.
  private func resolvedFont() -> UIFont {
    let weight = UIFont.Weight(rawValue: fontWeightRaw())
    guard let fontFamily else { return .systemFont(ofSize: fontSize, weight: weight) }
    let descriptor = UIFontDescriptor(fontAttributes: [
      .family: fontFamily,
      .traits: [UIFontDescriptor.TraitKey.weight: weight.rawValue],
    ])
    let font = UIFont(descriptor: descriptor, size: fontSize)
    return font.familyName == fontFamily ? font : .systemFont(ofSize: fontSize, weight: weight)
  }

  /// A CSS weight as UIKit's weight scale, regular where none is named.
  private func fontWeightRaw() -> CGFloat {
    switch fontWeight ?? 400 {
    case ..<350: return UIFont.Weight.light.rawValue
    case ..<450: return UIFont.Weight.regular.rawValue
    case ..<550: return UIFont.Weight.medium.rawValue
    case ..<650: return UIFont.Weight.semibold.rawValue
    default: return UIFont.Weight.bold.rawValue
    }
  }

  /// Selects every word, its handles drawn, and raises the edit menu over them, once the view stands laid out in a window with words to select.
  private func startIfReady() {
    guard stage == .waiting, let window, !words.isEmpty, bounds.width > 0 else { return }
    // Note that the stage turns only once the words stand selected, so the caret the focus opens with ends nothing.
    guard textView.becomeFirstResponder() else { return }
    textView.selectedRange = NSRange(location: 0, length: (words as NSString).length)
    stage = .selecting
    addOutsideTap(to: window)
    // Note that the menu is raised once the selection is drawn, so it stands over the selected words.
    DispatchQueue.main.async { [weak self] in self?.raiseEditMenu() }
  }

  private func raiseEditMenu() {
    guard stage == .selecting else { return }
    let target = selectionTarget()
    editMenu.presentEditMenu(
      with: UIEditMenuConfiguration(identifier: nil, sourcePoint: CGPoint(x: target.midX, y: target.minY)))
  }

  /// The selected words' bounds in the text view, cut to what the window shows of them, so a message taller than the screen raises its menu where it can be seen.
  private func selectionTarget() -> CGRect {
    let selected = textView.selectedTextRange.map { range in
      textView.selectionRects(for: range).map(\.rect).reduce(CGRect.null) { $0.union($1) }
    } ?? .null
    let whole = selected.isNull ? textView.bounds : selected
    guard let window else { return whole }
    let shown = whole.intersection(textView.convert(window.bounds, from: window))
    return shown.isNull || shown.isEmpty ? whole : shown
  }

  /// Lets the selection go, and tells JavaScript, once.
  private func end() {
    guard stage == .selecting else { return }
    stage = .ended
    dropOutsideTap()
    editMenu.dismissMenu()
    if textView.isFirstResponder { _ = textView.resignFirstResponder() }
    onEnd()
  }

  private func addOutsideTap(to window: UIWindow) {
    let tap = UITapGestureRecognizer(target: self, action: #selector(tappedWindow(_:)))
    // Note that the tap takes nothing from the view under it, so the tap that lets the selection go still presses what it lands on.
    tap.cancelsTouchesInView = false
    tap.delegate = self
    window.addGestureRecognizer(tap)
    outsideTap = tap
  }

  private func dropOutsideTap() {
    guard let outsideTap else { return }
    outsideTap.view?.removeGestureRecognizer(outsideTap)
    self.outsideTap = nil
  }

  @objc private func tappedWindow(_ tap: UITapGestureRecognizer) {
    guard !textView.bounds.contains(tap.location(in: textView)) else { return }
    // Note that the selection is let go after the tap is handled, so an edit menu item it pressed, such as Copy, still acts on the words.
    DispatchQueue.main.async { [weak self] in self?.end() }
  }

  // MARK: - UITextViewDelegate

  // Note that a tap in the words outside the selection collapses it to a caret, which lets it go, as it does in Messages.
  func textViewDidChangeSelection(_ textView: UITextView) {
    guard stage == .selecting, textView.selectedRange.length == 0 else { return }
    end()
  }

  // MARK: - UIEditMenuInteractionDelegate

  func editMenuInteraction(
    _ interaction: UIEditMenuInteraction,
    targetRectFor configuration: UIEditMenuConfiguration
  ) -> CGRect {
    selectionTarget()
  }

  // MARK: - UIGestureRecognizerDelegate

  func gestureRecognizer(
    _ gestureRecognizer: UIGestureRecognizer,
    shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer
  ) -> Bool {
    true
  }
}
