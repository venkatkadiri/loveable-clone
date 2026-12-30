import type { TodoItem, TodoPhase } from "../lib/plan";
import type { CodeAgentInput } from "./workflows";

export interface WorkflowAgentMessage {
  role: "user" | "assistant" | "system";
  content: string;
}

export interface WorkflowPipelineState {
  todos: TodoItem[];
  thread: WorkflowAgentMessage[];
  files: Record<string, string>;
  designNotes: string;
  builderNotes: string;
  reviewNotes: string;
  summary: string;
  planMessageId?: string;
  decisionInput?: {
    content: string;
    model?: string;
  };
  decisionPhase?: Exclude<TodoPhase, "cancelled">;
}

export function emptyPipelineState(
  thread: WorkflowAgentMessage[],
): WorkflowPipelineState {
  return {
    todos: [],
    thread: thread,
    files: {},
    designNotes: "",
    builderNotes: "",
    reviewNotes: "",
    summary: "",
    decisionInput: {
      content: "",
      model: "",
    },
    decisionPhase: undefined,
  };
}

export interface AgentBasePayload {
  projectId: string;
  sandboxId: string;
  prompt: string;
  state: WorkflowPipelineState;
}

export function createAgentBasePayload(
  input: CodeAgentInput,
  state: WorkflowPipelineState,
  sandboxId: string = input.projectId,
) {
  return {
    projectId: input.projectId,
    sandboxId,
    prompt: input.prompt,
    state: state,
  };
}
