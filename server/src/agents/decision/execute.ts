import { randomUUID } from "node:crypto";
import { activityInfo } from "@temporalio/activity";
import { Client, Connection } from "@temporalio/client";

import { env } from "../../config/env";
import {
  SCHEDULE_DECISION_CHOICE_UPDATE,
  type DecisionAgentOptions,
  type DecisionChoiceRequest,
  type DecisionChoiceUpdateInput,
} from "./types";
import { runDecisionChoice } from "./run";

let temporalClientPromise: Promise<Client> | null = null;

function getTemporalClient(): Promise<Client> {
  if (!temporalClientPromise) {
    temporalClientPromise = Connection.connect({
      address: env.TEMPORAL_ADDRESS,
    })
      .then(
        (connection) =>
          new Client({
            connection,
            namespace: env.TEMPORAL_NAMESPACE,
          }),
      )
      .catch((error) => {
        temporalClientPromise = null;
        throw error;
      });
  }

  return temporalClientPromise;
}

function getParentWorkflow(): { workflowId: string; runId: string } | null {
  try {
    return activityInfo().workflowExecution ?? null;
  } catch {
    return null;
  }
}

/**
 * Runs the Decision Agent middleware call as its own Temporal activity.
 *
 * Temporal activities cannot schedule proxy activities directly, so when this
 * is called from inside an agent activity it asks the parent workflow to
 * schedule `runDecisionChoiceActivity` via an update handler. Outside Temporal
 * (tests/local direct calls) or if the update fails, it falls back to the
 * in-process implementation.
 */
export async function executeDecisionChoice(
  request: DecisionChoiceRequest,
  options?: DecisionAgentOptions,
): Promise<string> {
  const parentWorkflow = getParentWorkflow();

  if (parentWorkflow && !options?.fetchImpl && !options?.apiKey) {
    try {
      const client = await getTemporalClient();
      const handle = client.workflow.getHandle(
        parentWorkflow.workflowId,
        parentWorkflow.runId,
      );
      const input: DecisionChoiceUpdateInput = {
        request,
        model: options?.model,
        taskQueue: env.TEMPORAL_DECISION_TASK_QUEUE,
      };
      const decision: unknown = await handle.executeUpdate(
        SCHEDULE_DECISION_CHOICE_UPDATE,
        {
          args: [input],
          updateId: `decision-choice-${randomUUID()}`,
        },
      );

      if (typeof decision === "string") {
        return decision;
      }
    } catch (error) {
      console.warn(
        "[DecisionAgent] Temporal activity execution failed; falling back to in-process decision:",
        error,
      );
    }
  }

  return runDecisionChoice(request, options);
}
