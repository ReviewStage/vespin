import Foundation

struct ShareService {
  let origin: URL
  let headers: [String: String]
}

private final class NoRedirects: NSObject, URLSessionTaskDelegate {
  func urlSession(
    _ session: URLSession, task: URLSessionTask,
    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest
  ) async -> URLRequest? {
    nil
  }
}

enum ShareSend {
  private static let limit: Duration = .seconds(20)
  private static let limitPerPicture: Duration = .seconds(10)
  private static let session = URLSession(configuration: .ephemeral)

  static func send(
    _ draft: ShareDraft, to chief: ShareChief, service: ShareService, token: String, clientKey: String
  ) async -> Bool {
    var body: [String: Any] = ["text": draft.prompt, "clientKey": clientKey]
    if !draft.pictures.isEmpty {
      body["attachments"] = draft.pictures.enumerated().map { index, picture in
        ["name": "Picture \(index + 1)", "mediaType": "image/jpeg", "data": picture.jpeg.base64EncodedString()]
      }
    }
    let wait = limit + limitPerPicture * draft.pictures.count
    guard let data = try? JSONSerialization.data(withJSONObject: body) else { return false }
    var request = URLRequest(
      url: service.origin.appendingPathComponent("/api/agents/\(chief.id)/chat-messages"))
    request.httpMethod = "POST"
    request.httpBody = data
    for (name, value) in service.headers { request.setValue(value, forHTTPHeaderField: name) }
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
    return await withTaskGroup(of: Bool.self) { group in
      group.addTask { await post(request) }
      group.addTask {
        try? await Task.sleep(for: wait)
        return false
      }
      let first = await group.next() ?? false
      group.cancelAll()
      return first
    }
  }

  private static func post(_ request: URLRequest) async -> Bool {
    guard let (_, response) = try? await session.data(for: request, delegate: NoRedirects()),
      let status = (response as? HTTPURLResponse)?.statusCode
    else { return false }
    return (200..<300).contains(status)
  }
}
