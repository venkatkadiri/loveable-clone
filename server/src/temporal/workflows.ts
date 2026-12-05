import { proxyActivities, startChild, uuid4 } from "@temporalio/workflow";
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
