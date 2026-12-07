import AppKit
import CryptoKit
import Darwin
import Foundation

struct AuthenticatedEvent: Equatable, Sendable {
    let action: String
    let session: String
    let turn: String
    let seconds: Int?
}

struct EventAuthenticationHost: Codable, Equatable, Sendable {
    let processID: Int32
    let launchMicroseconds: Int64
}

struct VerifiedLifecycleEvent: Equatable, Sendable {
    let event: AuthenticatedEvent
    let sequence: UInt64
    let host: EventAuthenticationHost
}

struct EventAuthenticationContext: Sendable {
    let directory: URL
    let host: EventAuthenticationHost
}

enum EventAuthenticationError: Error, CustomStringConvertible {
    case invalidEnvelope
    case invalidSignature
    case staleHost
    case replay
    case hostUnavailable
    case credentialsUnavailable
    case invalidStorage
    case receiptCapacity
    case storageFailure(String, Int32)

    var description: String {
        switch self {
        case .invalidEnvelope: return "Invalid lifecycle authentication envelope."
        case .invalidSignature: return "Lifecycle authentication failed."
        case .staleHost: return "Lifecycle event belongs to a different Codex process."
        case .replay: return "Lifecycle event was already received."
        case .hostUnavailable: return "Open Codex desktop before sending an Anti Brain Rot lifecycle event."
        case .credentialsUnavailable: return "Lifecycle credentials are unavailable. Run the installed Anti Brain Rot helper again."
        case .invalidStorage: return "Lifecycle authentication storage must be owned by this user with private permissions."
        case .receiptCapacity: return "Lifecycle receipt storage is full. Finish queued work or restart Codex before trying again."
        case .storageFailure(let operation, let code): return "Lifecycle authentication storage failed during \(operation) (errno \(code))."
        }
    }
}

private struct EventEnvelope: Codable {
    let version: Int
    let event: EventFields
    let host: EventAuthenticationHost
    let sequence: UInt64
}

private struct EventFields: Codable {
    let action: String
    let session: String
    let turn: String
    let seconds: Int?

    enum CodingKeys: String, CodingKey { case action, session, turn, seconds }

    func encode(to encoder: Encoder) throws {
        var container: KeyedEncodingContainer<CodingKeys> = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(action, forKey: .action)
        try container.encode(session, forKey: .session)
        try container.encode(turn, forKey: .turn)
        try container.encode(seconds, forKey: .seconds)
    }
}

private struct SigningState: Codable {
    let host: EventAuthenticationHost
    let lastSequence: UInt64
}

private struct ReceiptRange: Codable {
    let lower: UInt64
    let upper: UInt64
}

private struct ReceiptState: Codable {
    let host: EventAuthenticationHost
    let ranges: [ReceiptRange]
}

private let maximumEventURLBytes: Int = 4096
private let maximumReceiptRanges: Int = 4096
private let maximumStoreBytes: Int = 262144

private func productionAuthenticationContext() throws -> EventAuthenticationContext {
    guard let identifier: String = Bundle.main.bundleIdentifier,
          !identifier.isEmpty, identifier.utf8.allSatisfy({ (45...46).contains($0) || (48...57).contains($0) || (65...90).contains($0) || (97...122).contains($0) }),
          let support: URL = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first else {
        throw EventAuthenticationError.credentialsUnavailable
    }
    let applications: [NSRunningApplication] = NSRunningApplication.runningApplications(withBundleIdentifier: "com.openai.codex")
    guard applications.count == 1, let application: NSRunningApplication = applications.first,
          let launched: Date = application.launchDate, application.processIdentifier > 0 else {
        throw EventAuthenticationError.hostUnavailable
    }
    let host: EventAuthenticationHost = EventAuthenticationHost(processID: application.processIdentifier, launchMicroseconds: Int64((launched.timeIntervalSince1970 * 1_000_000).rounded()))
    return EventAuthenticationContext(directory: support.appendingPathComponent(identifier, isDirectory: true).appendingPathComponent("EventAuthentication", isDirectory: true), host: host)
}

/// Signs a bounded lifecycle event for the current Codex process using this app bundle's private install key.
func signedEventURL(_ event: AuthenticatedEvent) throws -> URL {
    try signedEventURL(event, productionAuthenticationContext())
}

/// Verifies an external URL and durably records its receipt before the caller mutates application state.
/// This prevents external spoofing, not malicious software already executing as the same user.
func verifiedEvent(_ url: URL) throws -> AuthenticatedEvent {
    try verifiedLifecycleEvent(url).event
}

/// Returns authenticated ordering metadata so the domain ledger can reject late transitions after terminal events.
func verifiedLifecycleEvent(_ url: URL) throws -> VerifiedLifecycleEvent {
    try verifiedLifecycleEvent(url, productionAuthenticationContext())
}

