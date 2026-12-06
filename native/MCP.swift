import Foundation

indirect enum JSONValue: Codable {
    case object([String: JSONValue])
    case array([JSONValue])
    case string(String)
    case number(Double)
    case bool(Bool)
    case null

    init(from decoder: Decoder) throws {
        let container: SingleValueDecodingContainer = try decoder.singleValueContainer()
        if container.decodeNil() { self = .null }
        else if let value: Bool = try? container.decode(Bool.self) { self = .bool(value) }
        else if let value: Double = try? container.decode(Double.self) { self = .number(value) }
        else if let value: String = try? container.decode(String.self) { self = .string(value) }
        else if let value: [JSONValue] = try? container.decode([JSONValue].self) { self = .array(value) }
        else { self = .object(try container.decode([String: JSONValue].self)) }
    }

    func encode(to encoder: Encoder) throws {
        var container: SingleValueEncodingContainer = encoder.singleValueContainer()
        switch self {
        case .object(let value): try container.encode(value)
        case .array(let value): try container.encode(value)
        case .string(let value): try container.encode(value)
        case .number(let value): try container.encode(value)
        case .bool(let value): try container.encode(value)
        case .null: try container.encodeNil()
        }
    }

    var fields: [String: JSONValue]? { if case .object(let value) = self { return value }; return nil }
    var string: String? { if case .string(let value) = self { return value }; return nil }
    var number: Double? { if case .number(let value) = self { return value }; return nil }
}

struct MCPRequest: Decodable {
    let jsonrpc: String
    let id: JSONValue?
    let method: String
    let params: JSONValue?
}

func mcpText(_ text: String) -> JSONValue { .array([.object(["type": .string("text"), "text": .string(text)])]) }

func estimateTool() -> JSONValue {
    .object([
        "name": .string("set_work_estimate"),
        "description": .string("Set Anti Brain Rot's approximate remaining Codex work time. Call once near the start of substantial work with the session_id and turn_id from the Anti Brain Rot start hook. Chooses a brain game that fits the wait. Continue working immediately."),
        "inputSchema": .object([
            "type": .string("object"),
            "properties": .object([
                "session_id": .object(["type": .string("string"), "description": .string("The session_id supplied by the Anti Brain Rot start hook.")]),
                "turn_id": .object(["type": .string("string"), "description": .string("The turn_id supplied by the Anti Brain Rot start hook.")]),
                "seconds": .object(["type": .string("integer"), "minimum": .number(5), "maximum": .number(14400), "description": .string("Your realistic approximate seconds of work remaining.")])
            ]),
            "required": .array([.string("session_id"), .string("turn_id"), .string("seconds")]),
            "additionalProperties": .bool(false)
        ]),
        "annotations": .object(["readOnlyHint": .bool(false), "destructiveHint": .bool(false), "idempotentHint": .bool(true), "openWorldHint": .bool(false)])
    ])
}

func handleMCP(_ request: MCPRequest) throws -> JSONValue {
    switch request.method {
    case "initialize":
        guard let version: String = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String else { throw AntiBrainRotError.missingResource("version information") }
        return .object(["protocolVersion": .string(request.params?.fields?["protocolVersion"]?.string ?? "2025-03-26"), "capabilities": .object(["tools": .object([:])]), "serverInfo": .object(["name": .string("interlude"), "version": .string(version)])])
    case "ping": return .object([:])
    case "tools/list": return .object(["tools": .array([estimateTool()])])
    case "tools/call":
        guard request.params?.fields?["name"]?.string == "set_work_estimate", let args: [String: JSONValue] = request.params?.fields?["arguments"]?.fields,
              let rawSession: String = args["session_id"]?.string, let rawTurn: String = args["turn_id"]?.string,
              let number: Double = args["seconds"]?.number, number.isFinite, number.rounded() == number, (5...14400).contains(number) else {
            throw AntiBrainRotError.invalidInput("set_work_estimate requires session_id, turn_id and integer seconds between 5 and 14400")
        }
        let session: String = try validatedIdentifier(rawSession, "session_id")
        let turn: String = try validatedIdentifier(rawTurn, "turn_id")
        try sendEstimateToCurrentHelper(session, turn, Int(number))
        return .object(["content": mcpText("Anti Brain Rot received the approximate work duration. Continue the user's task immediately."), "structuredContent": .object(["seconds": .number(number), "estimated": .bool(true)])])
    default: throw AntiBrainRotError.invalidInput("unsupported MCP operation: \(request.method)")
    }
}

