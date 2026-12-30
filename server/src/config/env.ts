import dotenv from "dotenv";
import path from "path";

dotenv.config({ path: path.join(__dirname, "..", "..", ".env") });

const OPENAI_REASONING_EFFORT_VALUES = ["low", "medium", "high"] as const;

export type OpenAiReasoningEffort =
  (typeof OPENAI_REASONING_EFFORT_VALUES)[number];

function parseOpenAiReasoningEffort(
  raw: string | undefined,
): OpenAiReasoningEffort {
  const normalized = (raw ?? "").split("#")[0]?.trim().toLowerCase();
  if (
    OPENAI_REASONING_EFFORT_VALUES.includes(normalized as OpenAiReasoningEffort)
  ) {
    return normalized as OpenAiReasoningEffort;
  }
  return "medium";
}

const temporalTaskQueue = process.env.TEMPORAL_TASK_QUEUE ?? "coding-agent";

export const env = {
  API_PORT: Number(process.env.API_PORT) || 3000,
  DATABASE_URL: process.env.DATABASE_URL ?? "",
  NODE_ENV: process.env.NODE_ENV ?? "development",
  E2B_API_KEY: process.env.E2B_API_KEY ?? "",
  GITHUB_TOKEN: process.env.GITHUB_TOKEN ?? "",
  GITHUB_REPOSITORY: process.env.GITHUB_REPOSITORY ?? "",
  GITHUB_BASE_BRANCH: (process.env.GITHUB_BASE_BRANCH ?? "main").trim(),
  GITHUB_OUTPUT_REPO_WORKDIR: (
    process.env.GITHUB_OUTPUT_REPO_WORKDIR ??
    "/home/user/lovable-output-repo"
  ).trim(),
  GITHUB_OUTPUT_SANDBOX_TIMEOUT_MS: parsePositiveInteger(
    process.env.GITHUB_OUTPUT_SANDBOX_TIMEOUT_MS,
    5 * 60 * 1_000,
  ),
  OPENAI_API_KEY: process.env.OPENAI_API_KEY ?? "",
  OPENAI_RESPONSES_URL: (
    process.env.OPENAI_RESPONSES_URL ?? "https://api.openai.com/v1/responses"
  ).trim(),
  OPENAI_MODEL: (process.env.OPENAI_MODEL ?? "gpt-4o-mini").trim(),
  OPENAI_PLANNING_MODEL: (
    process.env.OPENAI_PLANNING_MODEL ??
    process.env.OPENAI_MODEL ??
    "gpt-4o-mini"
  ).trim(),
  OPENAI_REASONING_EFFORT: parseOpenAiReasoningEffort(
    process.env.OPENAI_REASONING_EFFORT,
  ),
  TEMPORAL_ADDRESS: process.env.TEMPORAL_ADDRESS ?? "127.0.0.1:7233",
  TEMPORAL_NAMESPACE: process.env.TEMPORAL_NAMESPACE ?? "default",
  TEMPORAL_TASK_QUEUE: temporalTaskQueue,
  TEMPORAL_DECISION_TASK_QUEUE:
    process.env.TEMPORAL_DECISION_TASK_QUEUE ??
    `${temporalTaskQueue}-decisions`,
} as const;

function parsePositiveInteger(raw: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(raw ?? "", 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}
