import type { Request, Response } from "express";
import { getWorkflowApproval, sendWorkflowApproval } from "../temporal/client";

export async function getApprovalStatus(
  req: Request,
  res: Response,
): Promise<void> {
  const workflowId = String(req.params.workflowId ?? "").trim();

  if (!workflowId) {
    res.status(400).json({ error: "workflowId is required" });
    return;
  }

  try {
    const approval = await getWorkflowApproval(workflowId);
    res.status(200).json({ workflowId, approval });
  } catch (error) {
    res.status(404).json({
      error: "Approval workflow not found",
      details: error instanceof Error ? error.message : String(error),
    });
  }
}

export async function submitApproval(
  req: Request,
  res: Response,
): Promise<void> {
  const workflowId = String(req.params.workflowId ?? "").trim();
  const { decision, reason } = req.body as {
    decision?: unknown;
    reason?: unknown;
  };

  if (!workflowId) {
    res.status(400).json({ error: "workflowId is required" });
    return;
  }

  if (decision !== "approve" && decision !== "reject") {
    res.status(400).json({
      error: "decision must be either 'approve' or 'reject'",
    });
    return;
  }

  try {
    await sendWorkflowApproval(workflowId, {
      decision,
      reason:
        typeof reason === "string" && reason.trim() ? reason.trim() : undefined,
    });

    res.status(200).json({
      workflowId,
      decision,
      reason:
        typeof reason === "string" && reason.trim() ? reason.trim() : undefined,
    });
  } catch (error) {
    res.status(404).json({
      error: "Approval workflow not found or no longer running",
      details: error instanceof Error ? error.message : String(error),
    });
  }
}
