export type GuardrailAgentName =
  | "decision"
  | "planner"
  | "designer"
  | "builder"
  | "reviewer"
  | "title"
  | "response";

export interface GuardrailResult {
  allowed: boolean;
  sanitizedText: string;
  reasons: string[];
}

export interface HumanApprovalRequest {
  agentName: GuardrailAgentName;
  toolName: string;
  arguments: unknown;
  reason: string;
}

export type HumanApprovalDecision = "approved" | "rejected";
