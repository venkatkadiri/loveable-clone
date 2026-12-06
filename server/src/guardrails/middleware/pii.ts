export interface PiiMatch {
  type: "email" | "phone" | "credit-card" | "ssn" | "ip-address" | "secret";
  value: string;
}

const PII_PATTERNS: Array<{ type: PiiMatch["type"]; pattern: RegExp }> = [
  { type: "email", pattern: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi },
  { type: "phone", pattern: /(?:\+?1[- .]?)?(?:\(?\d{3}\)?[- .]?){2}\d{4}\b/g },
  { type: "credit-card", pattern: /\b(?:\d[ -]*?){13,19}\b/g },
  { type: "ssn", pattern: /\b\d{3}-\d{2}-\d{4}\b/g },
  { type: "ip-address", pattern: /\b(?:\d{1,3}\.){3}\d{1,3}\b/g },
  {
    type: "secret",
    pattern:
      /\b(?:sk-[A-Za-z0-9_-]{12,}|(?:api[_-]?key|password|token|secret)\s*[:=]\s*\S+)\b/gi,
  },
];

export function detectPii(text: string): PiiMatch[] {
  const matches: PiiMatch[] = [];

  for (const { type, pattern } of PII_PATTERNS) {
    pattern.lastIndex = 0;
    for (const match of text.matchAll(pattern)) {
      if (match[0]) {
        matches.push({ type, value: match[0] });
      }
    }
  }

  return matches;
}

export function redactPii(text: string): string {
  let sanitized = text;

  for (const { type, pattern } of PII_PATTERNS) {
    pattern.lastIndex = 0;
    sanitized = sanitized.replace(pattern, `[REDACTED_${type.toUpperCase()}]`);
  }

  return sanitized;
}
