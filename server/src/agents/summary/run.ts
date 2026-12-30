import { createAgent } from "langchain";
import { env } from "../../config/env";
import { getChatModel, hasLlm } from "../../lib/model";
import { runGuardedAgent } from "../../guardrails/pipeline";
import { appendAgentMessage } from "../shared/handoff";
import { lastAssistantText, streamAgentValues } from "../shared/langchain";
import type { SummaryInput, SummaryResult } from "../types";
import { SUMMARY_PROMPT } from "./prompt";

export async function runSummary(input: SummaryInput): Promise<SummaryResult> {
  const fallback =
    input.thread
      .filter((message) => message.role === "user")
      .at(-1)?.content ?? "The requested application is ready.";

  if (!hasLlm()) {
    return {
      summary: fallback,
      thread: appendAgentMessage(input.thread, "summary", fallback),
    };
  }

  const guarded = await runGuardedAgent({
    agentName: "summary",
    input: input.thread.map((message) => message.content).join("\n\n"),
    operation: async () => {
      input.inProgress?.();
      const agent = createAgent({
        name: "summary",
        model: getChatModel(env.OPENAI_MODEL, true),
        tools: [],
        systemPrompt: SUMMARY_PROMPT,
        version: "v1",
        signal: input.signal,
      });

      const conversation = input.thread
        .map((message) => `${message.role}: ${message.content}`)
        .join("\n\n");
      const stream = await agent.stream(
        {
          messages: [
            {
              role: "user",
              content: [
                `Complete agent conversation:\n${conversation}`,
                `Design output:\n${input.agentOutputs.design || "(none)"}`,
                `Builder output:\n${input.agentOutputs.build || "(none)"}`,
                `Reviewer output:\n${input.agentOutputs.review || "(not requested)"}`,
                `Delivered files:\n${input.filePaths.join("\n") || "(none listed)"}`,
              ].join("\n\n"),
            },
          ],
        },
        { streamMode: "values", recursionLimit: 4 },
      );
      const { messages } = await streamAgentValues(stream, {
        onProgress: input.inProgress,
      });
      return lastAssistantText(messages).trim() || fallback;
    },
    expectedShape: (result) => typeof result === "string" && result.length > 0,
  });

  return {
    summary: guarded.result,
    thread: appendAgentMessage(input.thread, "summary", guarded.result),
  };
}
