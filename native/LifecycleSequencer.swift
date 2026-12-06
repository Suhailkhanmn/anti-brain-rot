import Foundation

enum LifecycleAction: String, Codable {
    case start, estimate, wait, resume, finish, cancel
}

struct LifecycleSignal: Codable, Equatable {
    let action: LifecycleAction
    let session: String
    let turn: String
    let seconds: Int?
}

private struct PhaseSignal: Codable {
    let action: LifecycleAction
    let sequence: UInt64
}

private struct EstimateSignal: Codable {
    let seconds: Int
    let sequence: UInt64
}

private struct TaskSignals: Codable {
    var start: UInt64?
    var phase: PhaseSignal?
    var estimate: EstimateSignal?
    var terminal: UInt64?
}

private struct SessionSignals: Codable {
    var latestStart: UInt64
    var latestTurn: String?
    var cancelledThrough: UInt64
}

enum LifecycleSequenceError: Error {
    case invalidSignal
    case trackingCapacity
}

/** Orders domain effects without assuming that separate helper processes deliver URLs in order. */
struct LifecycleSequencer: Codable {
    private var tasks: [OpeningTask: TaskSignals] = [:]
    private var sessions: [String: SessionSignals] = [:]

    init() {}

    /** Legacy snapshots contain genuine active work but no transport watermark. Zero precedes every authenticated sequence. */
    init(restoring activeTasks: [WorkContext]) {
        for task: WorkContext in activeTasks {
            let key: OpeningTask = OpeningTask(session: task.session, turn: task.turn)
            tasks[key] = TaskSignals(start: 0, phase: PhaseSignal(action: task.state == .waiting ? .wait : .resume, sequence: 0), estimate: task.seconds.map({ EstimateSignal(seconds: $0, sequence: 0) }), terminal: nil)
            sessions[task.session] = SessionSignals(latestStart: 0, latestTurn: task.turn, cancelledThrough: 0)
        }
    }

    mutating func accept(_ signal: LifecycleSignal, _ sequence: UInt64) throws -> [LifecycleSignal] {
        guard sequence > 0 else { throw LifecycleSequenceError.invalidSignal }
        let key: OpeningTask = OpeningTask(session: signal.session, turn: signal.turn)
        if tasks[key] == nil && tasks.count >= 16_384 { throw LifecycleSequenceError.trackingCapacity }
        var session: SessionSignals = sessions[signal.session] ?? SessionSignals(latestStart: 0, latestTurn: nil, cancelledThrough: 0)
        if signal.turn == "session-end" && signal.action == .cancel {
            guard sequence > session.cancelledThrough else { return [] }
            session.cancelledThrough = sequence
            sessions[signal.session] = session
            let matching: [OpeningTask] = tasks.keys.filter({ $0.session == signal.session })
            for task: OpeningTask in matching {
                if let start: UInt64 = tasks[task]?.start, start <= sequence { tasks[task]?.terminal = sequence }
            }
            return session.latestStart <= sequence ? [signal] : []
        }
        guard sequence > session.cancelledThrough else { return [] }
        var task: TaskSignals = tasks[key] ?? TaskSignals(start: nil, phase: nil, estimate: nil, terminal: nil)
        switch signal.action {
        case .start:
            guard task.start == nil, task.terminal == nil, sequence > session.latestStart else { return [] }
            task.start = sequence
            session.latestStart = sequence
            session.latestTurn = signal.turn
            tasks[key] = task
            sessions[signal.session] = session
            var effects: [LifecycleSignal] = [signal]
            if let estimate: EstimateSignal = task.estimate, estimate.sequence > sequence {
                effects.append(LifecycleSignal(action: .estimate, session: signal.session, turn: signal.turn, seconds: estimate.seconds))
            }
            if let phase: PhaseSignal = task.phase, phase.sequence > sequence {
                effects.append(LifecycleSignal(action: phase.action, session: signal.session, turn: signal.turn, seconds: nil))
            }
            return effects
        case .finish, .cancel:
            guard task.terminal == nil else { return [] }
            task.terminal = sequence
            tasks[key] = task
            // Remember an unknown terminal turn so its delayed start can never create ghost work.
            return task.start != nil && session.latestTurn == signal.turn ? [signal] : []
        case .wait, .resume:
            guard task.terminal == nil, sequence > (task.phase?.sequence ?? 0) else { return [] }
            task.phase = PhaseSignal(action: signal.action, sequence: sequence)
        case .estimate:
            guard task.terminal == nil, let seconds: Int = signal.seconds, (5...14400).contains(seconds), sequence > (task.estimate?.sequence ?? 0) else { return [] }
            task.estimate = EstimateSignal(seconds: seconds, sequence: sequence)
        }
        tasks[key] = task
        sessions[signal.session] = session
        guard let start: UInt64 = task.start, sequence > start, session.latestTurn == signal.turn else { return [] }
        return [signal]
    }
}
