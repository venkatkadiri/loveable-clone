import { humanInTheLoopMiddleware, piiMiddleware } from "langchain";

export const langchainPiiMiddleware = [
  piiMiddleware("email", {
    strategy: "redact",
    applyToInput: true,
    applyToOutput: true,
  }),
  piiMiddleware("credit_card", {
    strategy: "redact",
    applyToInput: true,
    applyToOutput: true,
  }),
  piiMiddleware("ip", {
    strategy: "redact",
    applyToInput: true,
    applyToOutput: true,
  }),
];

export const langchainHumanApprovalMiddleware = humanInTheLoopMiddleware({
  interruptOn: {
    terminal: {
      allowedDecisions: ["approve", "reject"],
      description: "Approve terminal or shell command execution",
    },
    shell: {
      allowedDecisions: ["approve", "reject"],
      description: "Approve shell command execution",
    },
    delete_file: {
      allowedDecisions: ["approve", "reject"],
      description: "Approve file deletion",
    },
    write_file: {
      allowedDecisions: ["approve", "edit", "reject"],
      description: "Approve file write",
    },
    create_file: {
      allowedDecisions: ["approve", "edit", "reject"],
      description: "Approve file creation",
    },
    deploy: {
      allowedDecisions: ["approve", "reject"],
      description: "Approve deployment",
    },
    publish: {
      allowedDecisions: ["approve", "reject"],
      description: "Approve publishing",
    },
    database_mutation: {
      allowedDecisions: ["approve", "edit", "reject"],
      description: "Approve database mutation",
    },
  },
});
