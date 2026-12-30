import {
  FileCollection,
  provisionProjectSandbox,
  readSandboxTree,
} from "../lib/sandbox";
import { FRAGMENT_TITLE_PROMPT } from "../lib/prompt";
import { runLlmPrompt } from "../lib/llm";
import { ApplicationFailure } from "@temporalio/activity";
import { DecisionApiError, requestDecisionPhase } from "../agents/decision/run";
import type { DecisionAgentResult } from "../agents/decision/types";
import {
  GitHubBackpressureError,
  type OutputPublishResult,
} from "../lib/github-publish";
import { publishOutputPullRequest as publishOutputPullRequestImpl } from "../lib/github-publish";
import { runGuardedAgent } from "../guardrails/pipeline";
import { withHeartbeat } from "./agent-activities";

export { saveResult } from "../repository/message.repository";
export { loadMessages } from "../repository/message.repository";
export {
  runPlannerActivity,
  runDesignerActivity,
  runBuilderActivity,
  runReviewerActivity,
  runSummaryActivity,
  finalizePlanActivity,
  runDecisionActivity,
  runDecisionChoiceActivity,
} from "./agent-activities";

export async function createSandbox(projectId: string): Promise<string> {
  // Provision or reconnect the project's E2B sandbox before agents run.
  // Agent file operations are keyed by projectId, so keep returning it here.
  await provisionProjectSandbox(projectId);
  return projectId;
}

export async function loadSandboxFiles(
  projectId: string,
): Promise<FileCollection> {
  return readSandboxTree(projectId);
}

export async function publishOutputPullRequest(input: {
  projectId: string;
  workflowId: string;
  sandboxId: string;
  files: FileCollection;
}): Promise<OutputPublishResult> {
  return withHeartbeat(async (beat) => {
    beat();
    try {
      const result = await publishOutputPullRequestImpl(input);
      beat();
      return result;
    } catch (error) {
      if (error instanceof GitHubBackpressureError) {
        throw ApplicationFailure.nonRetryable(
          error.message,
          "GITHUB_RATE_LIMITED",
        );
      }
      throw error;
    }
  });
}

export async function generateTitle(summary: string): Promise<string> {
  return withHeartbeat(async (beat) => {
    beat();

    const guarded = await runGuardedAgent({
      agentName: "title",
      input: summary,
      operation: async () => {
        beat();
        const title = await runLlmPrompt(FRAGMENT_TITLE_PROMPT, summary);
        beat();
        return (
          title.trim().replace(/["']/g, "").trim().slice(0, 40) || "Untitled"
        );
      },
      expectedShape: (result) =>
        typeof result === "string" && result.length > 0,
    });

    return guarded.result;
  });
}

export interface ClassifyPhaseActivityInput {
  content: string;
  model?: string;
}

export async function classifyPhaseActivity(
  input: ClassifyPhaseActivityInput,
): Promise<DecisionAgentResult> {
  try {
    return await withHeartbeat(async (beat) => {
      beat();

      const guarded = await runGuardedAgent({
        agentName: "decision",
        input: input.content,
        operation: async () => {
          beat();
          const result = await requestDecisionPhase(input.content, {
            model: input.model,
          });
          beat();
          return result;
        },
        expectedShape: (result) =>
          result === "design" || result === "build" || result === "review",
      });

      return guarded.result;
    });
  } catch (error) {
    if (error instanceof DecisionApiError) {
      if ([400, 401, 403, 404].includes(error.status)) {
        throw ApplicationFailure.nonRetryable(
          error.message,
          "OPENAI_REQUEST_INVALID",
        );
      }

      throw error;
    }

    if (error instanceof Error && error.message.includes("OPENAI_API_KEY")) {
      throw ApplicationFailure.nonRetryable(
        error.message,
        "OPENAI_API_KEY_MISSING",
      );
    }

    throw error;
  }
}
