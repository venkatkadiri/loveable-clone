import { env } from "../../config/env";
import type { TodoItem, TodoPhase } from "../../lib/plan";
import { runGuardedAgent } from "../../guardrails/pipeline";
import { DECISION_AGENT_PROMPT } from "./prompt";
import type { DecisionAgentOptions, DecisionAgentResult } from "./types";

const PLAN_KIND = "plan";
const TODO_STATUSES = [
  "pending",
  "in_progress",
  "completed",
  "cancelled",
] as const;
const TODO_PHASES = ["design", "build", "review", "cancelled"] as const;

function isTodoStatus(value: unknown): value is TodoItem["status"] {
  return (
    typeof value === "string" &&
    (TODO_STATUSES as readonly string[]).includes(value)
  );
}

function isTodoPhase(value: unknown): value is TodoPhase {
  return (
    typeof value === "string" &&
    (TODO_PHASES as readonly string[]).includes(value)
  );
}

const PHASE_SCHEMA = {
  type: "object",
  properties: {
    phase: {
      type: "string",
      enum: ["design", "build", "review"],
    },
  },
  required: ["phase"],
  additionalProperties: false,
} as const;

interface OpenAIResponsesResponse {
  output_text?: string;
  output?: Array<{
    type?: string;
    content?: Array<{
      type?: string;
      text?: string;
    }>;
  }>;
}

export class DecisionApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "DecisionApiError";
  }
}

function extractOutputText(response: OpenAIResponsesResponse): string | null {
  if (typeof response.output_text === "string" && response.output_text.trim()) {
    return response.output_text.trim();
  }

  for (const output of response.output ?? []) {
    for (const content of output.content ?? []) {
      if (typeof content.text === "string" && content.text.trim()) {
        return content.text.trim();
      }
    }
  }

  return null;
}

export async function requestDecisionPhase(
  content: string,
  options?: DecisionAgentOptions,
): Promise<DecisionAgentResult> {
  const trimmed = content.trim();
  if (!trimmed) {
    return "build";
  }

  const apiKey = options?.apiKey ?? env.OPENAI_API_KEY;
  if (!apiKey.trim()) {
    throw new Error("OPENAI_API_KEY is not configured");
  }

  const fetchImpl = options?.fetchImpl ?? fetch;
  const response = await fetchImpl(env.OPENAI_RESPONSES_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: options?.model ?? env.OPENAI_PLANNING_MODEL,
      input: [
        { role: "system", content: DECISION_AGENT_PROMPT },
        { role: "user", content: trimmed },
      ],
      text: {
        format: {
          type: "json_schema",
          name: "phase_decision",
          strict: true,
          schema: PHASE_SCHEMA,
        },
      },
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new DecisionApiError(response.status, errorText);
  }

  const payload = (await response.json()) as OpenAIResponsesResponse;
  const outputText = extractOutputText(payload);
  if (!outputText) {
    throw new Error("OpenAI Responses API returned no text output.");
  }

  const decision = JSON.parse(outputText) as { phase?: unknown };
  if (
    decision.phase === "design" ||
    decision.phase === "build" ||
    decision.phase === "review"
  ) {
    return decision.phase;
  }

  throw new Error("Invalid phase value from Decision API");
}

export async function runDecisionAgent(
  content: string,
  options?: DecisionAgentOptions,
): Promise<DecisionAgentResult> {
  try {
    const guarded = await runGuardedAgent({
      agentName: "decision",
      input: content,
      operation: () => requestDecisionPhase(content, options),
      expectedShape: (result) =>
        result === "design" || result === "build" || result === "review",
    });

    return guarded.result;
  } catch (error) {
    console.error("[DecisionAgent] Falling back to build phase:", error);
    return "build";
  }
}

export async function normalizeTodoWithDecisionAgent(
  value: unknown,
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

  const resolvedPhase = isTodoPhase(phase)
    ? phase
    : await runDecisionAgent(content, options);

  return {
    content,
    status: isTodoStatus(status) ? status : "pending",
    phase: resolvedPhase,
  };
}

export async function parseTodosWithDecisionAgent(
  value: unknown,
  options?: DecisionAgentOptions,
): Promise<TodoItem[]> {
  if (!Array.isArray(value)) {
    return [];
  }

  const todos = await Promise.all(
    value.map((item) => normalizeTodoWithDecisionAgent(item, options)),
  );
  return todos.filter((item): item is TodoItem => Boolean(item));
}

export async function parsePlanMessageWithDecisionAgent(
  content: string,
  options?: DecisionAgentOptions,
): Promise<TodoItem[] | null> {
  let parsed: Partial<{ kind: string; todos: unknown[] }>;

  try {
    parsed = JSON.parse(content) as Partial<{ kind: string; todos: unknown[] }>;
  } catch {
    return null;
  }

  if (parsed.kind !== PLAN_KIND) {
    return null;
  }

  const todos = await parseTodosWithDecisionAgent(parsed.todos, options);
  return todos.length > 0 ? todos : null;
}

export * from "./prompt";
export * from "./types";
