import Foundation
import Intents
import OSLog
import UIKit

enum ManagerSuggestion {
  private static let log = Logger(subsystem: "dev.vespin.ios", category: "share-suggestion")
  private static let avatarSide: CGFloat = 180
  private static let glyphScale: CGFloat = 0.7
  private static let emojiScale: CGFloat = 0.62
  private static let characterInsetRatio: CGFloat = 0.12
  private static let defaultCharacter = "ManagerFaces/ghost-rest-yellow"
  private static let defaultFill = "ManagerFaces/fill-yellow"

  @discardableResult
  static func donate(
    conversationId: String,
    agentId: String,
    name: String,
    character: String,
    color: String,
    emoji: String?,
    glyph: String?,
    at: Double? = nil
  ) async -> Bool {
    guard !conversationId.isEmpty, !agentId.isEmpty, !name.isEmpty else { return false }

    let image = avatarData(
      character: character, color: color, emoji: emoji, glyph: glyph
    ).map { INImage(imageData: $0) }

    let recipient = INPerson(
      personHandle: INPersonHandle(value: agentId, type: .unknown),
      nameComponents: nil,
      displayName: name,
      image: image,
      contactIdentifier: nil,
      customIdentifier: conversationId,
      isMe: false,
      suggestionType: .instantMessageAddress
    )

    let intent = INSendMessageIntent(
      recipients: [recipient],
      outgoingMessageType: .outgoingMessageText,
      content: nil,
      speakableGroupName: INSpeakableString(spokenPhrase: name),
      conversationIdentifier: conversationId,
      serviceName: nil,
      sender: nil,
      attachments: nil
    )

    if let image {
      intent.setImage(image, forParameterNamed: \.speakableGroupName)
    }

    let interaction = INInteraction(intent: intent, response: nil)
    interaction.direction = .outgoing
    interaction.groupIdentifier = conversationId
    if let at, at.isFinite, at > 0 {
      let when = min(Date(timeIntervalSince1970: at / 1000), Date())
      interaction.dateInterval = DateInterval(start: when, duration: 0)
    }

    do {
      try await interaction.donate()
      return true
    } catch {
      log.error("Manager suggestion donation failed: \(error.localizedDescription, privacy: .public)")
      return false
    }
  }

  static func deleteAll() async {
    do {
      try await INInteraction.deleteAll()
    } catch {
      log.error("Clearing manager suggestions failed: \(error.localizedDescription, privacy: .public)")
    }
  }

  private static func avatarData(
    character: String,
    color: String,
    emoji: String?,
    glyph: String?
  ) -> Data? {
    let traits = UITraitCollection(userInterfaceStyle: .light)
    let side = avatarSide
    let rect = CGRect(x: 0, y: 0, width: side, height: side)
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    format.opaque = false

    let renderer = UIGraphicsImageRenderer(size: rect.size, format: format)
    let rendered = renderer.image { _ in
      UIBezierPath(ovalIn: rect).addClip()

      if let glyphName = glyph.flatMap(pascalCase),
        let symbol = UIImage(named: glyphName, in: .main, compatibleWith: traits)
      {
        let fill = namedColor("ManagerFaces/fill-\(color)", traits: traits)
          ?? namedColor(defaultFill, traits: traits)
          ?? .systemGray5
        fill.setFill()
        UIRectFill(rect)

        let ink = namedColor("ManagerFaces/ink-\(color)", traits: traits)
          ?? UIColor.label.resolvedColor(with: traits)
        let tinted = symbol.withTintColor(ink, renderingMode: .alwaysOriginal)
        let inset = side * (1 - glyphScale) / 2
        let box = rect.insetBy(dx: inset, dy: inset)
        drawAspectFit(tinted, in: box)
      } else if let emoji, !emoji.isEmpty {
        let fill = namedColor("ManagerFaces/fill-\(color)", traits: traits)
          ?? namedColor(defaultFill, traits: traits)
          ?? .systemYellow
        fill.setFill()
        UIRectFill(rect)

        let attributes: [NSAttributedString.Key: Any] = [
          .font: UIFont.systemFont(ofSize: side * emojiScale)
        ]
        let text = emoji as NSString
        let size = text.size(withAttributes: attributes)
        let origin = CGPoint(x: (side - size.width) / 2, y: (side - size.height) / 2)
        text.draw(at: origin, withAttributes: attributes)
      } else {
        UIColor.white.setFill()
        UIRectFill(rect)

        let faceImage = UIImage(
          named: "ManagerFaces/\(character)-rest-\(color)", in: .main, compatibleWith: traits
        ) ?? UIImage(named: defaultCharacter, in: .main, compatibleWith: traits)
        if let faceImage {
          let box = rect.insetBy(dx: side * characterInsetRatio, dy: side * characterInsetRatio)
          drawAspectFit(faceImage, in: box)
        }
      }
    }

    return rendered.pngData()
  }

  private static func namedColor(_ name: String, traits: UITraitCollection) -> UIColor? {
    UIColor(named: name, in: .main, compatibleWith: traits)?.resolvedColor(with: traits)
  }

  private static func pascalCase(_ name: String) -> String? {
    guard !name.isEmpty else { return nil }
    let converted = name
      .split(separator: "-")
      .map { $0.prefix(1).uppercased() + $0.dropFirst() }
      .joined()
    return converted.isEmpty ? nil : converted
  }

  private static func drawAspectFit(_ image: UIImage, in bounds: CGRect) {
    let imageSize = image.size
    guard imageSize.width > 0, imageSize.height > 0 else {
      image.draw(in: bounds)
      return
    }
    let scale = min(bounds.width / imageSize.width, bounds.height / imageSize.height)
    let width = imageSize.width * scale
    let height = imageSize.height * scale
    let target = CGRect(
      x: bounds.midX - width / 2,
      y: bounds.midY - height / 2,
      width: width,
      height: height
    )
    image.draw(in: target)
  }
}
