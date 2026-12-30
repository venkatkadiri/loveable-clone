import type { TodoItem, TodoPhase } from "../lib/plan";
import type { FileCollection } from "../lib/sandbox";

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
  todos: TodoItem[];
  thread: AgentChatMessage[];
}

export interface DesignerResult {
  design: string;
  thread: AgentChatMessage[];
}

export interface BuilderInput extends AgentRunHooks {
  prompt: string;
  todos: TodoItem[];
  thread: AgentChatMessage[];
  sandboxId: string;
  files: FileCollection;
  design: string;
  task: string;
}

export interface BuilderResult {
  notes: string;
  thread: AgentChatMessage[];
  files: FileCollection;
  todos: TodoItem[];
}

export interface ReviewerInput extends AgentRunHooks {
  prompt: string;
  design: string;
  builderNotes: string;
  files: FileCollection;
  thread: AgentChatMessage[];
}

export interface ReviewerResult {
  notes: string;
  thread: AgentChatMessage[];
}

export interface SummaryInput extends AgentRunHooks {
  thread: AgentChatMessage[];
  filePaths: string[];
  agentOutputs: {
    design: string;
    build: string;
    review: string;
  };
}

export interface SummaryResult {
  summary: string;
  thread: AgentChatMessage[];
}

export interface DecisionAgentInput {
  content: string;
  model?: string;
  apiKey?: string;
  fetchImpl?: typeof fetch;
}

export type DecisionAgentResult = Exclude<TodoPhase, "cancelled">;
