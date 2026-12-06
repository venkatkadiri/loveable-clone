import {
  runDecisionAgent,
  type DecisionAgentOptions,
} from "../agents/decision/run";

export type TodoStatus = "pending" | "in_progress" | "completed" | "cancelled";

export interface TodoItem {
  content: string;
  status: TodoStatus;
  phase: TodoPhase;
}

export const PLAN_KIND = "plan";

export interface PlanActivity {
  agent: string;
  detail: string;
}
export interface PlanMessage {
  todos: TodoItem[];
  kind: typeof PLAN_KIND;
  activity?: PlanActivity;
}
export const statuses: readonly TodoStatus[] = [
  "pending",
  "in_progress",
  "completed",
  "cancelled",
];
export type TodoPhase = "design" | "build" | "review" | "cancelled";

export const PHASES: readonly TodoPhase[] = [
  "design",
  "build",
  "review",
  "cancelled",
];

const PHASE_INDEX: Record<TodoPhase, number> = {
  design: 0,
  build: 1,
  review: 2,
  cancelled: 3,
};

export function isTodoPhase(value: unknown): value is TodoPhase {
  return (
    typeof value === "string" && (PHASES as readonly string[]).includes(value)
  );
}

const STATUS_TRANSITIONS: Record<TodoStatus, TodoStatus[]> = {
  // graph edges
  pending: ["in_progress"],
  in_progress: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
};

export function canTransitionStatus(from: TodoStatus, to: TodoStatus): boolean {
  if (from === to) return true;

  return STATUS_TRANSITIONS[from]?.includes(to) ?? false;
}

export function transitionStatus(from: TodoStatus, to: TodoStatus): TodoStatus {
  if (canTransitionStatus(from, to)) {
    return to;
  }

  throw new Error(`Cannot transition from ${from} to ${to}`);
}

function applyStatus(todo: TodoItem, to: TodoStatus): TodoItem {
  const status = transitionStatus(todo.status, to);
  return {
    ...todo,
    status,
  };
}

const TOOL_NAME_TO_PHASE: Record<string, TodoPhase> = {
  design_app: "design",
  build_ui: "build",
  review_app: "review",
  cancelled: "cancelled",
};

export function phaseForToolName(toolName: string): TodoPhase | null {
  if (toolName in TOOL_NAME_TO_PHASE) {
    return TOOL_NAME_TO_PHASE[toolName];
  }
  return null;
}

export function updateTodoStatusForSubagent(
  todos: TodoItem[],
  toolName: string,
  stage: "start" | "complete" | "cancel",
): TodoItem[] {
  const pipelinePhase = phaseForToolName(toolName);
  if (!pipelinePhase) return todos;

  const currentPhaseIndex = PHASE_INDEX[pipelinePhase];
  let markedCurrent = false;

  return todos.map((todo) => {
    const todoIndex = PHASE_INDEX[todo.phase];
    if (todoIndex < currentPhaseIndex) {
      return applyStatus(todo, "completed");
    }

    if (todoIndex > currentPhaseIndex) {
      if (todo.status === "in_progress") {
        return applyStatus(todo, "pending");
      }
      return todo;
    }
    if (stage === "complete") {
      return applyStatus(todo, "completed");
    }
    if (!markedCurrent && todo.status !== "completed") {
      markedCurrent = true;
      return applyStatus(todo, "in_progress");
    }

    if (todo.status === "in_progress") {
      return applyStatus(todo, "pending");
    }
    return todo;
  });
}

export function isTodoStatus(value: unknown): value is TodoStatus {
  return (
    typeof value === "string" && (statuses as readonly string[]).includes(value)
  );
}

export async function normalizeToDo(
  value: unknown,
  defaultPhase: TodoPhase = "build",
  options?: DecisionAgentOptions,
): Promise<TodoItem | null> {
  if (value == null || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }

  const { content, status, phase } = value as {
    content?: unknown;
    status?: unknown;
    phase?: unknown;
  };

  if (typeof content !== "string" || content.trim() === "") {
    return null;
  }

  const parsedPhase = await parsePhase(phase, content, options);

  return {
    content,
    status: isTodoStatus(status) ? status : "pending",
    phase: parsedPhase,
  };
}

export async function parseTodos(
  value: unknown,
  options?: DecisionAgentOptions,
): Promise<TodoItem[]> {
  if (!Array.isArray(value)) {
    return [];
  }

  const todos = await Promise.all(
    value.map((item) => normalizeToDo(item, "build", options)),
  );

  return todos.filter((item): item is TodoItem => Boolean(item));
}

export function formatPlanForAgent(todos: TodoItem[]): string {
  const planLines = todos.map(
    (todo, index) => `${index + 1}. [${todo.status}] ${todo.content}`,
  );

  const footer =
    "Follow this plan in order. Update it with write_todos as you complete steps.";

  return ["Current plan:", ...planLines, "", footer].join("\n");
}

export async function parsePlanMessage(
  content: string,
  options?: DecisionAgentOptions,
): Promise<TodoItem[] | null> {
  let parsed: Partial<PlanMessage>;

  try {
    parsed = JSON.parse(content) as Partial<PlanMessage>;
  } catch {
    return null;
  }

  if (parsed.kind !== PLAN_KIND) {
    return null;
  }

  const todos = await parseTodos(parsed.todos, options);
  return todos.length > 0 ? todos : null;
}

export function serializePlanMessage(
  todos: TodoItem[],
  activity?: PlanActivity | null,
): string {
  const payload: PlanMessage = { kind: PLAN_KIND, todos };

  if (activity?.agent && activity.detail) {
    payload.activity = activity;
  }

  return JSON.stringify(payload);
}

export function defaultPlan(prompt: string): TodoItem[] {
  const request = prompt.trim() || "the app";

  return [
    {
      content: `Reason about UX, information architecture, and layout for: ${request}`,
      status: "in_progress",
      phase: "design",
    },
    {
      content:
        "Scaffold the React + Tailwind boilerplate (entry, index.html/CSS) with src/App.tsx default export",
      status: "pending",
      phase: "build",
    },
    {
      content:
        "Add focused UI components under src/components and wire them into App.tsx",
      status: "pending",
      phase: "build",
    },
    {
      content:
        "Implement core interactions, state, and styling polish for the main user flows",
      status: "pending",
      phase: "build",
    },
    {
      content:
        "Review accessibility, responsive layout, and edge cases; fix issues found",
      status: "pending",
      phase: "review",
    },
    {
      content: "Verify preview build and summarize what was delivered",
      status: "pending",
      phase: "review",
    },
  ];
}

const REVIEW_PHASE_PATTERN =
  /\b(review|polish|summary|export|verify|preview)\b/i;
const DESIGN_PHASE_PATTERN =
  /\b(design|visual|ux|architect|reason|wireframe)\b/i;

export async function inferToDoPhase(
  content: string,
  options?: DecisionAgentOptions,
): Promise<Exclude<TodoPhase, "cancelled">> {
  try {
    return await runDecisionAgent(content, options);
  } catch {
    const normalized = content.toLowerCase();

    if (REVIEW_PHASE_PATTERN.test(normalized)) {
      return "review";
    }

    if (DESIGN_PHASE_PATTERN.test(normalized)) {
      return "design";
    }

    return "build";
  }
}

export async function parsePhase(
  value: unknown,
  content: string,
  options?: DecisionAgentOptions,
): Promise<TodoPhase> {
  if (isTodoPhase(value)) {
    return value;
  }

  return inferToDoPhase(content, options);
}
