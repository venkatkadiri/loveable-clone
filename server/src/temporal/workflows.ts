import {
  condition,
  defineQuery,
  defineSignal,
  proxyActivities,
  setHandler,
  workflowInfo,
} from "@temporalio/workflow";

import type * as activities from "./activities";
import { registerDecisionChoiceUpdateHandler } from "./decision-handler";
import {
  createAgentBasePayload,
  emptyPipelineState,
  type WorkflowAgentMessage,
  type WorkflowPipelineState,
} from "./workflow-types";

export async function pingWorkflow(name: string): Promise<string> {
  return `Hello, ${name}!`;
}
const {
  createSandbox,
  loadSandboxFiles,
  saveResult,
  generateTitle,
  loadMessages,
} = proxyActivities<typeof activities>({
  startToCloseTimeout: "10 minutes",
  heartbeatTimeout: "30 seconds",
  retry: {
    maximumAttempts: 3,
  },
});
const { publishOutputPullRequest } = proxyActivities<typeof activities>({
  startToCloseTimeout: "10 minutes",
  heartbeatTimeout: "30 seconds",
  retry: {
    initialInterval: "1 second",
    backoffCoefficient: 2,
    maximumInterval: "30 seconds",
    maximumAttempts: 5,
  },
});
const { classifyPhaseActivity } = proxyActivities<typeof activities>({
  startToCloseTimeout: "30 seconds",
  heartbeatTimeout: "30 seconds",
  retry: {
    initialInterval: "1 second",
    backoffCoefficient: 2,
    maximumInterval: "30 seconds",
    maximumAttempts: 5,
  },
});

const {
  runPlannerActivity,
  runDesignerActivity,
  runBuilderActivity,
  runReviewerActivity,
  runSummaryActivity,
  finalizePlanActivity,
  runDecisionActivity,
} = proxyActivities<typeof activities>({
  startToCloseTimeout: "10 minutes",
  heartbeatTimeout: "30 seconds",
  retry: {
    maximumAttempts: 3,
  },
});

export interface CodeAgentInput {
  projectId: string;
  prompt: string;
}

export async function codeAgentWorkflow(input: CodeAgentInput) {
  return runCodeAgentWorkflow(input, "create");
}

export async function amendCodeAgentWorkflow(input: CodeAgentInput) {
  return runCodeAgentWorkflow(input, "amend");
}

async function runCodeAgentWorkflow(
  input: CodeAgentInput,
  mode: "create" | "amend",
) {
  registerDecisionChoiceUpdateHandler();

  let approval: "pending" | "approved" | "rejected" = "approved";
  let approvalReason: string | undefined;

  setHandler(approvalQuery, () => ({
    status: approval,
    reason: approvalReason,
  }));

  setHandler(approvalSignal, (payload) => {
    approval = payload.decision === "approve" ? "approved" : "rejected";
    approvalReason = payload.reason;
  });

  const sensitivePattern =
    /\b(delete|deploy|publish|database|terminal|shell|send email|write file|create file)\b/i;

  if (sensitivePattern.test(input.prompt)) {
    approval = "pending";
    await condition(() => approval !== "pending", 24 * 60 * 60 * 1_000);

    const approvalDecision: "pending" | "approved" | "rejected" = approval;
    if (approvalDecision === "pending") {
      throw new Error("Sensitive operation approval timed out");
    }

    if (approvalDecision === "rejected") {
      throw new Error(
        approvalReason ?? "Sensitive operation rejected by human approver",
      );
    }
  }

  const sandboxId = await createSandbox(input.projectId);
  const existingFiles = await loadSandboxFiles(input.projectId);
  const previousMessages = await loadMessages(input.projectId);

  const thread =
    previousMessages.length > 0
      ? previousMessages
      : [{ role: "user" as const, content: input.prompt }];

  let state: WorkflowPipelineState = emptyPipelineState(
    thread as WorkflowAgentMessage[],
  );
  state.files = existingFiles;

  const summary =
    input.prompt.trim() || "Build a useful product prototype";

  state.decisionInput = {
    content: summary,
  };
  state.summary = summary;

  state = await runPlannerActivity(
    createAgentBasePayload(input, state, sandboxId),
  );

  state = await runDesignerActivity(
    createAgentBasePayload(input, state, sandboxId),
  );

  state = await runBuilderActivity({
    ...createAgentBasePayload(input, state, sandboxId),
    task:
      mode === "amend"
        ? "Amend the existing app to satisfy the latest user request. Preserve unrelated behavior and make targeted changes only."
        : "Build the complete React + Tailwind app from the design document.",
  });

  state = await runDecisionActivity(
    createAgentBasePayload(input, state, sandboxId),
  );

  const decisionPhase = state.decisionPhase ?? "build";

  if (decisionPhase === "review") {
    state = await runReviewerActivity(
      createAgentBasePayload(input, state, sandboxId),
    );
  }

  state = await finalizePlanActivity(
    createAgentBasePayload(input, state, sandboxId),
  );

  state = await runSummaryActivity(
    createAgentBasePayload(input, state, sandboxId),
  );

  let finalSummary = state.summary;
  try {
    const publication = await publishOutputPullRequest({
      projectId: input.projectId,
      workflowId: workflowInfo().workflowId,
      sandboxId,
      files: state.files,
    });
    if (publication.status === "published") {
      finalSummary += `\n\nOutput pull request: ${publication.pullRequestUrl}`;
    }
  } catch (error) {
    finalSummary += `\n\nGitHub output publishing failed: ${error instanceof Error ? error.message : String(error)}`;
  }

  const title = await generateTitle(finalSummary);
  await saveResult({
    projectId: input.projectId,
    content: finalSummary,
    title: title,
    sandboxUrl: sandboxId,
    files: {
      ...state.files,
    },
  });

  return {
    files: null,
  };
}

export interface DecisionAgentWorkflowInput {
  content: string;
  model?: string;
}

export async function decisionAgentWorkflow(input: DecisionAgentWorkflowInput) {
  return classifyPhaseActivity({
    content: input.content,
    model: input.model,
  });
}

export const approvalSignal = defineSignal<
  [
    {
      decision: "approve" | "reject";
      reason?: string;
    },
  ]
>("humanApproval");

export const approvalQuery = defineQuery<{
  status: "pending" | "approved" | "rejected";
  reason?: string;
}>("approvalStatus");