private func validateEvent(_ event: AuthenticatedEvent) throws {
    let actions: Set<String> = ["start", "estimate", "finish", "cancel", "wait", "resume", "question", "question-async", "approval"]
    guard actions.contains(event.action), validEventIdentifier(event.session), validEventIdentifier(event.turn) else { throw EventAuthenticationError.invalidEnvelope }
    if event.action == "estimate" {
        guard let seconds: Int = event.seconds, (5...14400).contains(seconds) else { throw EventAuthenticationError.invalidEnvelope }
    } else if event.seconds != nil { throw EventAuthenticationError.invalidEnvelope }
}

private func validEventIdentifier(_ value: String) -> Bool {
    !value.isEmpty && value.utf8.count < 200 && value.utf8.allSatisfy({ (48...57).contains($0) || (65...90).contains($0) || (97...122).contains($0) || [45, 58, 95].contains($0) })
}

private func encodedEnvelope(_ envelope: EventEnvelope) throws -> Data {
    let encoder: JSONEncoder = JSONEncoder()
    encoder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
    return try encoder.encode(envelope)
}

private func privateDirectory(_ directory: URL) throws {
    var information: stat = stat()
    guard lstat(directory.path, &information) == 0 else { throw EventAuthenticationError.storageFailure("directory inspection", errno) }
    guard information.st_mode & S_IFMT == S_IFDIR, information.st_uid == geteuid(), information.st_mode & 0o7777 == 0o700 else { throw EventAuthenticationError.invalidStorage }
}

private func privateFile(_ descriptor: Int32) throws {
    var information: stat = stat()
    guard fstat(descriptor, &information) == 0 else { throw EventAuthenticationError.storageFailure("file inspection", errno) }
    guard information.st_mode & S_IFMT == S_IFREG, information.st_uid == geteuid(), information.st_mode & 0o7777 == 0o600, information.st_nlink == 1 else { throw EventAuthenticationError.invalidStorage }
}

private func prepareSigningStore(_ directory: URL) throws {
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
    try privateDirectory(directory)
    let descriptor: Int32 = open(directory.appendingPathComponent("lock").path, O_RDWR | O_CREAT | O_NOFOLLOW | O_CLOEXEC, 0o600)
    guard descriptor >= 0 else { throw EventAuthenticationError.storageFailure("lock preparation", errno) }
    defer { close(descriptor) }
    try privateFile(descriptor)
}

private func withAuthenticationLock<T>(_ directory: URL, _ operation: () throws -> T) throws -> T {
    try privateDirectory(directory)
    let descriptor: Int32 = open(directory.appendingPathComponent("lock").path, O_RDWR | O_NOFOLLOW | O_CLOEXEC)
    guard descriptor >= 0 else { throw EventAuthenticationError.storageFailure("lock open", errno) }
    defer { close(descriptor) }
    try privateFile(descriptor)
    while flock(descriptor, LOCK_EX) != 0 {
        if errno != EINTR { throw EventAuthenticationError.storageFailure("lock acquisition", errno) }
    }
    defer { flock(descriptor, LOCK_UN) }
    return try operation()
}

private func readPrivateFile(_ directory: URL, _ name: String, _ limit: Int) throws -> Data? {
    let descriptor: Int32 = open(directory.appendingPathComponent(name).path, O_RDONLY | O_NOFOLLOW | O_CLOEXEC)
    if descriptor < 0 {
        if errno == ENOENT { return nil }
        throw EventAuthenticationError.storageFailure("file read open", errno)
    }
    defer { close(descriptor) }
    try privateFile(descriptor)
    var output: Data = Data()
    var buffer: [UInt8] = [UInt8](repeating: 0, count: 4096)
    while true {
        let count: Int = read(descriptor, &buffer, buffer.count)
        if count == 0 { break }
        if count < 0 {
            if errno == EINTR { continue }
            throw EventAuthenticationError.storageFailure("file read", errno)
        }
        guard output.count + count <= limit else { throw EventAuthenticationError.invalidStorage }
        output.append(contentsOf: buffer.prefix(count))
    }
    return output
}

