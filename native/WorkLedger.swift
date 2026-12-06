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

enum WorkStatus: String, Codable {
    case idle
    case working
    case attention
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
    let status: WorkStatus
    let context: WorkContext?
    let estimatedSeconds: Int?
    let activeCount: Int
    let waitingCount: Int
    let notice: CompletionNotice?
    let pendingCount: Int

    enum CodingKeys: String, CodingKey { case status, context, estimatedSeconds, activeCount, waitingCount, notice, pendingCount }

    func encode(to encoder: Encoder) throws {
        var values: KeyedEncodingContainer<CodingKeys> = encoder.container(keyedBy: CodingKeys.self)
        try values.encode(status, forKey: .status)
        try values.encode(context, forKey: .context)
        try values.encode(estimatedSeconds, forKey: .estimatedSeconds)
        try values.encode(activeCount, forKey: .activeCount)
        try values.encode(waitingCount, forKey: .waitingCount)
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
    private var visibleCompletion: CompletionNotice?

    enum CodingKeys: String, CodingKey { case tasks, presentation, completed, completionNotices }

    var update: GameUpdate {
        let working: [WorkContext] = tasks.filter({ $0.state == .working })
        let waitingCount: Int = tasks.filter({ $0.state == .waiting }).count
        let status: WorkStatus = waitingCount > 0 ? .attention : !working.isEmpty ? .working : completionNotices.isEmpty ? .idle : .ready
        return GameUpdate(status: status, context: current, estimatedSeconds: working.compactMap({ $0.seconds }).max(), activeCount: tasks.count, waitingCount: waitingCount, notice: tasks.isEmpty ? completionNotices.last : nil, pendingCount: tasks.isEmpty ? completionNotices.count : 0)
    }

    var current: WorkContext? {
        if let active: WorkContext = tasks.last(where: { $0.state == .working }) { return active }
        if let task: WorkContext = tasks.last { return task }
        guard let completed, completionNotices.contains(CompletionNotice(session: completed.session, turn: completed.turn)) else { return nil }
        return completed
    }
    private var needsAttention: Bool { tasks.contains(where: { $0.state == .waiting }) }

    mutating func start(_ session: String, _ turn: String) -> PresentationChange {
        if tasks.contains(where: { $0.session == session && $0.turn == turn }) { return .none }
        visibleCompletion = nil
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
            presentation = completionNotices.isEmpty ? .idle : .ready
            return .refresh
        }
        if presentation == .attention && !needsAttention { presentation = .playing }
        return .refresh
    }

    private mutating func continueRemainingWork() -> PresentationChange {
        if presentation == .attention && !needsAttention {
            presentation = .playing
            return .open
        }
        return .refresh
    }

    mutating func dismiss() { presentation = tasks.isEmpty ? .idle : .dismissed }

    /** Record a receipt only after the native owner confirms the eligible notice was visible. */
    mutating func confirmCompletionVisible(_ session: String, _ turn: String) {
        let notice: CompletionNotice = CompletionNotice(session: session, turn: turn)
        guard tasks.isEmpty, completionNotices.last == notice else { return }
        visibleCompletion = notice
    }

    /** Acknowledge a confirmed visible boundary without clearing held or later notices. */
    mutating func acknowledgeVisibleCompletion(_ session: String, _ turn: String) {
        let notice: CompletionNotice = CompletionNotice(session: session, turn: turn)
        guard tasks.isEmpty, visibleCompletion == notice, let index: Int = completionNotices.firstIndex(of: notice) else { return }
        completionNotices.removeFirst(index + 1)
        visibleCompletion = nil
        if completionNotices.isEmpty { completed = nil }
    }

    mutating func acknowledgeVisibleCompletions() {
        guard let visibleCompletion else { return }
        acknowledgeVisibleCompletion(visibleCompletion.session, visibleCompletion.turn)
    }

    mutating func present() -> PresentationChange {
        guard current != nil || !completionNotices.isEmpty, !needsAttention else { return .none }
        presentation = tasks.isEmpty ? completionNotices.isEmpty ? .idle : .ready : .playing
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
        visibleCompletion = nil
        presentation = .idle
    }
}
