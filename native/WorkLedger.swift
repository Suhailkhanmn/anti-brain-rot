import Foundation

enum WorkPhase: String, Codable {
    case working
    case waiting
    case finished
}

enum PlayPresentation: String, Codable {
    case idle
    case playing
    case attention
    case dismissed
    case ready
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

struct CompletionNotice: Codable, Equatable {
    let session: String
    let turn: String
}

struct GameUpdate: Encodable {
    let context: WorkContext
    let notice: CompletionNotice?
    let pendingCount: Int

    enum CodingKeys: String, CodingKey { case context, notice, pendingCount }

    func encode(to encoder: Encoder) throws {
        var values: KeyedEncodingContainer<CodingKeys> = encoder.container(keyedBy: CodingKeys.self)
        try values.encode(context, forKey: .context)
        try values.encode(notice, forKey: .notice)
        try values.encode(pendingCount, forKey: .pendingCount)
    }
}

/** Keeps overlapping Codex turns independent so one completion cannot close another task's game. */
struct WorkLedger: Codable {
    private(set) var tasks: [WorkContext] = []
    private(set) var presentation: PlayPresentation = .idle
    private var completed: WorkContext?
    private(set) var completionNotices: [CompletionNotice] = []

    var update: GameUpdate? {
        guard let context: WorkContext = current else { return nil }
        return GameUpdate(context: context, notice: tasks.isEmpty ? completionNotices.last : nil, pendingCount: tasks.isEmpty ? completionNotices.count : 0)
    }

    var current: WorkContext? {
        let active: [WorkContext] = tasks.filter({ $0.state == .working })
        guard var context: WorkContext = active.last else {
            if let task: WorkContext = tasks.last { return task }
            if let completed { return completed }
            return completionNotices.last.map({ WorkContext(session: $0.session, turn: $0.turn, seconds: nil, state: .finished) })
        }
        context.seconds = active.compactMap({ $0.seconds }).max()
        return context
    }
    private var needsAttention: Bool { tasks.contains(where: { $0.state == .waiting }) }

    mutating func start(_ session: String, _ turn: String) -> PresentationChange {
        if tasks.contains(where: { $0.session == session && $0.turn == turn }) { return .none }
        completionNotices.removeAll(where: { $0.session == session })
        if completed?.session == session { completed = nil }
        tasks.removeAll(where: { $0.session == session })
        tasks.append(WorkContext(session: session, turn: turn, seconds: nil, state: .working))
        if (presentation == .ready || presentation == .dismissed) && !needsAttention {
            presentation = .playing
            return .open
        }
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
        guard var context: WorkContext = remove(session, turn) else { return .none }
        context.state = .finished
        completed = context
        completionNotices.append(CompletionNotice(session: session, turn: turn))
        if tasks.isEmpty {
            if presentation == .playing {
                presentation = .ready
                return .refresh
            }
            presentation = .idle
            return .refresh
        }
        return continueRemainingWork()
    }

    mutating func cancel(_ session: String, _ turn: String) -> PresentationChange {
        guard remove(session, turn) != nil else { return .none }
        if tasks.isEmpty {
            if presentation == .playing && !completionNotices.isEmpty {
                presentation = .ready
                return .refresh
            }
            let change: PresentationChange = presentation == .playing ? .hide : .none
            presentation = .idle
            return change
        }
        return continueRemainingWork()
    }

    private mutating func continueRemainingWork() -> PresentationChange {
        if presentation == .attention && !needsAttention {
            presentation = .playing
            return .open
        }
        return .refresh
    }

    mutating func dismiss() { presentation = tasks.isEmpty ? .idle : .dismissed }

    /** Acknowledge only notices the user has seen; later completions remain pending. */
    mutating func acknowledgeCompletion(_ session: String, _ turn: String) {
        guard let index: Int = completionNotices.firstIndex(of: CompletionNotice(session: session, turn: turn)) else { return }
        completionNotices.removeFirst(index + 1)
    }

    mutating func acknowledgeAllCompletions() { completionNotices.removeAll() }

    mutating func present() -> PresentationChange {
        guard current != nil, !needsAttention else { return .none }
        presentation = current?.state == .finished ? .ready : .playing
        return .open
    }

    private mutating func remove(_ session: String, _ turn: String) -> WorkContext? {
        guard let context: WorkContext = tasks.last(where: { $0.session == session && ($0.turn == turn || turn == "session-end") }) else { return nil }
        tasks.removeAll(where: { $0.session == session && ($0.turn == turn || turn == "session-end") })
        return context
    }

    mutating func clear() {
        tasks.removeAll()
        completed = nil
        completionNotices.removeAll()
        presentation = .idle
    }
}
