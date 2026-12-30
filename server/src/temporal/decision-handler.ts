import {
  defineUpdate,
  proxyActivities,
  setHandler,
} from "@temporalio/workflow";

import {
  SCHEDULE_DECISION_CHOICE_UPDATE,
  type DecisionChoiceUpdateInput,
} from "../agents/decision/types";
import type * as activities from "./activities";

export const scheduleDecisionChoiceUpdate = defineUpdate<
  string,
  [DecisionChoiceUpdateInput]
>(SCHEDULE_DECISION_CHOICE_UPDATE);

/**
 * Registers the update handler that schedules the Decision Agent as a
 * Temporal activity in this workflow's history. Agent activities call this
 * update when the Decision Agent middleware triggers a decision, because
 * activities cannot schedule other activities directly.
 */
export function registerDecisionChoiceUpdateHandler(): void {
  setHandler(scheduleDecisionChoiceUpdate, async (input) => {
    const { runDecisionChoiceActivity } = proxyActivities<typeof activities>({
      taskQueue: input.taskQueue,
      startToCloseTimeout: "2 minutes",
      scheduleToStartTimeout: "30 seconds",
      heartbeatTimeout: "30 seconds",
      retry: {
        initialInterval: "1 second",
        backoffCoefficient: 2,
        maximumInterval: "30 seconds",
        maximumAttempts: 3,
      },
    });

    return runDecisionChoiceActivity({
      request: input.request,
      model: input.model,
    });
  });
}
