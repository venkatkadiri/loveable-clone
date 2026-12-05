import { env } from "../config/env";
import type { TodoItem, TodoPhase } from "./plan";

const PLAN_KIND = "plan";
const TODO_STATUSES = [
  "pending",
  "in_progress",
  "completed",
  "canceled",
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

export const PHASE_QUESTION_INSTRUCTIONS =
  "Classify this agent task or todo item into the most appropriate development lifecycle phase.";

export interface InferPhaseOptions {
  model?: string;
  apiKey?: string;
  fetchImpl?: typeof fetch;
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

export async function inferToDoPhase(
  content: string,
  options?: InferPhaseOptions,
): Promise<Exclude<TodoPhase, "cancelled">> {
  const trimmed = content.trim();
  if (!trimmed) {
    return "build";
  }

  const apiKey = options?.apiKey ?? env.OPENAI_API_KEY;
  if (!apiKey.trim()) {
    console.warn(
      "[OpenAI] OPENAI_API_KEY is not configured. Defaulting phase to 'build'.",
    );
    return "build";
  }

  try {
    const fetchImpl = options?.fetchImpl ?? fetch;
    const response = await fetchImpl("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: options?.model ?? env.OPENAI_PLANNING_MODEL,
        input: [
          {
            role: "system",
            content:
              "Return only the lifecycle phase for the task. Design covers architecture, UX/UI, specifications, planning, and visual concepts. Build covers implementation and bug fixes. Review covers testing, verification, code review, polishing, and summary.",
          },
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
      throw new Error(
        `OpenAI Responses API returned ${response.status}: ${errorText}`,
      );
    }

    const payload = (await response.json()) as OpenAIResponsesResponse;
    const outputText = extractOutputText(payload);
    if (!outputText) {
      throw new Error("OpenAI Responses API returned no text output.");
    }

    const decision = JSON.parse(outputText) as { phase?: unknown };
    if (
      typeof decision.phase === "string" &&
      (decision.phase === "design" ||
        decision.phase === "build" ||
        decision.phase === "review")
    ) {
      return decision.phase;
    }
  } catch (error) {
    console.error("[OpenAI] Failed to classify task phase:", error);
  }

  return "build";
}

export async function normalizeToDoWithOpenAI(
  value: unknown,
  options?: InferPhaseOptions,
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
    : await inferToDoPhase(content, options);

  return {
    content,
    status: isTodoStatus(status) ? status : "pending",
    phase: resolvedPhase,
  };
}

export async function parseTodosWithOpenAI(
  value: unknown,
  options?: InferPhaseOptions,
): Promise<TodoItem[]> {
  if (!Array.isArray(value)) {
    return [];
  }

  const todos = await Promise.all(
    value.map((item) => normalizeToDoWithOpenAI(item, options)),
  );
  return todos.filter((item): item is TodoItem => Boolean(item));
}

export async function parsePlanMessageWithOpenAI(
  content: string,
  options?: InferPhaseOptions,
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

  const todos = await parseTodosWithOpenAI(parsed.todos, options);
  return todos.length > 0 ? todos : null;
}
