import type { TodoItem, TodoPhase } from "../lib/plan";

export interface AgentChatMessage {
  role: "user" | "assistant" | "system";
  content: string;
}

export interface AgentRunHooks {
  inProgress?: () => void;
  onTodos?: (
    todos: TodoItem[],
    activity?: { agent: string; detail: string } | null,
  ) => Promise<void>;
  signal?: AbortSignal;
}

export interface PlannerInput extends AgentRunHooks {
  prompt: string;
  todos: TodoItem[];
  thread: AgentChatMessage[];
}

export interface PlannerResult {
  notes: string;
  todos: TodoItem[];
  thread: AgentChatMessage[];
}

export interface DesignerInput extends AgentRunHooks {
  prompt: string;
  thread: AgentChatMessage[];
}

export interface DesignerResult {
  design: string;
  thread: AgentChatMessage[];
}

export interface DecisionAgentInput {
  content: string;
  model?: string;
  apiKey?: string;
  fetchImpl?: typeof fetch;
}

export type DecisionAgentResult = Exclude<TodoPhase, "cancelled">;
