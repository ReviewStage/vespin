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

private final class WordsTextView: UITextView {
  var onResign: (() -> Void)?

  override func resignFirstResponder() -> Bool {
    let resigned = super.resignFirstResponder()
    if resigned { onResign?() }
    return resigned
  }
}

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

  var fontFamily: String? {
    didSet { applyLook() }
  }

  var fontWeight: Double? {
    didSet { applyLook() }
  }

  var lineHeight: CGFloat? {
    didSet { applyLook() }
  }

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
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

  private func applyLook() {
    let font = resolvedFont()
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

  private func fontWeightRaw() -> CGFloat {
    switch fontWeight ?? 400 {
    case ..<350: return UIFont.Weight.light.rawValue
    case ..<450: return UIFont.Weight.regular.rawValue
    case ..<550: return UIFont.Weight.medium.rawValue
    case ..<650: return UIFont.Weight.semibold.rawValue
    default: return UIFont.Weight.bold.rawValue
    }
  }

  private func startIfReady() {
    guard stage == .waiting, let window, !words.isEmpty, bounds.width > 0 else { return }
    guard textView.becomeFirstResponder() else { return }
    textView.selectedRange = NSRange(location: 0, length: (words as NSString).length)
    stage = .selecting
    addOutsideTap(to: window)
    DispatchQueue.main.async { [weak self] in self?.raiseEditMenu() }
  }

  private func raiseEditMenu() {
    guard stage == .selecting else { return }
    let target = selectionTarget()
    editMenu.presentEditMenu(
      with: UIEditMenuConfiguration(identifier: nil, sourcePoint: CGPoint(x: target.midX, y: target.minY)))
  }

  private func selectionTarget() -> CGRect {
    let selected = textView.selectedTextRange.map { range in
      textView.selectionRects(for: range).map(\.rect).reduce(CGRect.null) { $0.union($1) }
    } ?? .null
    let whole = selected.isNull ? textView.bounds : selected
    guard let window else { return whole }
    let shown = whole.intersection(textView.convert(window.bounds, from: window))
    return shown.isNull || shown.isEmpty ? whole : shown
  }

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
    DispatchQueue.main.async { [weak self] in self?.end() }
  }

  func textViewDidChangeSelection(_ textView: UITextView) {
    guard stage == .selecting, textView.selectedRange.length == 0 else { return }
    end()
  }

  func editMenuInteraction(
    _ interaction: UIEditMenuInteraction,
    targetRectFor configuration: UIEditMenuConfiguration
  ) -> CGRect {
    selectionTarget()
  }

  func gestureRecognizer(
    _ gestureRecognizer: UIGestureRecognizer,
    shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer
  ) -> Bool {
    true
  }
}
