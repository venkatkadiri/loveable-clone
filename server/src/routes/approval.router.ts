import Router from "express";
import { getApprovalStatus, submitApproval } from "../controllers/approval";

export const approvalRouter = Router();

approvalRouter.get("/:workflowId", getApprovalStatus);
approvalRouter.post("/:workflowId", submitApproval);