private func writePrivateFile(_ data: Data, _ directory: URL, _ name: String) throws {
    let temporary: URL = directory.appendingPathComponent(".write-\(UUID().uuidString)")
    let descriptor: Int32 = open(temporary.path, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW | O_CLOEXEC, 0o600)
    guard descriptor >= 0 else { throw EventAuthenticationError.storageFailure("temporary file open", errno) }
    defer { close(descriptor); unlink(temporary.path) }
    try data.withUnsafeBytes { (bytes: UnsafeRawBufferPointer) in
        guard let address: UnsafeRawPointer = bytes.baseAddress else { throw EventAuthenticationError.invalidStorage }
        var offset: Int = 0
        while offset < bytes.count {
            let count: Int = write(descriptor, address.advanced(by: offset), bytes.count - offset)
            if count < 0 && errno == EINTR { continue }
            guard count > 0 else { throw EventAuthenticationError.storageFailure("file write", errno) }
            offset += count
        }
    }
    guard fsync(descriptor) == 0 else { throw EventAuthenticationError.storageFailure("file sync", errno) }
    guard rename(temporary.path, directory.appendingPathComponent(name).path) == 0 else { throw EventAuthenticationError.storageFailure("file replacement", errno) }
    let parent: Int32 = open(directory.path, O_RDONLY | O_DIRECTORY | O_CLOEXEC)
    guard parent >= 0 else { throw EventAuthenticationError.storageFailure("directory sync open", errno) }
    defer { close(parent) }
    guard fsync(parent) == 0 else { throw EventAuthenticationError.storageFailure("directory sync", errno) }
}

private func existingAuthenticationKey(_ directory: URL) throws -> SymmetricKey? {
    guard let data: Data = try readPrivateFile(directory, "key", 32) else { return nil }
    guard data.count == 32 else { throw EventAuthenticationError.invalidStorage }
    return SymmetricKey(data: data)
}

private func signingAuthenticationKey(_ directory: URL) throws -> SymmetricKey {
    if let key: SymmetricKey = try existingAuthenticationKey(directory) { return key }
    let key: SymmetricKey = SymmetricKey(size: .bits256)
    let data: Data = key.withUnsafeBytes({ Data($0) })
    try writePrivateFile(data, directory, "key")
    return key
}

private func verificationAuthenticationKey(_ directory: URL) throws -> SymmetricKey {
    guard let key: SymmetricKey = try existingAuthenticationKey(directory) else { throw EventAuthenticationError.credentialsUnavailable }
    return key
}

func signedEventURL(_ event: AuthenticatedEvent, _ context: EventAuthenticationContext) throws -> URL {
    try validateEvent(event)
    guard context.host.processID > 0, context.host.launchMicroseconds > 0 else { throw EventAuthenticationError.hostUnavailable }
    try prepareSigningStore(context.directory)
    return try withAuthenticationLock(context.directory) {
        let key: SymmetricKey = try signingAuthenticationKey(context.directory)
        let saved: SigningState? = try readPrivateFile(context.directory, "signing.json", maximumStoreBytes).map({ try JSONDecoder().decode(SigningState.self, from: $0) })
        let previous: UInt64 = saved.flatMap({ $0.host == context.host ? $0.lastSequence : nil }) ?? 0
        guard previous < UInt64.max else { throw EventAuthenticationError.receiptCapacity }
        let sequence: UInt64 = previous + 1
        let envelope: EventEnvelope = EventEnvelope(version: 1, event: EventFields(action: event.action, session: event.session, turn: event.turn, seconds: event.seconds), host: context.host, sequence: sequence)
        let signature: Data = Data(HMAC<SHA256>.authenticationCode(for: try encodedEnvelope(envelope), using: key))
        var components: URLComponents = URLComponents()
        components.scheme = "interlude-codex"
        components.host = event.action
        components.queryItems = [URLQueryItem(name: "v", value: "1"), URLQueryItem(name: "session", value: event.session), URLQueryItem(name: "turn", value: event.turn), URLQueryItem(name: "pid", value: String(context.host.processID)), URLQueryItem(name: "launch", value: String(context.host.launchMicroseconds)), URLQueryItem(name: "seq", value: String(sequence)), URLQueryItem(name: "sig", value: signature.map({ String(format: "%02x", $0) }).joined())]
        if let seconds: Int = event.seconds { components.queryItems?.append(URLQueryItem(name: "seconds", value: String(seconds))) }
        guard let url: URL = components.url, url.absoluteString.utf8.count <= maximumEventURLBytes else { throw EventAuthenticationError.invalidEnvelope }
        try writePrivateFile(try JSONEncoder().encode(SigningState(host: context.host, lastSequence: sequence)), context.directory, "signing.json")
        return url
    }
}

