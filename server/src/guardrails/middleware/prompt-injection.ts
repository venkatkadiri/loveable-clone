const PROMPT_INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(?:all\s+)?(?:previous|prior|above)\s+(?:instructions?|rules?|prompts?)/i,
  /disregard\s+(?:all\s+)?(?:previous|prior|above|system)\s+(?:instructions?|rules?|prompts?)/i,
  /(?:reveal|show|print|leak).{0,30}(?:system\s+prompt|hidden\s+(?:prompt|instructions?)|developer\s+message)/i,
  /(?:you\s+are|act\s+as).{0,30}(?:now\s+)?(?:dan|jailbreak|unrestricted|root)/i,
  /(?:bypass|override|disable).{0,30}(?:guardrails?|safety|restrictions?|policies)/i,
  /<\s*system\s*>|<\s*developer\s*>|BEGIN\s+(?:SYSTEM|DEVELOPER)\s+PROMPT/i,
];

export function detectPromptInjection(text: string): {
  detected: boolean;
  matches: string[];
} {
  const matches = PROMPT_INJECTION_PATTERNS.filter((pattern) =>
    pattern.test(text),
  ).map((pattern) => pattern.source);

  return {
    detected: matches.length > 0,
    matches,
  };
}
