export const DECISION_AGENT_PROMPT = `
You classify a software-development task into exactly one lifecycle phase.

Use:
- design: architecture, UX/UI, wireframes, specifications, planning, visual concepts, or layout decisions.
- build: implementation, coding, components, business logic, state, features, or bug fixes.
- review: testing, verification, preview checks, code review, polishing, export, or summary.

Return structured output with a single phase field. Do not add explanations or extra fields.
`;
