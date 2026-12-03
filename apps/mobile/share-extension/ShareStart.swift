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

struct StartedTask {
  let taskId: String?
  let name: String?
  let agentId: String?
  let agentRefused: Bool
}

enum ShareStart {
  enum Outcome {
    case started(StartedTask)
    case notStarted
  }

  private static let path = "/api/tasks"
  private static let limit: Duration = .seconds(20)
  private static let limitPerPicture: Duration = .seconds(10)
  private static let session = URLSession(configuration: .ephemeral)

  static func start(_ draft: ShareDraft, service: ShareService, token: String, idempotencyKey: String)
    async -> Outcome
  {
    var agent: [String: Any] = ["idempotencyKey": idempotencyKey, "prompt": draft.prompt]
    if !draft.pictures.isEmpty {
      agent["attachments"] = draft.pictures.enumerated().map { index, picture in
        ["name": "Picture \(index + 1)", "mediaType": "image/jpeg", "data": picture.jpeg.base64EncodedString()]
      }
    }
    let wait = limit + limitPerPicture * draft.pictures.count
    var body: [String: Any] = ["planning": false, "agent": agent]
    if let workspaceId = draft.workspaceId { body["workspaceId"] = workspaceId }
    if let repository = draft.repository { body["repository"] = repository }
    guard let data = try? JSONSerialization.data(withJSONObject: body) else { return .notStarted }
    var request = URLRequest(url: service.origin.appendingPathComponent(path))
    request.httpMethod = "POST"
    request.httpBody = data
    for (name, value) in service.headers { request.setValue(value, forHTTPHeaderField: name) }
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
    return await withTaskGroup(of: Outcome.self) { group in
      group.addTask { await send(request) }
      group.addTask {
        try? await Task.sleep(for: wait)
        return .notStarted
      }
      let first = await group.next() ?? .notStarted
      group.cancelAll()
      return first
    }
  }

  private static func send(_ request: URLRequest) async -> Outcome {
    guard let (data, response) = try? await session.data(for: request, delegate: NoRedirects()),
      let status = (response as? HTTPURLResponse)?.statusCode, (200..<300).contains(status)
    else { return .notStarted }
    let answer = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
    let plan = answer?["plan"] as? [String: Any]
    let agent = answer?["agent"] as? [String: Any]
    return .started(
      StartedTask(
        taskId: plan?["id"] as? String, name: plan?["name"] as? String,
        agentId: agent?["id"] as? String, agentRefused: answer?["agentRefusal"] != nil))
  }
}
