import type { GuardrailAgentName } from "../types";

interface CircuitState {
  failureCount: number;
  openUntil: number;
}

export interface CircuitBreakerOptions {
  failureThreshold?: number;
  resetTimeoutMs?: number;
}

const circuits = new Map<GuardrailAgentName, CircuitState>();

export class CircuitBreakerOpenError extends Error {
  constructor(agentName: GuardrailAgentName) {
    super(`Circuit breaker is open for ${agentName}`);
    this.name = "CircuitBreakerOpenError";
  }
}

export async function executeWithCircuitBreaker<T>(
  agentName: GuardrailAgentName,
  operation: () => Promise<T>,
  options: CircuitBreakerOptions = {},
): Promise<T> {
  const failureThreshold = options.failureThreshold ?? 3;
  const resetTimeoutMs = options.resetTimeoutMs ?? 30_000;
  const now = Date.now();
  const circuit = circuits.get(agentName) ?? {
    failureCount: 0,
    openUntil: 0,
  };

  if (circuit.openUntil > now) {
    throw new CircuitBreakerOpenError(agentName);
  }

  if (circuit.openUntil > 0 && circuit.openUntil <= now) {
    circuit.failureCount = 0;
    circuit.openUntil = 0;
  }

  try {
    const result = await operation();
    circuit.failureCount = 0;
    circuit.openUntil = 0;
    circuits.set(agentName, circuit);
    return result;
  } catch (error) {
    const status =
      typeof error === "object" &&
      error !== null &&
      "status" in error &&
      typeof (error as { status?: unknown }).status === "number"
        ? (error as { status: number }).status
        : undefined;

    if (status !== undefined && status >= 400 && status < 500) {
      circuits.set(agentName, {
        failureCount: 0,
        openUntil: 0,
      });
      throw error;
    }

    circuit.failureCount += 1;

    if (circuit.failureCount >= failureThreshold) {
      circuit.openUntil = now + resetTimeoutMs;
    }

    circuits.set(agentName, circuit);
    throw error;
  }
}

export function getCircuitBreakerState(agentName: GuardrailAgentName) {
  return (
    circuits.get(agentName) ?? {
      failureCount: 0,
      openUntil: 0,
    }
  );
}
