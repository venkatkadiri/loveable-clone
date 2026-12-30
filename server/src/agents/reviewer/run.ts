import { createAgent } from "langchain";
import { getChatModel, hasLlm } from "../../lib/model";
import { env } from "../../config/env";
import { runGuardedAgent } from "../../guardrails/pipeline";
import { createDecisionMiddleware } from "../decision/middleware";
import { appendAgentMessage } from "../shared/handoff";
import { lastAssistantText, streamAgentValues } from "../shared/langchain";
import { REVIEWER_PROMPT } from "./prompt";
import type { ReviewerInput, ReviewerResult } from "../types";

export async function runReviewer(
  input: ReviewerInput,
): Promise<ReviewerResult> {
  if (!hasLlm()) {
    const notes = "Review skipped because no language model is configured.";
    return {
      notes,
      thread: appendAgentMessage(input.thread, "reviewer", notes),
    };
  }

  const guarded = await runGuardedAgent({
    agentName: "reviewer",
    input: input.prompt,
    operation: async () => {
      input.inProgress?.();
      const agent = createAgent({
        name: "reviewer",
        model: getChatModel(env.OPENAI_MODEL, true),
        tools: [],
        systemPrompt: REVIEWER_PROMPT,
        version: "v1",
        signal: input.signal,
        middleware: [createDecisionMiddleware("reviewer")],
      });

      const fileContents = Object.entries(input.files)
        .map(([path, content]) => `--- ${path} ---\n${content}`)
        .join("\n\n");
      const context = [
        `User request:\n${input.prompt}`,
        `Design notes:\n${input.design || "(none)"}`,
        `Builder notes:\n${input.builderNotes || "(none)"}`,
        `Current files:\n${fileContents || "(no files)"}`,
      ].join("\n\n");

      const stream = await agent.stream(
        { messages: [{ role: "user", content: context }] },
        { streamMode: "values", recursionLimit: 8 },
      );
      const { messages } = await streamAgentValues(stream, {
        onProgress: input.inProgress,
      });
      const notes =
        lastAssistantText(messages) || "Reviewer completed without findings.";
      return {
        notes,
        thread: appendAgentMessage(input.thread, "reviewer", notes),
      };
    },
    expectedShape: (result) =>
      typeof result.notes === "string" && Array.isArray(result.thread),
  });

  return guarded.result;
}
