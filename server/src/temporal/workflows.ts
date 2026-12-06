import {
  condition,
  defineQuery,
  defineSignal,
  proxyActivities,
  setHandler,
  startChild,
  uuid4,
} from "@temporalio/workflow";
import type * as activities from "./activities";

export async function pingWorkflow(name: string): Promise<string> {
  return `Hello, ${name}!`;
}
const { createSandbox, saveResult, generateTitle, generateResponse } =
  proxyActivities<typeof activities>({
    startToCloseTimeout: "10 minutes",
    retry: {
      maximumAttempts: 3,
    },
  });

const { classifyPhaseActivity } = proxyActivities<typeof activities>({
  startToCloseTimeout: "30 seconds",
  scheduleToCloseTimeout: "2 minutes",
  retry: {
    initialInterval: "1 second",
    backoffCoefficient: 2,
    maximumInterval: "30 seconds",
    maximumAttempts: 5,
  },
});

export interface CodeAgentInput {
  projectId: string;
  prompt: string;
}

export async function codeAgentWorkflow(input: CodeAgentInput) {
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

  const sandboxUrl = await createSandbox(input.projectId);
  const summary = input.prompt.trim() || "Build a useful product prototype";

  let decisionPhase: "design" | "build" | "review" = "build";

  try {
    const decisionHandle = await startChild(decisionAgentWorkflow, {
      workflowId: `decision-agent-${input.projectId}-${uuid4()}`,
      args: [{ content: summary }],
    });
    decisionPhase = await decisionHandle.result();
  } catch {
    decisionPhase = "build";
  }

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
    sandboxUrl: sandboxUrl,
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
