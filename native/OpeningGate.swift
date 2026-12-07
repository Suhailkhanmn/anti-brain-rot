import Foundation

struct OpeningTask: Hashable, Codable {
    let session: String
    let turn: String
}

enum OpeningSurface { case visible, hidden }
enum OpeningChoice: String, Codable { case undecided, admitted, staying }
enum OpeningRequest: Equatable { case none, countdown(Int), showGame }

/** A submitted task gets one opening choice; estimates and model resumes never reset it. */
struct OpeningGate: Codable {
    private var choices: [OpeningTask: OpeningChoice] = [:]
    private var countdownTask: OpeningTask?
    private var deadline: TimeInterval?

    mutating func register(_ task: OpeningTask, _ surface: OpeningSurface) {
        guard choices[task] == nil else { return }
        choices = choices.filter({ $0.key.session != task.session })
        choices[task] = surface == .visible ? .admitted : .undecided
    }

    /** A genuine answer gets a fresh choice when the person has returned to Codex. */
    mutating func registerReply(_ task: OpeningTask, _ surface: OpeningSurface) {
        choices[task] = surface == .visible ? .admitted : .undecided
        resetCountdown()
    }

    mutating func synchronize(_ tasks: [WorkContext], _ presentation: PlayPresentation) {
        let active: Set<OpeningTask> = Set(tasks.map({ OpeningTask(session: $0.session, turn: $0.turn) }))
        choices = choices.filter({ active.contains($0.key) })
        if presentation != .playing || countdownTask.map({ !active.contains($0) }) == true { resetCountdown() }
    }

    mutating func request(_ tasks: [WorkContext], _ presentation: PlayPresentation, _ now: TimeInterval) -> OpeningRequest {
        synchronize(tasks, presentation)
        guard presentation == .playing else { return .none }
        let working: [OpeningTask] = tasks.filter({ $0.state == .working }).map({ OpeningTask(session: $0.session, turn: $0.turn) })
        if working.contains(where: { choices[$0] == .admitted }) { resetCountdown(); return .showGame }
        guard let task: OpeningTask = working.first(where: { choices[$0] == .undecided }) else { resetCountdown(); return .none }
        if countdownTask != task { countdownTask = task; deadline = now + 5 }
        guard let deadline else { preconditionFailure("An opening countdown requires a deadline.") }
        if now >= deadline { admit(); return .showGame }
        return .countdown(Int(ceil(deadline - now)))
    }

    mutating func admit() {
        choices = choices.mapValues({ $0 == .undecided ? .admitted : $0 })
        resetCountdown()
    }

    mutating func stay() {
        choices = choices.mapValues({ _ in .staying })
        resetCountdown()
    }

    mutating func presentManually() {
        choices = choices.mapValues({ _ in .admitted })
        resetCountdown()
    }

    mutating func clear() { choices.removeAll(); resetCountdown() }

    mutating func prepareForRelaunch() { resetCountdown() }

    /** A missing host pauses the invitation without changing task-scoped choices. */
    mutating func deferForRouting() { resetCountdown() }

    private mutating func resetCountdown() { countdownTask = nil; deadline = nil }
}
