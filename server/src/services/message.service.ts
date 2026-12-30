import { Message } from "../../generated/prisma";
import {
  createMessage,
  findMessagesByProjectId,
} from "../repository/message.repository";
import { findProjectById } from "../repository/project.repository";
import { startAmendCodeAgentAsync } from "../temporal/client";

export async function getMessagesByProjectId(projectId: string) {
  return findMessagesByProjectId(projectId);
}

export async function addMessageToProject(
  projectId: string,
  content: string,
): Promise<Message | null> {
  const project = await findProjectById(projectId);

  if (!project) {
    return null;
  }

  const message = await createMessage({ projectId, content });

  void startAmendCodeAgentAsync({ projectId, prompt: content }).catch((error) => {
    console.error("Failed to start code agent workflow:", error);
  });

  return message;
}
