import { FileCollection, readSandboxTree } from "../lib/sandbox";
import { FRAGMENT_TITLE_PROMPT, RESPONSE_PROMPT } from "../lib/prompt";
import { runLlmPrompt } from "../lib/llm";
import { ApplicationFailure } from "@temporalio/activity";
import { DecisionApiError, requestDecisionPhase } from "../agents/decision";
import type { DecisionAgentResult } from "../agents/decision/types";

export { saveResult } from "../repository/message.repository";

export async function createSandbox(projectId: string) {
  return projectId;
}

export async function loadSandboxFiles(
  projectId: string,
): Promise<FileCollection> {
  return readSandboxTree(projectId);
}
export async function generateTitle(summary: string): Promise<string> {
  const title = await runLlmPrompt(FRAGMENT_TITLE_PROMPT, summary);
  return title.trim().replace(/["']/g, "").trim().slice(0, 40) ?? "Untitled";
}

export async function generateResponse(summary: string) {
  const response = await runLlmPrompt(RESPONSE_PROMPT, summary);
  return response.trim();
}

export interface ClassifyPhaseActivityInput {
  content: string;
  model?: string;
}

export async function classifyPhaseActivity(
  input: ClassifyPhaseActivityInput,
): Promise<DecisionAgentResult> {
  try {
    return await requestDecisionPhase(input.content, {
      model: input.model,
    });
  } catch (error) {
    if (error instanceof DecisionApiError) {
      if ([400, 401, 403].includes(error.status)) {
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
