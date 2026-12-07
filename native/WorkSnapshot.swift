import Foundation

struct WorkSnapshot: Codable {
    let version: Int
    let hostProcessID: Int32
    let hostLaunchDate: Date?
    let work: WorkLedger
    let opening: OpeningGate
    let sequencer: LifecycleSequencer?
}

enum WorkSnapshotError: Error {
    case oversized
}

/** Work events need a durable atomic file, independent from the preference daemon's process caches. */
func writeWorkSnapshot(_ snapshot: WorkSnapshot, _ url: URL) throws {
    let manager: FileManager = FileManager.default
    let directory: URL = url.deletingLastPathComponent()
    try manager.createDirectory(at: directory, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
    try manager.setAttributes([.posixPermissions: 0o700], ofItemAtPath: directory.path)
    let data: Data = try JSONEncoder().encode(snapshot)
    guard data.count <= 33_554_432 else { throw WorkSnapshotError.oversized }
    try data.write(to: url, options: .atomic)
    try manager.setAttributes([.posixPermissions: 0o600], ofItemAtPath: url.path)
}

func readWorkSnapshot(_ url: URL) throws -> WorkSnapshot? {
    do {
        let attributes: [FileAttributeKey: Any] = try FileManager.default.attributesOfItem(atPath: url.path)
        guard let size: NSNumber = attributes[.size] as? NSNumber, size.intValue <= 33_554_432 else { throw WorkSnapshotError.oversized }
        return try JSONDecoder().decode(WorkSnapshot.self, from: Data(contentsOf: url))
    } catch let error as CocoaError where error.code == .fileReadNoSuchFile || error.code == .fileNoSuchFile { return nil }
}

func removeWorkSnapshot(_ url: URL) throws {
    do { try FileManager.default.removeItem(at: url) }
    catch let error as CocoaError where error.code == .fileReadNoSuchFile || error.code == .fileNoSuchFile { return }
}
