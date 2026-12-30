import { createAgent, todoListMiddleware } from "langchain";
import {
  AIMessage,
  HumanMessage,
  SystemMessage,
} from "@langchain/core/messages";
import {
  defaultPlan,
  parsePlannerTodos,
  TodoItem,
} from "../../lib/plan";
import { appendAgentMessage } from "../shared/handoff";
import type {
  AgentChatMessage,
  PlannerInput,
  PlannerResult,
} from "../types";
import { env } from "../../config/env";
import { getChatModel, hasLlm } from "../../lib/model";
import {
  lastAssistantText,
  streamAgentValues,
} from "../shared/langchain";
import { runGuardedAgent } from "../../guardrails/pipeline";
import { createDecisionMiddleware } from "../decision/middleware";
import { PLANNER_PROMPT } from "./prompt";

function toLangChainMessages(messages: AgentChatMessage[]) {
  return messages.map((message) => {
    if (message.role === "assistant") return new AIMessage(message.content);
    if (message.role === "system") return new SystemMessage(message.content);
    return new HumanMessage(message.content);
  });
}

export async function runPlanner(input: PlannerInput): Promise<PlannerResult> {
  const guarded = await runGuardedAgent({
    agentName: "planner",
    input: input.prompt,
    operation: async () => {
      input.inProgress?.();

      const todos: TodoItem[] = input.todos.length
        ? input.todos
        : defaultPlan(input.prompt);

      if (!hasLlm()) {
        const notes = "Created plan using the default plan";
        const thread = appendAgentMessage(input.thread, "planner", notes);

        await input.onTodos?.(todos, {
          agent: "planner",
          detail: "Plan created using the default plan",
        });

        return { notes, todos, thread };
      }

      const agent = createAgent({
        name: "planner",
        model: getChatModel(env.OPENAI_MODEL, true),
        tools: [],
        systemPrompt: PLANNER_PROMPT,
        version: "v1",
        signal: input.signal,
        middleware: [
          todoListMiddleware(),
          createDecisionMiddleware("planner"),
        ],
      });

      const history = input.thread;
      const agentInput = {
        messages:
          history.length > 0
            ? toLangChainMessages(history)
            : [new HumanMessage(input.prompt)],
      };

      const stream = await agent.stream(agentInput, {
        streamMode: "values",
        recursionLimit: 12,
      });

      const { messages: lastMessages, todos: lastTodos } =
        await streamAgentValues(stream, {
          onProgress: input.inProgress,
        });

      const parsedTodos = await parsePlannerTodos(lastTodos);

      const notes =
        lastAssistantText(lastMessages) ||
        "[Hardcoded] Plan created for the project";

      await input.onTodos?.(parsedTodos, {
        agent: "planner",
        detail: "Plan created by the agent for the project",
      });

      const thread = appendAgentMessage(input.thread, "planner", notes);

      return { notes, todos: parsedTodos, thread };
    },
    expectedShape: (result) =>
      typeof result.notes === "string" &&
      Array.isArray(result.todos) &&
      Array.isArray(result.thread),
  });

  return guarded.result;
}
