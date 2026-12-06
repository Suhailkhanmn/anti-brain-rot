import Darwin
import Foundation

private func checked(_ condition: Bool) { precondition(condition) }

private func checked(_ condition: Bool, _ message: String) { precondition(condition, message) }

private struct ReceiptSummary: Decodable { let ranges: [ReceiptInterval] }
private struct ReceiptInterval: Decodable { let lower: UInt64; let upper: UInt64 }

private func requireRejection(_ operation: () throws -> Void) {
    do { try operation(); preconditionFailure("An invalid authentication operation succeeded") }
    catch { precondition(error is EventAuthenticationError || error is DecodingError) }
}

private func changedURL(_ url: URL, _ transform: ([URLQueryItem]) -> [URLQueryItem]) -> URL {
    var parts: URLComponents = URLComponents(url: url, resolvingAgainstBaseURL: false)!
    parts.queryItems = transform(parts.queryItems!)
    return parts.url!
}

private func snapshot(_ directory: URL) throws -> [String: Data] {
    let names: [String] = try FileManager.default.contentsOfDirectory(atPath: directory.path)
    return try Dictionary(uniqueKeysWithValues: names.map({ ($0, try Data(contentsOf: directory.appendingPathComponent($0))) }))
}

@main struct AuthenticationChecks {
    static func main() throws {
        let host: EventAuthenticationHost = EventAuthenticationHost(processID: 42, launchMicroseconds: 1_700_000_000_000_000)
        if CommandLine.arguments.count == 3, CommandLine.arguments[1] == "--sign" {
            let context: EventAuthenticationContext = EventAuthenticationContext(directory: URL(fileURLWithPath: CommandLine.arguments[2]), host: host)
            for index in 0..<10 {
                let event: AuthenticatedEvent = AuthenticatedEvent(action: "start", session: "parallel-\(getpid())", turn: "turn-\(index)", seconds: nil)
                print(try signedEventURL(event, context).absoluteString)
            }
            return
        }
        let directory: URL = FileManager.default.temporaryDirectory.appendingPathComponent("abr-auth-\(UUID().uuidString)", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: directory) }
        let context: EventAuthenticationContext = EventAuthenticationContext(directory: directory, host: host)
        let event: AuthenticatedEvent = AuthenticatedEvent(action: "start", session: "session-a", turn: "turn-a", seconds: nil)
        let first: URL = try signedEventURL(event, context)
        checked(try verifiedEvent(first, context) == event)
        let afterFirst: [String: Data] = try snapshot(directory)
        requireRejection { _ = try verifiedEvent(first, context) }
        checked(try snapshot(directory) == afterFirst, "Replay changed persistent state")

        let second: URL = try signedEventURL(AuthenticatedEvent(action: "estimate", session: "session-a", turn: "turn-a", seconds: 60), context)
        let beforeBad: [String: Data] = try snapshot(directory)
        let invalid: [URL] = [
            URL(string: "interlude-codex://start?session=external&turn=external")!,
            changedURL(second, { $0 + [URLQueryItem(name: "session", value: "duplicate")] }),
            changedURL(second, { $0 + [URLQueryItem(name: "unknown", value: "value")] }),
            changedURL(second, { $0.map({ $0.name == "session" ? URLQueryItem(name: "session", value: "bad/session") : $0 }) }),
            changedURL(second, { $0.map({ $0.name == "seconds" ? URLQueryItem(name: "seconds", value: "0") : $0 }) }),
            changedURL(second, { $0.map({ $0.name == "sig" ? URLQueryItem(name: "sig", value: String(repeating: "0", count: 64)) : $0 }) }),
            changedURL(second, { $0.map({ $0.name == "turn" ? URLQueryItem(name: "turn", value: "tampered") : $0 }) }),
            URL(string: second.absoluteString + "#fragment")!,
            URL(string: second.absoluteString.replacingOccurrences(of: "://estimate?", with: "://estimate/path?"))!,
            URL(string: second.absoluteString + "&padding=" + String(repeating: "x", count: 5000))!
        ]
        for url in invalid {
            requireRejection { _ = try verifiedEvent(url, context) }
            checked(try snapshot(directory) == beforeBad, "Rejected input changed persistent state")
        }
        checked(try verifiedEvent(second, context).seconds == 60, "Invalid requests consumed the real event")

        let queued: [URL] = try (0..<12).map({ index in try signedEventURL(AuthenticatedEvent(action: "resume", session: "queue", turn: "turn-\(index)", seconds: nil), context) })
        for url in queued.reversed() { _ = try verifiedEvent(url, context) }
        for url in queued { requireRejection { _ = try verifiedEvent(url, context) } }
        let receipt: Data = try Data(contentsOf: directory.appendingPathComponent("receipts.json"))
        let parsed: ReceiptSummary = try JSONDecoder().decode(ReceiptSummary.self, from: receipt)
        precondition(parsed.ranges.count == 1, "Adjacent receipts did not compact")

