export interface ResultValidationInput {
  agentName: string;
  result: unknown;
  expectedShape?: (result: unknown) => boolean;
}

export function validateAgentResult(input: ResultValidationInput): {
  valid: boolean;
  reasons: string[];
} {
  const reasons: string[] = [];

  if (input.result == null) {
    reasons.push("Agent result is null or undefined");
  }

  if (typeof input.result === "string" && input.result.trim().length === 0) {
    reasons.push("Agent result is an empty string");
  }

  if (input.expectedShape && !input.expectedShape(input.result)) {
    reasons.push(`Agent ${input.agentName} returned an invalid result shape`);
  }

  return {
    valid: reasons.length === 0,
    reasons,
  };
}