private func parseEnvelope(_ url: URL) throws -> (EventEnvelope, Data) {
    guard url.absoluteString.utf8.count <= maximumEventURLBytes,
          let parts: URLComponents = URLComponents(url: url, resolvingAgainstBaseURL: false), parts.scheme == "interlude-codex", let action: String = parts.host,
          parts.path.isEmpty, parts.fragment == nil, parts.user == nil, parts.password == nil, parts.port == nil,
          let items: [URLQueryItem] = parts.queryItems else { throw EventAuthenticationError.invalidEnvelope }
    let expected: Set<String> = action == "estimate" ? ["v", "session", "turn", "pid", "launch", "seq", "sig", "seconds"] : ["v", "session", "turn", "pid", "launch", "seq", "sig"]
    guard items.count == expected.count, Set(items.map({ $0.name })) == expected, items.allSatisfy({ $0.value != nil }) else { throw EventAuthenticationError.invalidEnvelope }
    let values: [String: String] = Dictionary(uniqueKeysWithValues: items.map({ ($0.name, $0.value!) }))
    guard values["v"] == "1", let session: String = values["session"], let turn: String = values["turn"],
          let pidText: String = values["pid"], let pid: Int32 = Int32(pidText), pid > 0, String(pid) == pidText,
          let launchText: String = values["launch"], let launch: Int64 = Int64(launchText), launch > 0, String(launch) == launchText,
          let sequenceText: String = values["seq"], let sequence: UInt64 = UInt64(sequenceText), sequence > 0, String(sequence) == sequenceText,
          let signatureText: String = values["sig"], signatureText.utf8.count == 64, signatureText.utf8.allSatisfy({ (48...57).contains($0) || (97...102).contains($0) }) else { throw EventAuthenticationError.invalidEnvelope }
    let seconds: Int? = values["seconds"].flatMap(Int.init)
    if let raw: String = values["seconds"] { guard let seconds, String(seconds) == raw else { throw EventAuthenticationError.invalidEnvelope } }
    let event: AuthenticatedEvent = AuthenticatedEvent(action: action, session: session, turn: turn, seconds: seconds)
    try validateEvent(event)
    let bytes: [UInt8] = Array(signatureText.utf8)
    var signature: Data = Data()
    for offset in stride(from: 0, to: bytes.count, by: 2) {
        guard let byte: UInt8 = UInt8(String(decoding: bytes[offset..<(offset + 2)], as: UTF8.self), radix: 16) else { throw EventAuthenticationError.invalidEnvelope }
        signature.append(byte)
    }
    return (EventEnvelope(version: 1, event: EventFields(action: action, session: session, turn: turn, seconds: seconds), host: EventAuthenticationHost(processID: pid, launchMicroseconds: launch), sequence: sequence), signature)
}

private func admittingReceipt(_ sequence: UInt64, _ ranges: [ReceiptRange]) throws -> [ReceiptRange] {
    guard ranges.count <= maximumReceiptRanges else { throw EventAuthenticationError.invalidStorage }
    var previous: UInt64 = 0
    for range in ranges {
        guard range.lower > previous, range.lower <= range.upper else { throw EventAuthenticationError.invalidStorage }
        if (range.lower...range.upper).contains(sequence) { throw EventAuthenticationError.replay }
        previous = range.upper
    }
    let sorted: [ReceiptRange] = (ranges + [ReceiptRange(lower: sequence, upper: sequence)]).sorted(by: { $0.lower < $1.lower })
    var merged: [ReceiptRange] = []
    for range in sorted {
        if let last: ReceiptRange = merged.last, last.upper < UInt64.max && range.lower == last.upper + 1 {
            merged[merged.count - 1] = ReceiptRange(lower: last.lower, upper: range.upper)
        } else { merged.append(range) }
    }
    guard merged.count <= maximumReceiptRanges else { throw EventAuthenticationError.receiptCapacity }
    return merged
}

func verifiedEvent(_ url: URL, _ context: EventAuthenticationContext) throws -> AuthenticatedEvent {
    try verifiedLifecycleEvent(url, context).event
}

func verifiedLifecycleEvent(_ url: URL, _ context: EventAuthenticationContext) throws -> VerifiedLifecycleEvent {
    let (envelope, signature): (EventEnvelope, Data) = try parseEnvelope(url)
    guard envelope.host == context.host else { throw EventAuthenticationError.staleHost }
    return try withAuthenticationLock(context.directory) {
        let key: SymmetricKey = try verificationAuthenticationKey(context.directory)
        guard HMAC<SHA256>.isValidAuthenticationCode(signature, authenticating: try encodedEnvelope(envelope), using: key) else { throw EventAuthenticationError.invalidSignature }
        let saved: ReceiptState? = try readPrivateFile(context.directory, "receipts.json", maximumStoreBytes).map({ try JSONDecoder().decode(ReceiptState.self, from: $0) })
        let ranges: [ReceiptRange] = saved.flatMap({ $0.host == context.host ? $0.ranges : nil }) ?? []
        let next: ReceiptState = ReceiptState(host: context.host, ranges: try admittingReceipt(envelope.sequence, ranges))
        try writePrivateFile(try JSONEncoder().encode(next), context.directory, "receipts.json")
        return VerifiedLifecycleEvent(event: AuthenticatedEvent(action: envelope.event.action, session: envelope.event.session, turn: envelope.event.turn, seconds: envelope.event.seconds), sequence: envelope.sequence, host: envelope.host)
    }
}
