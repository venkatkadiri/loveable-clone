import { detectPii, redactPii } from "./middleware/pii";
import { detectPromptInjection } from "./middleware/prompt-injection";
import { validateAgentResult } from "./middleware/result-validation";
import {
  executeWithCircuitBreaker,
  CircuitBreakerOpenError,
} from "./circuit-breaker";
import type { GuardrailAgentName, GuardrailResult } from "./types";
import {
  langchainHumanApprovalMiddleware,
  langchainPiiMiddleware,
} from "./middleware/langchain";

export { langchainHumanApprovalMiddleware, langchainPiiMiddleware };

export interface GuardedAgentOptions<T> {
  agentName: GuardrailAgentName;
  input: string;
  operation: () => Promise<T>;
  expectedShape?: (result: T) => boolean;
  blockPromptInjection?: boolean;
}

export function runBeforeAgentGuardrails(input: string): GuardrailResult {
  const piiMatches = detectPii(input);
  const injection = detectPromptInjection(input);

  if (injection.detected) {
    return {
      allowed: false,
      sanitizedText: redactPii(input),
      reasons: ["Prompt injection attempt detected", ...injection.matches],
    };
  }

  return {
    allowed: true,
    sanitizedText: piiMatches.length > 0 ? redactPii(input) : input,
    reasons: piiMatches.map(
      (match) => `PII detected and redacted: ${match.type}`,
    ),
  };
}

export async function runGuardedAgent<T>(
  options: GuardedAgentOptions<T>,
): Promise<{ result: T; guardrail: GuardrailResult }> {
  const before = runBeforeAgentGuardrails(options.input);

  if (!before.allowed && options.blockPromptInjection !== false) {
    throw new Error(before.reasons.join("; "));
  }

  let result: T;

  try {
    result = await executeWithCircuitBreaker(
      options.agentName,
      options.operation,
    );
  } catch (error) {
    if (error instanceof CircuitBreakerOpenError) {
      throw error;
    }
    throw error;
  }

  const validation = validateAgentResult({
    agentName: options.agentName,
    result,
    expectedShape:
      options.expectedShape === undefined
        ? undefined
        : (value) => options.expectedShape!(value as T),
  });

  if (!validation.valid) {
    throw new Error(validation.reasons.join("; "));
  }

  if (typeof result === "string") {
    const piiMatches = detectPii(result);
    const injection = detectPromptInjection(result);

    if (piiMatches.length > 0 || injection.detected) {
      const sanitized = redactPii(result);
      return {
        result: sanitized as T,
        guardrail: {
          allowed: !injection.detected,
          sanitizedText: sanitized,
          reasons: [
            ...piiMatches.map((match) => `Output PII redacted: ${match.type}`),
            ...(injection.detected
              ? ["Prompt injection found in agent output"]
              : []),
          ],
        },
      };
    }
  }

  return {
    result,
    guardrail: before,
  };
}
