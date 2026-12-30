import {
  condition,
  defineQuery,
  defineSignal,
  proxyActivities,
  setHandler,
  uuid4,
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
  saveResult,
  generateTitle,
  generateResponse,
  loadMessages,
} = proxyActivities<typeof activities>({
  startToCloseTimeout: "10 minutes",
  heartbeatTimeout: "30 seconds",
  retry: {
    maximumAttempts: 3,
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

const { runPlannerActivity, runDesignerActivity, runBuilderActivity, runDecisionActivity } = proxyActivities<typeof activities>({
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
  const previousMessages = await loadMessages(input.projectId);

  const thread =
    previousMessages.length > 0
      ? previousMessages
      : [{ role: "user" as const, content: input.prompt }];

  let state: WorkflowPipelineState = emptyPipelineState(
    thread as WorkflowAgentMessage[],
  );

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
    task: "build the full React + tailwind app from the design document",
  });

  state = await runDecisionActivity(
    createAgentBasePayload(input, state, sandboxId),
  );

  const decisionPhase = state.decisionPhase ?? "build";

  const title = await generateTitle(
    `${summary}\nDecision phase: ${decisionPhase}`,
  );
  const response = await generateResponse(
    `${summary}\nDecision phase: ${decisionPhase}`,
  );
  await saveResult({
    projectId: input.projectId,
    content: response,
    title: title,
    sandboxUrl: sandboxId,
    files: {
      "src/App.tsx": `export default function App() {
  return <h1>Placeholder generated app</h1>;
}
`,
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
