import { createAgent } from "langchain";
import {
  AIMessage,
  HumanMessage,
  SystemMessage,
} from "@langchain/core/messages";
import { defaultPlan, TodoItem } from "../../lib/plan";
import { appendAgentMessage } from "../shared/handoff";
import type {
  AgentChatMessage,
  PlannerInput,
  PlannerResult,
} from "../types";
import { env } from "../../config/env";
import { getChatModel, hasLlm } from "../../lib/model";
import { lastAssistantText } from "../shared/langchain";
import { runGuardedAgent } from "../../guardrails/pipeline";
import { PLANNER_PROMPT } from "./prompt";

type PlannerStreamState = {
  messages: unknown[];
};

function toLangChainMessages(messages: AgentChatMessage[]) {
  return messages.map((message) => {
    if (message.role === "assistant") return new AIMessage(message.content);
    if (message.role === "system") return new SystemMessage(message.content);
    return new HumanMessage(message.content);
  });
}

function streamStateFromChunk(chunk: unknown): PlannerStreamState {
  if (!chunk || typeof chunk !== "object") return { messages: [] };

  const record = chunk as Record<string, unknown>;

  if (Array.isArray(record.messages)) {
    return { messages: record.messages };
  }

  return { messages: [] };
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

      let lastMessages: unknown[] = [];

      for await (const chunk of stream) {
        // Drain the agent stream to reach the final state.
        input.inProgress?.();

        const { messages } = streamStateFromChunk(chunk);

        lastMessages = messages;
      }

      const notes =
        lastAssistantText(lastMessages) ||
        "[Hardcoded] Plan created for the project";

      await input.onTodos?.(todos, {
        agent: "planner",
        detail: "Plan created by the agent for the project",
      });

      const thread = appendAgentMessage(input.thread, "planner", notes);

      return { notes, todos, thread };
    },
    expectedShape: (result) =>
      typeof result.notes === "string" &&
      Array.isArray(result.todos) &&
      Array.isArray(result.thread),
  });

  return guarded.result;
}
