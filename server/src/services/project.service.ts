import type { Project } from "../../generated/prisma/client";
import {
  findAllProjects,
  findProjectById,
  CreateProjectWithMessageInput,
  createProjectWithMessage,
} from "../repository/project.repository";
import { generateSlug } from "random-word-slugs";
import { compileSandbox } from "../lib/sandbox";
import {
  createCodeAgentWorkflowId,
  startCodeAgentAsync,
} from "../temporal/client";

export async function getAllProjects(): Promise<Project[]> {
  return findAllProjects();
}

export async function getProjectById(id: string): Promise<Project | null> {
  return findProjectById(id);
}

export async function getProjectPreviewHtml(
  projectId: string,
): Promise<string | null> {
  const project = await findProjectById(projectId);
  if (!project) {
    return null;
  }

  return compileSandbox(projectId);
}

export async function createProject(messageContent: string) {
  const name = generateSlug(3, { format: "kebab" });
  const project = await createProjectWithMessage({ name, messageContent });

  const workflowId = createCodeAgentWorkflowId(project.id);
  void startCodeAgentAsync(
    {
      projectId: project.id,
      prompt: messageContent,
    },
    workflowId,
  ).catch((error) => {
    console.error("Failed to start code agent workflow:", error);
  });

  return {
    project,
    workflowId,
  };
}
