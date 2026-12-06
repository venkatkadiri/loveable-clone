import { defaultPlan, TodoItem } from "../../lib/plan";
import { appendAgentMessage } from "../shared/handoff";
import type { PlannerInput, PlannerResult } from "../types";
import { runGuardedAgent } from "../../guardrails/pipeline";

export async function runPlanner(input: PlannerInput): Promise<PlannerResult> {
  const guarded = await runGuardedAgent({
    agentName: "planner",
    input: input.prompt,
    operation: async () => {
      const todos: TodoItem[] = input.todos.length
        ? input.todos
        : defaultPlan(input.prompt);

      const notes = "Plan created for the project";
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