        let pending: URL = try signedEventURL(event, context)
        let key: URL = directory.appendingPathComponent("key")
        precondition(chmod(key.path, 0o644) == 0)
        requireRejection { _ = try verifiedEvent(pending, context) }
        precondition(chmod(key.path, 0o600) == 0)
        checked(try verifiedEvent(pending, context) == event)
        precondition(chmod(directory.path, 0o755) == 0)
        requireRejection { _ = try signedEventURL(event, context) }
        precondition(chmod(directory.path, 0o700) == 0)

        let children: [Process] = (0..<8).map({ _ in
            let child: Process = Process()
            child.executableURL = URL(fileURLWithPath: CommandLine.arguments[0])
            child.arguments = ["--sign", directory.path]
            child.standardOutput = Pipe()
            return child
        })
        for child in children { try child.run() }
        var parallel: [URL] = []
        for child in children {
            let data: Data = (child.standardOutput as! Pipe).fileHandleForReading.readDataToEndOfFile()
            child.waitUntilExit()
            precondition(child.terminationStatus == 0)
            let lines: [Substring] = String(decoding: data, as: UTF8.self).split(separator: "\n")
            parallel.append(contentsOf: lines.map({ URL(string: String($0))! }))
        }
        precondition(parallel.count == 80)
        let sequences: [String] = parallel.map({ URLComponents(url: $0, resolvingAgainstBaseURL: false)!.queryItems!.first(where: { $0.name == "seq" })!.value! })
        precondition(Set(sequences).count == 80, "Concurrent helpers reused a signing sequence")
        for url in parallel.reversed() { _ = try verifiedEvent(url, context) }
        for action in ["start", "wait", "resume", "finish", "cancel"] {
            let lifecycle: AuthenticatedEvent = AuthenticatedEvent(action: action, session: "lifecycle", turn: "turn", seconds: nil)
            let url: URL = try signedEventURL(lifecycle, context)
            checked(try verifiedEvent(url, context) == lifecycle)
        }
        requireRejection { _ = try signedEventURL(AuthenticatedEvent(action: "unknown", session: "valid", turn: "valid", seconds: nil), context) }
        requireRejection { _ = try signedEventURL(AuthenticatedEvent(action: "finish", session: "valid", turn: "valid", seconds: 60), context) }
        requireRejection { _ = try signedEventURL(AuthenticatedEvent(action: "start", session: String(repeating: "a", count: 200), turn: "valid", seconds: nil), context) }
        for name in ["key", "lock", "signing.json", "receipts.json"] {
            var information: stat = stat()
            precondition(lstat(directory.appendingPathComponent(name).path, &information) == 0)
            precondition(information.st_mode & 0o7777 == 0o600)
        }
        let orderedStart: URL = try signedEventURL(event, context)
        let orderedFinish: URL = try signedEventURL(AuthenticatedEvent(action: "finish", session: event.session, turn: event.turn, seconds: nil), context)
        let receivedFinish: VerifiedLifecycleEvent = try verifiedLifecycleEvent(orderedFinish, context)
        let receivedStart: VerifiedLifecycleEvent = try verifiedLifecycleEvent(orderedStart, context)
        precondition(receivedFinish.sequence > receivedStart.sequence)
        precondition(receivedFinish.host == host && receivedStart.host == host)
        precondition(receivedFinish.event.action == "finish" && receivedStart.event == event)
        let oldKey: Data = try Data(contentsOf: key)
        let relaunched: EventAuthenticationContext = EventAuthenticationContext(directory: directory, host: host)
        requireRejection { _ = try verifiedEvent(parallel[0], relaunched) }
        let nextHost: EventAuthenticationContext = EventAuthenticationContext(directory: directory, host: EventAuthenticationHost(processID: 42, launchMicroseconds: host.launchMicroseconds + 1))
        let beforeEpoch: [String: Data] = try snapshot(directory)
        requireRejection { _ = try verifiedEvent(pending, nextHost) }
        checked(try snapshot(directory) == beforeEpoch)
        let newURL: URL = try signedEventURL(event, nextHost)
        checked(try verifiedEvent(newURL, nextHost) == event)
        checked(try Data(contentsOf: key) == oldKey, "Host restart rotated install credentials")
        let absent: URL = directory.appendingPathComponent("absent")
        requireRejection { _ = try verifiedEvent(newURL, EventAuthenticationContext(directory: absent, host: nextHost.host)) }
        precondition(!FileManager.default.fileExists(atPath: absent.path), "Verification created a store")
        print("PASS authentication: spoof/tamper/shape/replay, durable receipts, host epoch, private storage, 80 concurrent signatures, no rejection writes")
    }
}
