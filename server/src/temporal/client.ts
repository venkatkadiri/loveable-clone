import { randomUUID } from "node:crypto";
import { Client, Connection } from "@temporalio/client";
import { env } from "../config/env";
import { retryWithExponentialBackoff } from "../utils/retry";
import {
  codeAgentWorkflow,
  amendCodeAgentWorkflow,
  pingWorkflow,
  type CodeAgentInput,
} from "./workflows";

export async function startCodeAgent(
  input: CodeAgentInput,
): Promise<Awaited<ReturnType<typeof codeAgentWorkflow>>> {
  const client = await connect();

  const handle = await client.workflow.start(codeAgentWorkflow, {
    taskQueue: env.TEMPORAL_TASK_QUEUE,
    workflowId: `code-agent-${Date.now()}`,
    args: [input],
  });

  return handle.result();
}

export async function connect(): Promise<Client> {
  return retryWithExponentialBackoff(
    async () => {
      const connection = await Connection.connect({
        address: env.TEMPORAL_ADDRESS,
      });

      return new Client({
        connection,
        namespace: env.TEMPORAL_NAMESPACE,
      });
    },
    { label: "Temporal client connect" },
  );
}

export async function startPing(name: string): Promise<string> {
  const client = await connect();

  const handle = await client.workflow.start(pingWorkflow, {
    taskQueue: env.TEMPORAL_TASK_QUEUE,
    workflowId: `ping-${Date.now()}`,
    args: [name],
  });

  return handle.result();
}

export async function getWorkflowApproval(workflowId: string) {
  const client = await connect();
  const handle = client.workflow.getHandle(workflowId);
  return handle.query("approvalStatus");
}

export async function sendWorkflowApproval(
  workflowId: string,
  payload: { decision: "approve" | "reject"; reason?: string },
): Promise<void> {
  const client = await connect();
  const handle = client.workflow.getHandle(workflowId);
  await handle.signal("humanApproval", payload);
}

export async function startCodeAgentAsync(
  input: CodeAgentInput,
  workflowId = createCodeAgentWorkflowId(input.projectId),
): Promise<string> {
  const client = await connect();

  await client.workflow.start(codeAgentWorkflow, {
    taskQueue: env.TEMPORAL_TASK_QUEUE,
    workflowId,
    args: [input],
  });

  return workflowId;
}

export async function startAmendCodeAgentAsync(
  input: CodeAgentInput,
  workflowId = createCodeAgentWorkflowId(input.projectId),
): Promise<string> {
  const client = await connect();

  await client.workflow.start(amendCodeAgentWorkflow, {
    taskQueue: env.TEMPORAL_TASK_QUEUE,
    workflowId,
    args: [input],
  });

  return workflowId;
}

export function createCodeAgentWorkflowId(projectId: string): string {
  return `code-agent-${projectId}-${randomUUID()}`;
}

export async function main(): Promise<void> {
  const name = process.argv[2] ?? "temporal";
  const result = await startPing(name);
  console.log(`pingWorkflow result: ${result}`);
}

if (process.argv[1] && process.argv[1].endsWith("src/temporal/client.ts")) {
  main().catch((error) => {
    console.error("Temporal client failed:", error);
    process.exit(1);
  });
}
