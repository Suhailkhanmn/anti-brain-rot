import { openingQuizQuestionId, quizQuestions } from "./quiz-questions";

export type ChoiceIndex = 0 | 1 | 2 | 3;
export type QuizQuestion = { readonly id: string; readonly title: string; readonly setup: string; readonly choices: readonly [string, string, string, string]; readonly answer: ChoiceIndex; readonly explanation: string; readonly source: { readonly title: string; readonly url: string } };
export type QuizRound = { readonly questionId: string; readonly selected: ChoiceIndex | null };
export type QuizDeck = { readonly version: 1; readonly pending: readonly string[]; readonly last: string | null };
export type QuizDraw = { readonly round: QuizRound; readonly deck: QuizDeck };

export function questionForRound(round: QuizRound): QuizQuestion {
  const question: QuizQuestion | undefined = quizQuestions.find((item: QuizQuestion): boolean => item.id === round.questionId);
  if (!question) throw new Error("This saved quiz question is no longer available.");
  return question;
}

export function parseQuizRound(value: unknown): QuizRound {
  if (!value || typeof value !== "object") throw new Error("The saved quiz answer is missing.");
  const input: Partial<QuizRound> = value;
  if (typeof input.questionId !== "string" || !(input.selected === null || (Number.isInteger(input.selected) && input.selected! >= 0 && input.selected! <= 3))) throw new Error("The saved quiz answer is invalid.");
  const round: QuizRound = { questionId: input.questionId, selected: input.selected as ChoiceIndex | null };
  questionForRound(round);
  return round;
}

export function parseQuizDeck(raw: string | null): QuizDeck {
  if (raw === null) return { version: 1, pending: [], last: null };
  const value: unknown = JSON.parse(raw);
  if (!value || typeof value !== "object") throw new Error("The saved question order is invalid.");
  const input: Partial<QuizDeck> = value;
  const known: readonly string[] = quizQuestions.map((question: QuizQuestion): string => question.id);
  if (input.version !== 1 || !Array.isArray(input.pending) || input.pending.some((id: unknown): boolean => typeof id !== "string" || !known.includes(id)) || new Set(input.pending).size !== input.pending.length || !(input.last === null || (typeof input.last === "string" && known.includes(input.last))) || (input.last !== null && input.pending.includes(input.last!))) throw new Error("The saved question order is invalid.");
  return { version: 1, pending: [...input.pending], last: input.last! };
}

/** Every question is used once per deck, including across app restarts. */
export function drawQuiz(deck: QuizDeck, random: number): QuizDraw {
  if (!Number.isFinite(random) || random < 0 || random >= 1) throw new Error("Quiz selection requires a random number from 0 up to 1.");
  const ids: readonly string[] = quizQuestions.map((question: QuizQuestion): string => question.id);
  const remaining: readonly string[] = deck.pending.length === 0 ? ids : deck.pending;
  const available: readonly string[] = deck.pending.length === 0 ? remaining.filter((id: string): boolean => id !== deck.last) : remaining;
  const questionId: string = deck.last === null && deck.pending.length === 0 ? openingQuizQuestionId : available[Math.floor(random * available.length)]!;
  return { round: { questionId, selected: null }, deck: { version: 1, pending: remaining.filter((id: string): boolean => id !== questionId), last: questionId } };
}

export function answerQuiz(round: QuizRound, choice: ChoiceIndex): QuizRound {
  if (round.selected !== null) throw new Error("This quiz question has already been answered.");
  if (!Number.isInteger(choice) || choice < 0 || choice > 3) throw new Error("Choose one of the four quiz answers.");
  questionForRound(round);
  return { questionId: round.questionId, selected: choice };
}
