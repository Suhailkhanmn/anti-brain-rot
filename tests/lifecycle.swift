import Foundation

@main struct LifecycleChecks {
    static func main() throws {
        var work: WorkLedger = WorkLedger()
        precondition(work.start("first", "one"))
        precondition(!work.start("first", "one"))
        precondition(work.start("second", "two"))
        work.estimate("first", "one", 90)
        precondition(work.current?.session == "second")
        precondition(work.finish("second", "two"))
        precondition(work.current?.session == "first")
        precondition(work.current?.seconds == 90)
        precondition(!work.finish("first", "stale"))
        precondition(work.current != nil)
        precondition(work.wait("first", "one"))
        precondition(work.current == nil)
        precondition(work.start("first", "new"))
        precondition(!work.finish("first", "one"))
        precondition(work.current?.turn == "new")
        precondition(work.finish("first", "session-end"))
        precondition(work.tasks.isEmpty)
        precondition(work.start("third", "three"))
        let data: Data = try JSONEncoder().encode(work.current)
        let encoded: String = String(decoding: data, as: UTF8.self)
        precondition(encoded.contains("\"seconds\":null"))
        precondition(encoded.contains("\"state\":\"working\""))
        work.clear()
        precondition(work.current == nil)
        print("Lifecycle checks passed: overlapping tasks, duplicate starts, stale completions, attention and session cleanup.")
    }
}
