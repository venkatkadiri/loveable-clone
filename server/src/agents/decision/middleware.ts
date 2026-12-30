import {
  createMiddleware,
  tool,
  type ModelRequest,
  type NormalizedSchemaInput,
  type WrapModelCallHandler,
} from "langchain";
import { z } from "zod";

import { executeDecisionChoice } from "./execute";
import type { DecisionAgentOptions } from "./types";

export const DECISION_TOOL_NAME = "askDecisionAgent";

export const DECISION_ROUTING_RULES = `
Decision routing (mandatory):
- You must not make decisions on your own.
- Whenever you need to make a decision, call the ${DECISION_TOOL_NAME} tool before acting.
  This includes choosing a lifecycle phase, deciding what to do next, picking between
  alternatives, resolving an error, or handing work off to another stage.
- Pass the decision question, 2-10 concrete choices, and any relevant context to ${DECISION_TOOL_NAME}.
- Wait for the Decision Agent's answer and follow it exactly. Never skip or override the Decision Agent.
`;

function wrapDecisionModelCall(
  request: ModelRequest<NormalizedSchemaInput<undefined>>,
  handler: WrapModelCallHandler<undefined>,
) {
  return handler({
    ...request,
    systemMessage: request.systemMessage.concat(
      `\n\n${DECISION_ROUTING_RULES}`,
    ),
  });
}

export function createDecisionMiddleware(
  agentName: string,
  options?: DecisionAgentOptions,
) {
  const askDecisionAgentTool = tool(
    async ({
      question,
      choices,
      context,
    }: {
      question: string;
      choices: string[];
      context?: string;
    }) => {
      const decision = await executeDecisionChoice(
        {
          requester: agentName,
          question,
          choices,
          context,
        },
        options,
      );

      return `Decision Agent selected: ${decision}`;
    },
    {
      name: DECISION_TOOL_NAME,
      description:
        "Mandatory decision gateway for this agent. Call this whenever you need to make a decision instead of deciding yourself. Provide the question, 2-10 allowed choices, and relevant context. The Decision Agent will select exactly one choice and you must follow it.",
      schema: z.object({
        question: z
          .string()
          .min(1)
          .describe("The decision that needs to be made."),
        choices: z
          .array(z.string().min(1))
          .min(2)
          .max(10)
          .describe("The concrete options the Decision Agent may choose from."),
        context: z
          .string()
          .optional()
          .describe("Relevant context the Decision Agent should consider."),
      }),
    },
  );

  return createMiddleware({
    name: "decisionAgentMiddleware",
    tools: [askDecisionAgentTool],
    wrapModelCall: wrapDecisionModelCall,
  });
}
