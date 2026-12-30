import { createAgent, todoListMiddleware } from "langchain";
import { getChatModel, hasLlm } from "../../lib/model";
import {
  formatPlanForAgent,
  mergeTodoStatusUpdates,
  parsePlannerTodos,
} from "../../lib/plan";
import type { BuilderInput, BuilderResult } from "../types";
import { createBuilderTools } from "./tools";
import { env } from "../../config/env";
import { BUILDER_PROMPT } from "./prompt";
import {
  isRecurionLimitExceeded,
  lastAssistantText,
  streamAgentValues,
} from "../shared/langchain";
import { appendAgentMessage } from "../shared/handoff";
import { runGuardedAgent } from "../../guardrails/pipeline";
import { createDecisionMiddleware } from "../decision/middleware";

export async function runBuilder(input: BuilderInput): Promise<BuilderResult> {
  if (!hasLlm()) {
    return {
      thread: input.thread,
      files: input.files,
      todos: input.todos,
      notes: "Created plan using the default plan",
    };
  }

  const guarded = await runGuardedAgent({
    agentName: "builder",
    input: input.task,
    operation: async () => {
      const {
        terminalTool,
        readFilesTool,
        createOrUpdateFilesTool,
        compilePreviewTool,
      } = createBuilderTools(input.sandboxId, input.files, () =>
        input.inProgress?.(),
      );

      const agent = createAgent({
        name: "builder",
        model: getChatModel(env.OPENAI_MODEL, true),
        tools: [
          terminalTool,
          readFilesTool,
          createOrUpdateFilesTool,
          compilePreviewTool,
        ],
        systemPrompt: BUILDER_PROMPT,
        version: "v1",
        signal: input.signal,
        middleware: [
          todoListMiddleware(),
          createDecisionMiddleware("builder"),
        ],
      });

      const fileListing = Object.keys(input.files).join(", ") || "[No files]";

      const contextTillNow = `
    Latest User Request:\n${input.prompt}\n\n
    Task:\n${input.task}\n\n
    Existing Files: ${fileListing}\n\n
    Design: \n${input.design}\n\n
    ${formatPlanForAgent(input.todos)}
    `;

      const agentInput = {
        messages: [
          {
            role: "user",
            content: contextTillNow,
          },
        ],
      };

      let lastMessages: unknown[] = [];
      let planTodos = input.todos;

      try {
        const stream = await agent.stream(agentInput, {
          streamMode: "values",
          recursionLimit: 64,
        });

        const result = await streamAgentValues(stream, {
          onProgress: input.inProgress,
          onMessages: (messages) => {
            lastMessages = messages;
          },
        });

        lastMessages = result.messages;
        const streamedTodos = await parsePlannerTodos(result.todos);
        if (streamedTodos.length > 0) {
          planTodos = mergeTodoStatusUpdates(input.todos, streamedTodos);
          await input.onTodos?.(planTodos, null);
        }
      } catch (error) {
        if (!isRecurionLimitExceeded(error)) {
          throw error;
        }
        input.inProgress?.();
      }

      const notes =
        lastAssistantText(lastMessages) ||
        "[Hardcoded] Builder created the files for the project";

      await input.onTodos?.(planTodos, { agent: "builder", detail: notes });

      const thread = appendAgentMessage(input.thread, "builder", notes);

      return { thread, files: input.files, notes, todos: planTodos };
    },
    expectedShape: (result) =>
      typeof result.notes === "string" &&
      Array.isArray(result.thread) &&
      typeof result.files === "object" &&
      result.files !== null &&
      Array.isArray(result.todos),
  });

  return guarded.result;
}
