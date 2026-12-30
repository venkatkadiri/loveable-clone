import { env } from "../../config/env";
import type { TodoItem, TodoPhase } from "../../lib/plan";
import { runGuardedAgent } from "../../guardrails/pipeline";
import { DECISION_AGENT_PROMPT, DECISION_CHOICE_PROMPT } from "./prompt";
import type {
  DecisionAgentOptions,
  DecisionAgentResult,
  DecisionChoiceRequest,
} from "./types";

const PLAN_KIND = "plan";
const TODO_STATUSES = [
  "pending",
  "in_progress",
  "completed",
  "cancelled",
] as const;

function isTodoStatus(value: unknown): value is TodoItem["status"] {
  return (
    typeof value === "string" &&
    (TODO_STATUSES as readonly string[]).includes(value)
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

function normalizeChoices(choices: string[]): string[] {
  const seen = new Set<string>();
  const normalized: string[] = [];

  for (const choice of choices) {
    if (typeof choice !== "string") continue;
    const trimmed = choice.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    normalized.push(trimmed);
  }

  return normalized;
}

function formatDecisionRequest(
  request: DecisionChoiceRequest,
  choices: string[],
): string {
  const sections = [
    `Requested by agent: ${request.requester?.trim() || "unknown agent"}`,
    `Question: ${request.question.trim()}`,
    `Allowed choices:\n${choices.map((choice, index) => `${index + 1}. ${choice}`).join("\n")}`,
  ];

  if (request.context?.trim()) {
    sections.push(`Context:\n${request.context.trim()}`);
  }

  return sections.join("\n\n");
}

export async function requestDecisionChoice(
  request: DecisionChoiceRequest,
  options?: DecisionAgentOptions,
): Promise<string> {
  const question = request.question.trim();
  if (!question) {
    throw new Error("A decision question is required");
  }

  const choices = normalizeChoices(request.choices);
  if (choices.length < 2) {
    throw new Error("At least two distinct choices are required");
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
        { role: "system", content: DECISION_CHOICE_PROMPT },
        {
          role: "user",
          content: formatDecisionRequest(
            { ...request, question },
            choices,
          ),
        },
      ],
      text: {
        format: {
          type: "json_schema",
          name: "agent_decision",
          strict: true,
          schema: {
            type: "object",
            properties: {
              decision: {
                type: "string",
                enum: choices,
              },
            },
            required: ["decision"],
            additionalProperties: false,
          },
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

  const decision = JSON.parse(outputText) as { decision?: unknown };
  if (
    typeof decision.decision === "string" &&
    choices.includes(decision.decision)
  ) {
    return decision.decision;
  }

  throw new Error("Invalid decision value from Decision API");
}

export async function runDecisionChoice(
  request: DecisionChoiceRequest,
  options?: DecisionAgentOptions,
): Promise<string> {
  const choices = normalizeChoices(request.choices);
  if (choices.length === 0) {
    return "";
  }

  if (choices.length === 1) {
    return choices[0];
  }

  try {
    const guarded = await runGuardedAgent({
      agentName: "decision",
      input: [request.question, request.context ?? ""].join("\n"),
      operation: () => requestDecisionChoice(request, options),
      expectedShape: (result) => choices.includes(result),
    });

    console.log(
      `[DecisionAgent] ${request.requester ?? "agent"} decided: ${guarded.result} (${request.question.trim()})`,
    );

    return guarded.result;
  } catch (error) {
    console.error(
      `[DecisionAgent] Falling back to first choice (${choices[0]}):`,
      error,
    );
    return choices[0];
  }
}

export async function normalizeTodoWithDecisionAgent(
  value: unknown,
  options?: DecisionAgentOptions,
): Promise<TodoItem | null> {
  if (value == null || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }

  const { content, status } = value as {
    content?: unknown;
    status?: unknown;
  };

  if (typeof content !== "string" || content.trim() === "") {
    return null;
  }

  // Every todo phase decision is routed through the Decision Agent.
  // Callers (including the planner) cannot assign a phase directly.
  const resolvedPhase = await runDecisionAgent(content, options);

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
