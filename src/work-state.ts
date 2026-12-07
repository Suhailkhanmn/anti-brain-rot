export type WorkStatus = "idle" | "working" | "attention" | "ready";
export type WorkContext = { session: string; turn: string; seconds: number | null; state: "working" | "waiting" | "finished" };
export type CompletionNotice = { session: string; turn: string };
export type InputKind = "question" | "async-question" | "approval";
export type InputNotice = { session: string; turn: string; kind: InputKind };
export type GameUpdate = { status: WorkStatus; context: WorkContext | null; estimatedSeconds: number | null; activeCount: number; waitingCount: number; inputCount: number; inputNotice: InputNotice | null; notice: CompletionNotice | null; pendingCount: number };

function record(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error("The Codex work signal is missing.");
  return value as Record<string, unknown>;
}

function identifier(value: unknown): string {
  if (typeof value !== "string" || value.length === 0 || value.length >= 200 || !/^[\p{L}\p{N}_:-]+$/u.test(value)) throw new Error("The Codex work identifier is invalid.");
  return value;
}

function duration(value: unknown): number | null {
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 5 || value > 14400) throw new Error("The Codex work duration is invalid.");
  return value;
}

function count(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new Error("The Codex task count is invalid.");
  return value;
}

/** Keep aggregate attention, task identity and notice eligibility independent. */
export function parseWorkUpdate(value: unknown): GameUpdate {
  const input: Record<string, unknown> = record(value);
  const activeCount: number = count(input.activeCount);
  const waitingCount: number = count(input.waitingCount);
  const inputCount: number = count(input.inputCount);
  const pendingCount: number = count(input.pendingCount);
  const estimatedSeconds: number | null = duration(input.estimatedSeconds);
  if (waitingCount > activeCount) throw new Error("The Codex waiting count exceeds active work.");
  if (inputCount > activeCount * 3) throw new Error("The Codex input request count exceeds active work.");
  const status: WorkStatus = waitingCount > 0 || inputCount > 0 ? "attention" : activeCount > 0 ? "working" : pendingCount > 0 ? "ready" : "idle";
  if (input.status !== status) throw new Error("The Codex aggregate status and task counts disagree.");
  if ((activeCount === waitingCount || status === "idle" || status === "ready") && estimatedSeconds !== null) throw new Error("There is no working task for this duration.");
  let context: WorkContext | null = null;
  if (input.context !== null) {
    const task: Record<string, unknown> = record(input.context);
    if (task.state !== "working" && task.state !== "waiting" && task.state !== "finished") throw new Error("The Codex task phase is invalid.");
    context = { session: identifier(task.session), turn: identifier(task.turn), seconds: duration(task.seconds), state: task.state };
    if ((activeCount > 0 && context.state === "finished") || (activeCount === 0 && context.state !== "finished") || (status === "working" && context.state !== "working") || (activeCount === waitingCount && activeCount > 0 && context.state !== "waiting")) throw new Error("The Codex context and aggregate status disagree.");
  } else if (activeCount > 0) throw new Error("The active Codex task context is missing.");
  if (status === "idle" && context !== null) throw new Error("Idle work must not retain a task context.");
  let inputNotice: InputNotice | null = null;
  if (input.inputNotice !== null) {
    const request: Record<string, unknown> = record(input.inputNotice);
    if (request.kind !== "question" && request.kind !== "async-question" && request.kind !== "approval") throw new Error("The Codex input request kind is invalid.");
    inputNotice = { session: identifier(request.session), turn: identifier(request.turn), kind: request.kind };
  }
  if ((inputNotice === null) !== (inputCount === 0)) throw new Error("The Codex input notice and count disagree.");
  let notice: CompletionNotice | null = null;
  if (input.notice !== null) {
    const completion: Record<string, unknown> = record(input.notice);
    notice = { session: identifier(completion.session), turn: identifier(completion.turn) };
  }
  if ((notice === null) !== (pendingCount === 0) || (activeCount > 0 && pendingCount !== 0) || (notice !== null && status !== "ready")) throw new Error("The Codex completion notice is not eligible yet.");
  return { status, context, estimatedSeconds, activeCount, waitingCount, inputCount, inputNotice, notice, pendingCount };
}

export function inputLabel(input: InputNotice, count: number): string {
  if (count > 1) return "Codex needs your input";
  return input.kind === "approval" ? "Codex needs approval" : "Codex has questions";
}

export function workLabel(status: WorkStatus): string {
  return { idle: "No tracked Codex work", working: "Codex is working", attention: "Codex is waiting", ready: "Codex is ready" }[status];
}
