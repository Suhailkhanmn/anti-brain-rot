import Foundation

struct HookInput: Decodable {
    let session_id: String
    let turn_id: String?
    let hook_event_name: String
    let tool_name: String?
}

enum HookEventError: Error {
    case missingToolName
    case unsupportedEvent
}

/** Read only the tool name, never question text or tool arguments. */
func hookAction(_ event: String, _ tool: String?) throws -> LifecycleAction {
    switch event {
    case "UserPromptSubmit": return .start
    case "Stop": return .finish
    case "Interrupt", "SessionEnd": return .cancel
    case "PermissionRequest": return .approval
    case "PreModelRequest": return .resume
    case "PreToolUse":
        guard let tool, !tool.isEmpty else { throw HookEventError.missingToolName }
        if matchesInputTool(tool, "request_user_input_async") { return .questionAsync }
        if matchesInputTool(tool, "request_user_input") { return .question }
        return .wait
    default: throw HookEventError.unsupportedEvent
    }
}

private func matchesInputTool(_ tool: String, _ name: String) -> Bool {
    tool == name || tool.hasSuffix(".\(name)") || tool.hasSuffix("__\(name)")
}
