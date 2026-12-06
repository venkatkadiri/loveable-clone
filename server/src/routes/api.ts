import { Router } from "express";
import { healthCheck } from "../controllers/health";
import { projectRouter } from "./project.router";
import { approvalRouter } from "./approval.router";

export const apiRouter = Router();

apiRouter.get("/health", healthCheck);
apiRouter.use("/projects", projectRouter);
apiRouter.use("/approvals", approvalRouter);
