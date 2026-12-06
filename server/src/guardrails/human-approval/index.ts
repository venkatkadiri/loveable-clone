import type { HumanApprovalDecision, HumanApprovalRequest } from "../types";

export type HumanApprovalResolver = (
  request: HumanApprovalRequest,
) => Promise<HumanApprovalDecision>;

let resolver: HumanApprovalResolver | null = null;

export function configureHumanApprovalResolver(
  approvalResolver: HumanApprovalResolver,
): void {
  resolver = approvalResolver;
}

export async function requireHumanApproval(
  request: HumanApprovalRequest,
): Promise<void> {
  if (!resolver) {
    throw new Error(
      `Human approval is required for ${request.agentName}.${request.toolName}, but no approval resolver is configured`,
    );
  }

  const decision = await resolver(request);
  if (decision !== "approved") {
    throw new Error(
      `Sensitive tool ${request.toolName} was rejected for ${request.agentName}`,
    );
  }
}

export function isSensitiveTool(toolName: string): boolean {
  return [
    "terminal",
    "shell",
    "delete_file",
    "create_file",
    "write_file",
    "deploy",
    "publish",
    "database_mutation",
  ].includes(toolName);
}

export async function guardSensitiveTool(
  agentName: HumanApprovalRequest["agentName"],
  toolName: string,
  args: unknown,
  reason = "Sensitive tool access requires human approval",
): Promise<void> {
  if (!isSensitiveTool(toolName)) {
    return;
  }

  await requireHumanApproval({
    agentName,
    toolName,
    arguments: args,
    reason,
  });
}
