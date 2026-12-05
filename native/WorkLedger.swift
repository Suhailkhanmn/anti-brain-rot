import Foundation

enum WorkPhase: String, Codable {
    case working
    case waiting
}

enum PlayPresentation: String {
    case idle
    case playing
    case attention
    case dismissed
}

enum PresentationChange: Equatable {
    case open
    case refresh
    case hide
    case none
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
    private(set) var presentation: PlayPresentation = .idle

    var current: WorkContext? {
        let active: [WorkContext] = tasks.filter({ $0.state == .working })
        guard var context: WorkContext = active.last else { return nil }
        context.seconds = active.compactMap({ $0.seconds }).max()
        return context
    }
    private var needsAttention: Bool { tasks.contains(where: { $0.state == .waiting }) }

    mutating func start(_ session: String, _ turn: String) -> PresentationChange {
        if tasks.contains(where: { $0.session == session && $0.turn == turn }) { return .none }
        tasks.removeAll(where: { $0.session == session })
        tasks.append(WorkContext(session: session, turn: turn, seconds: nil, state: .working))
        if presentation == .idle || (presentation == .attention && !needsAttention) {
            presentation = .playing
            return .open
        }
        return .refresh
    }

    mutating func estimate(_ session: String, _ turn: String, _ seconds: Int) {
        guard let index: Int = tasks.firstIndex(where: { $0.session == session && $0.turn == turn }) else { return }
        tasks[index].seconds = seconds
    }

    mutating func wait(_ session: String, _ turn: String) -> PresentationChange {
        guard let index: Int = tasks.firstIndex(where: { $0.session == session && $0.turn == turn }) else { return .none }
        tasks[index].state = .waiting
        guard presentation == .playing else { return .none }
        presentation = .attention
        return .hide
    }

    /** A new model request means the tool or approval boundary has ended and this turn is working again. */
    mutating func resume(_ session: String, _ turn: String) -> PresentationChange {
        guard let index: Int = tasks.firstIndex(where: { $0.session == session && $0.turn == turn }), tasks[index].state == .waiting else { return .none }
        tasks[index].state = .working
        if presentation == .attention && !needsAttention {
            presentation = .playing
            return .open
        }
        return .refresh
    }

    mutating func finish(_ session: String, _ turn: String) -> PresentationChange {
        let previousCount: Int = tasks.count
        tasks.removeAll(where: { $0.session == session && ($0.turn == turn || turn == "session-end") })
        guard tasks.count != previousCount else { return .none }
        if tasks.isEmpty {
            let change: PresentationChange = presentation == .playing ? .hide : .none
            presentation = .idle
            return change
        }
        if presentation == .attention && !needsAttention {
            presentation = .playing
            return .open
        }
        return .refresh
    }

    mutating func dismiss() { presentation = tasks.isEmpty ? .idle : .dismissed }

    mutating func present() -> PresentationChange {
        guard current != nil, !needsAttention else { return .none }
        presentation = .playing
        return .open
    }

    mutating func clear() {
        tasks.removeAll()
        presentation = .idle
    }
}
