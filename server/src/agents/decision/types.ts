import type { TodoItem, TodoPhase } from "../../lib/plan";

export interface DecisionAgentInput {
  content: string;
  model?: string;
  apiKey?: string;
  fetchImpl?: typeof fetch;
}

export type DecisionAgentResult = Exclude<TodoPhase, "cancelled">;

export interface DecisionChoiceRequest {
  requester?: string;
  question: string;
  choices: string[];
  context?: string;
}

export const SCHEDULE_DECISION_CHOICE_UPDATE = "scheduleDecisionChoice";

export interface DecisionChoiceActivityInput {
  request: DecisionChoiceRequest;
  model?: string;
}

export interface DecisionChoiceUpdateInput extends DecisionChoiceActivityInput {
  taskQueue: string;
}

export interface DecisionAgentNormalizeInput {
  value: unknown;
  model?: string;
  apiKey?: string;
  fetchImpl?: typeof fetch;
}

export interface DecisionAgentPlanInput {
  content: string;
  model?: string;
  apiKey?: string;
  fetchImpl?: typeof fetch;
}

export type DecisionTodoNormalizer = (
  value: unknown,
  options?: DecisionAgentOptions,
) => Promise<TodoItem | null>;

export interface DecisionAgentOptions {
  model?: string;
  apiKey?: string;
  fetchImpl?: typeof fetch;
}