/** Resident transports invoke the current installed helper after an app update. */
func sendEstimateToCurrentHelper(_ session: String, _ turn: String, _ seconds: Int) throws {
    let process: Process = Process()
    process.executableURL = URL(fileURLWithPath: CommandLine.arguments[0]).resolvingSymlinksInPath()
    process.arguments = ["--estimate"]
    let input: Pipe = Pipe()
    let errors: Pipe = Pipe()
    process.standardInput = input
    process.standardOutput = FileHandle.nullDevice
    process.standardError = errors
    try process.run()
    input.fileHandleForWriting.write(try JSONEncoder().encode(EstimateInput(session_id: session, turn_id: turn, seconds: seconds)))
    try input.fileHandleForWriting.close()
    process.waitUntilExit()
    guard process.terminationStatus == 0 else {
        let detail: String = String(decoding: errors.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
        throw AntiBrainRotError.invalidInput("current estimate helper failed (status \(process.terminationStatus)): \(detail)")
    }
}

func writeMCP(_ value: JSONValue) throws {
    FileHandle.standardOutput.write(try JSONEncoder().encode(value))
    FileHandle.standardOutput.write(Data("\n".utf8))
}

func processMCPLine(_ data: Data) throws {
    let request: MCPRequest
    do { request = try JSONDecoder().decode(MCPRequest.self, from: data) }
    catch {
        try writeMCP(.object(["jsonrpc": .string("2.0"), "id": .null, "error": .object(["code": .number(-32700), "message": .string("Invalid JSON-RPC request. Send one JSON object per line.")])]))
        return
    }
    guard request.jsonrpc == "2.0" else {
        try writeMCP(.object(["jsonrpc": .string("2.0"), "id": request.id ?? .null, "error": .object(["code": .number(-32600), "message": .string("jsonrpc must be 2.0.")])]))
        return
    }
    guard let id: JSONValue = request.id else { return }
    let reply: JSONValue
    do {
        reply = .object(["jsonrpc": .string("2.0"), "id": id, "result": try handleMCP(request)])
    } catch {
        if request.method == "tools/call" {
            reply = .object(["jsonrpc": .string("2.0"), "id": id, "result": .object(["isError": .bool(true), "content": mcpText(String(describing: error))])])
        } else {
            reply = .object(["jsonrpc": .string("2.0"), "id": id, "error": .object(["code": .number(-32601), "message": .string(String(describing: error))])])
        }
    }
    try writeMCP(reply)
}

/** Limits an incomplete line before decoding; malformed clients cannot kill a healthy transport. */
func runMCP() throws {
    var line: Data = Data()
    var discarding: Bool = false
    while let chunk: Data = try FileHandle.standardInput.read(upToCount: 4096), !chunk.isEmpty {
        for byte: UInt8 in chunk {
            if byte == 10 {
                if discarding {
                    try writeMCP(.object(["jsonrpc": .string("2.0"), "id": .null, "error": .object(["code": .number(-32600), "message": .string("MCP request exceeds 1 MB.")])]))
                } else if !line.isEmpty { try processMCPLine(line) }
                line.removeAll(keepingCapacity: true)
                discarding = false
            } else if !discarding {
                if line.count >= 1_048_576 { line.removeAll(keepingCapacity: true); discarding = true }
                else { line.append(byte) }
            }
        }
    }
    if discarding { throw AntiBrainRotError.invalidInput("MCP request exceeds 1 MB") }
    if !line.isEmpty { try processMCPLine(line) }
}
