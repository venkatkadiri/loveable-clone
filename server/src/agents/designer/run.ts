import { createAgent } from "langchain";
import { getChatModel, hasLlm } from "../../lib/model";
import type { DesignerInput, DesignerResult } from "../types";
import { DESIGNER_PROMPT } from "./prompt";
import { env } from "../../config/env";
import { lastAssistantText, streamAgentValues } from "../shared/langchain";
import { appendAgentMessage } from "../shared/handoff";
import { runGuardedAgent } from "../../guardrails/pipeline";
import { createDecisionMiddleware } from "../decision/middleware";
import { formatDesignStepsForDesigner } from "./format-design-steps";

export async function runDesigner(
  input: DesignerInput,
): Promise<DesignerResult> {
  if (!hasLlm()) {
    return { thread: input.thread, design: "" };
  }

  const guarded = await runGuardedAgent({
    agentName: "designer",
    input: input.prompt,
    operation: async () => {
      input.inProgress?.();

      const agent = createAgent({
        name: "designer",
        model: getChatModel(env.OPENAI_MODEL, true),
        tools: [],
        systemPrompt: DESIGNER_PROMPT,
        version: "v1",
        signal: input.signal,
        middleware: [createDecisionMiddleware("designer")],
      });

      const history = input.thread;
      const designSteps = formatDesignStepsForDesigner(input.todos);

      const baseContext = history.length
        ? [
            `User Request:\n${input.prompt}`,
            `Thread so far:\n${history.map((msg) => `${msg.role}: ${msg.content}`).join("\n\n")}`,
          ].join("\n\n")
        : input.prompt;

      const contextTillNow = designSteps
        ? [baseContext, designSteps].join("\n\n")
        : baseContext;

      console.log("contextTillNow", contextTillNow);

      const agentInput = {
        messages: [
          {
            role: "user",
            content: contextTillNow,
          },
        ],
      };

      const stream = await agent.stream(agentInput, {
        streamMode: "values",
        recursionLimit: 8,
      });

      const { messages: lastMessages } = await streamAgentValues(stream, {
        onProgress: input.inProgress,
      });

      const designNotes =
        lastAssistantText(lastMessages) ||
        "[Hardcoded] Design created by the agent for the project";

      await input.onTodos?.([], {
        agent: "designer",
        detail: "Design created by the agent for the project",
      });

      const thread = appendAgentMessage(
        input.thread,
        "designer",
        designNotes,
      );

      return {
        design: designNotes,
        thread,
      };
    },
    expectedShape: (result) =>
      typeof result.design === "string" && Array.isArray(result.thread),
  });

  return guarded.result;
}
