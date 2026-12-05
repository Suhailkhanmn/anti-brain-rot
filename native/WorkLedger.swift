import Foundation

enum WorkPhase: String, Codable {
    case working
    case waiting
}

struct WorkContext: Codable, Equatable {
    let session: String
    let turn: String
    var seconds: Int?
    var state: WorkPhase

    enum CodingKeys: String, CodingKey { case session, turn, seconds, state }

    func encode(to encoder: Encoder) throws {
        var values: KeyedEncodingContainer<CodingKeys> = encoder.container(keyedBy: CodingKeys.self)
        try values.encode(session, forKey: .session)
        try values.encode(turn, forKey: .turn)
        try values.encode(seconds, forKey: .seconds)
        try values.encode(state, forKey: .state)
    }
}

/** Keeps overlapping Codex turns independent so one completion cannot close another task's game. */
struct WorkLedger {
    private(set) var tasks: [WorkContext] = []

    var current: WorkContext? { tasks.last(where: { $0.state == .working }) }

    mutating func start(_ session: String, _ turn: String) -> Bool {
        if tasks.contains(where: { $0.session == session && $0.turn == turn }) { return false }
        tasks.removeAll(where: { $0.session == session })
        tasks.append(WorkContext(session: session, turn: turn, seconds: nil, state: .working))
        return true
    }

    mutating func estimate(_ session: String, _ turn: String, _ seconds: Int) {
        guard let index: Int = tasks.firstIndex(where: { $0.session == session && $0.turn == turn }) else { return }
        tasks[index].seconds = seconds
    }

    mutating func wait(_ session: String, _ turn: String) -> Bool {
        guard let index: Int = tasks.firstIndex(where: { $0.session == session && $0.turn == turn }) else { return false }
        tasks[index].state = .waiting
        return true
    }

    mutating func finish(_ session: String, _ turn: String) -> Bool {
        let previousCount: Int = tasks.count
        tasks.removeAll(where: { $0.session == session && ($0.turn == turn || turn == "session-end") })
        return tasks.count != previousCount
    }

    mutating func clear() { tasks.removeAll() }
}
