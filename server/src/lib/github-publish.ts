import path from "node:path";
import { Sandbox } from "e2b";
import { env } from "../config/env";
import {
  provisionProjectSandbox,
  type FileCollection,
} from "./sandbox";

export type OutputPublishResult =
  | { status: "skipped"; reason: string }
  | { status: "published"; branch: string; pullRequestUrl: string };

interface PullRequestRecord {
  html_url: string;
}

const GITHUB_REQUEST_TIMEOUT_MS = 30_000;
const MAX_GITHUB_RATE_LIMIT_WAIT_MS = 2 * 60_000;
const MAX_GITHUB_REQUEST_ATTEMPTS = 3;

export class GitHubBackpressureError extends Error {
  constructor(status: number, retryAfterMs: number) {
    super(
      `GitHub rate limited the request (HTTP ${status}); retry after ${Math.ceil(retryAfterMs / 1_000)} seconds`,
    );
    this.name = "GitHubBackpressureError";
  }
}

function retryAfterMs(response: Response): number | null {
  const retryAfter = response.headers.get("retry-after");
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds)) return Math.max(0, seconds * 1_000);
    const retryAt = Date.parse(retryAfter);
    if (Number.isFinite(retryAt)) return Math.max(0, retryAt - Date.now());
  }

  if (response.headers.get("x-ratelimit-remaining") === "0") {
    const resetAt = Number(response.headers.get("x-ratelimit-reset"));
    if (Number.isFinite(resetAt) && resetAt > 0) {
      return Math.max(0, resetAt * 1_000 - Date.now());
    }
  }

  return null;
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchGitHubApi(
  url: string,
  init: RequestInit,
): Promise<Response> {
  const method = (init.method ?? "GET").toUpperCase();

  for (let attempt = 1; attempt <= MAX_GITHUB_REQUEST_ATTEMPTS; attempt++) {
    let response: Response;
    try {
      response = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(GITHUB_REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      if (method !== "GET" || attempt === MAX_GITHUB_REQUEST_ATTEMPTS) {
        throw error;
      }
      await wait(Math.min(30_000, 1_000 * 2 ** (attempt - 1)));
      continue;
    }

    const responseRetryAfter = retryAfterMs(response);
    let isRateLimited = response.status === 429 || responseRetryAfter !== null;
    if (response.status === 403 && !isRateLimited) {
      const responseText = await response.clone().text();
      isRateLimited = /rate limit/i.test(responseText);
    }

    if (isRateLimited) {
      const delayMs =
        responseRetryAfter ?? 60_000 * 2 ** (attempt - 1);
      await response.body?.cancel();
      if (
        attempt === MAX_GITHUB_REQUEST_ATTEMPTS ||
        delayMs > MAX_GITHUB_RATE_LIMIT_WAIT_MS
      ) {
        throw new GitHubBackpressureError(response.status, delayMs);
      }
      await wait(delayMs);
      continue;
    }

    if (
      method === "GET" &&
      [408, 500, 502, 503, 504].includes(response.status) &&
      attempt < MAX_GITHUB_REQUEST_ATTEMPTS
    ) {
      await response.body?.cancel();
      await wait(Math.min(30_000, 1_000 * 2 ** (attempt - 1)));
      continue;
    }

    return response;
  }

  throw new Error("GitHub API request exhausted its retry attempts");
}

function validateRepository(repository: string): void {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) {
    throw new Error("GITHUB_REPOSITORY must use the owner/repository format");
  }
}

function validateBranch(branch: string): void {
  if (
    !branch ||
    branch.startsWith("-") ||
    branch.includes("..") ||
    !/^[A-Za-z0-9._/-]+$/.test(branch)
  ) {
    throw new Error("GITHUB_BASE_BRANCH contains unsupported characters");
  }
}

function safeProjectId(projectId: string): string {
  if (!/^[A-Za-z0-9_-]+$/.test(projectId)) {
    throw new Error("Project ID contains unsupported characters");
  }
  return projectId;
}

function safeRelativeFilePath(relativePath: string): string {
  const normalized = relativePath.replace(/\\/g, "/");
  const parts = normalized.split("/");
  if (
    normalized.startsWith("/") ||
    parts.some((part) => !part || part === "." || part === "..") ||
    /[\u0000-\u001f\u007f]/.test(normalized)
  ) {
    throw new Error(`Unsafe generated file path: ${relativePath}`);
  }
  return parts.join("/");
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

async function runGitCommand(
  sandbox: Sandbox,
  command: string,
  envs: Record<string, string>,
) {
  const result = await sandbox.commands.run(command, {
    cwd: "/home/user",
    envs,
    requestTimeoutMs: env.GITHUB_OUTPUT_SANDBOX_TIMEOUT_MS,
  });
  if (result.exitCode !== 0) {
    throw new Error(
      `Git operation failed (exit ${result.exitCode}): ${result.stderr || result.stdout || result.error || "unknown error"}`,
    );
  }
  return result.stdout;
}

async function findPullRequest(
  repository: string,
  token: string,
  owner: string,
  branch: string,
  base: string,
): Promise<PullRequestRecord | null> {
  const params = new URLSearchParams({
    head: `${owner}:${branch}`,
    base,
    state: "all",
  });
  const response = await fetchGitHubApi(
    `https://api.github.com/repos/${repository}/pulls?${params}`,
    {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
      },
    },
  );
  if (!response.ok) {
    throw new Error(
      `GitHub could not look up the output pull request (HTTP ${response.status})`,
    );
  }
  const pullRequests = (await response.json()) as PullRequestRecord[];
  return pullRequests[0] ?? null;
}

async function createPullRequest(
  repository: string,
  token: string,
  branch: string,
  base: string,
  projectId: string,
): Promise<string> {
  const response = await fetchGitHubApi(
    `https://api.github.com/repos/${repository}/pulls`,
    {
      method: "POST",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      body: JSON.stringify({
        title: `Generated output for project ${projectId}`,
        head: branch,
        base,
        body: `Generated application files for project ${projectId} are in \`output/${projectId}/\`. This PR is restricted to the output directory.`,
      }),
    },
  );
  if (!response.ok) {
    throw new Error(
      `GitHub could not create the output pull request (HTTP ${response.status}): ${await response.text()}`,
    );
  }
  const pullRequest = (await response.json()) as PullRequestRecord;
  return pullRequest.html_url;
}

export async function publishOutputPullRequest(input: {
  projectId: string;
  workflowId: string;
  sandboxId: string;
  files: FileCollection;
}): Promise<OutputPublishResult> {
  const token = env.GITHUB_TOKEN.trim();
  const repository = env.GITHUB_REPOSITORY.trim();
  if (!token && !repository) {
    return { status: "skipped", reason: "GitHub publishing is not configured" };
  }
  if (!token || !repository) {
    throw new Error(
      "Set both GITHUB_TOKEN and GITHUB_REPOSITORY to enable GitHub publishing",
    );
  }

  validateRepository(repository);
  validateBranch(env.GITHUB_BASE_BRANCH);
  const projectId = safeProjectId(input.projectId);
  const repoWorkdir = path.posix.resolve(env.GITHUB_OUTPUT_REPO_WORKDIR);
  if (
    repoWorkdir === "/home/user" ||
    !repoWorkdir.startsWith("/home/user/")
  ) {
    throw new Error(
      "GITHUB_OUTPUT_REPO_WORKDIR must be a directory inside /home/user",
    );
  }
  const [owner] = repository.split("/");
  const workflowSlug = input.workflowId
    .replace(/[^A-Za-z0-9-]/g, "-")
    .slice(-48);
  const branch = `agent/output/${projectId}-${workflowSlug}`;
  const outputFiles = Object.entries(input.files).map(
    ([filePath, content]) => ({
      relativePath: safeRelativeFilePath(filePath),
      content,
    }),
  );
  if (outputFiles.length === 0) {
    return {
      status: "skipped",
      reason: "There are no generated files to publish",
    };
  }

  const existingPullRequest = await findPullRequest(
    repository,
    token,
    owner,
    branch,
    env.GITHUB_BASE_BRANCH,
  );
  if (existingPullRequest) {
    return {
      status: "published",
      branch,
      pullRequestUrl: existingPullRequest.html_url,
    };
  }

  // Workflow activities pass the project ID here, while E2B expects its own
  // sandbox ID. Resolve it through the project record before connecting.
  const e2bSandboxId = await provisionProjectSandbox(input.projectId);
  const sandbox = await Sandbox.connect(e2bSandboxId, {
    timeoutMs: env.GITHUB_OUTPUT_SANDBOX_TIMEOUT_MS,
  });
  const checkoutDir = `${repoWorkdir}-${projectId}`;
  const outputDir = `output/${projectId}`;
  const askpassPath = `/tmp/lovable-git-askpass-${projectId}.sh`;
  await sandbox.files.write(
    askpassPath,
    `#!/bin/sh\ncase "$1" in\n  *Username*) printf '%s\\n' 'x-access-token' ;;\n  *Password*) printf '%s\\n' "$GITHUB_TOKEN" ;;\n  *) exit 1 ;;\nesac\n`,
  );

  const commandEnvs = {
    GITHUB_TOKEN: token,
    GITHUB_REPOSITORY: repository,
    GITHUB_BASE_BRANCH: env.GITHUB_BASE_BRANCH,
    GITHUB_BRANCH: branch,
    GIT_ASKPASS: askpassPath,
    GIT_ASKPASS_REQUIRE: "force",
    GIT_TERMINAL_PROMPT: "0",
  };

  try {
    const checkoutCommand = [
      "set -eu",
      `chmod 700 ${shellQuote(askpassPath)}`,
      `rm -rf -- ${shellQuote(checkoutDir)}`,
      `git clone --single-branch --branch "$GITHUB_BASE_BRANCH" "https://github.com/$GITHUB_REPOSITORY.git" ${shellQuote(checkoutDir)}`,
      `git -C ${shellQuote(checkoutDir)} config user.name "Lovable Output Bot"`,
      `git -C ${shellQuote(checkoutDir)} config user.email "lovable-output-bot@users.noreply.github.com"`,
      `if git -C ${shellQuote(checkoutDir)} ls-remote --exit-code --heads origin "$GITHUB_BRANCH" >/dev/null 2>&1; then`,
      `  git -C ${shellQuote(checkoutDir)} fetch origin "$GITHUB_BRANCH:refs/remotes/origin/$GITHUB_BRANCH"`,
      `  git -C ${shellQuote(checkoutDir)} switch -C "$GITHUB_BRANCH" "origin/$GITHUB_BRANCH"`,
      '  echo "__BRANCH_EXISTS__"',
      "else",
      `  git -C ${shellQuote(checkoutDir)} switch -c "$GITHUB_BRANCH" "origin/$GITHUB_BASE_BRANCH"`,
      '  echo "__BRANCH_NEW__"',
      "fi",
      `git -C ${shellQuote(checkoutDir)} diff --name-only "origin/$GITHUB_BASE_BRANCH...HEAD"`,
    ].join("\n");
    const checkoutOutput = await runGitCommand(
      sandbox,
      checkoutCommand,
      commandEnvs,
    );
    const checkoutLines = checkoutOutput.split("\n").filter(Boolean);
    const branchMarkerIndex = checkoutLines.findIndex(
      (line) =>
        line === "__BRANCH_EXISTS__" || line === "__BRANCH_NEW__",
    );
    if (branchMarkerIndex < 0) {
      throw new Error("Could not identify the output branch state");
    }
    const branchMarker = checkoutLines[branchMarkerIndex];
    const existingBranchPathLines = checkoutLines.slice(branchMarkerIndex + 1);
    /*
     * Clone progress can be written before the marker. Ignore it and verify
     * only the branch diff printed after the marker.
     */
    const branchExists = branchMarker === "__BRANCH_EXISTS__";
    if (!branchExists && branchMarker !== "__BRANCH_NEW__") {
      throw new Error("Could not identify the output branch state");
    }
    const existingBranchFiles = existingBranchPathLines.join("\n");
    if (
      existingBranchFiles
        .split("\n")
        .filter(Boolean)
        .some((filePath) => !filePath.startsWith(`${outputDir}/`))
    ) {
      throw new Error(
        "Refusing to publish a branch that changes files outside output/",
      );
    }

    await runGitCommand(
      sandbox,
      `rm -rf -- ${shellQuote(path.posix.join(checkoutDir, outputDir))} && mkdir -p -- ${shellQuote(path.posix.join(checkoutDir, outputDir))}`,
      commandEnvs,
    );
    await Promise.all(
      outputFiles.map(({ relativePath, content }) =>
        sandbox.files.write(
          path.posix.join(checkoutDir, outputDir, relativePath),
          content,
        ),
      ),
    );

    const changedFiles = await runGitCommand(
      sandbox,
      [
        `git -C ${shellQuote(checkoutDir)} add -- ${shellQuote(outputDir)}`,
        `git -C ${shellQuote(checkoutDir)} diff --cached --name-only`,
      ].join(" && "),
      commandEnvs,
    );
    const changedPaths = changedFiles.split("\n").filter(Boolean);
    if (
      changedPaths.some((filePath) => !filePath.startsWith(`${outputDir}/`))
    ) {
      throw new Error("Refusing to publish staged changes outside output/");
    }

    if (changedPaths.length > 0) {
      await runGitCommand(
        sandbox,
        [
          `git -C ${shellQuote(checkoutDir)} commit -m ${shellQuote(`Add generated output for ${projectId}`)}`,
          `git -C ${shellQuote(checkoutDir)} push --set-upstream origin ${shellQuote(branch)}`,
        ].join(" && "),
        commandEnvs,
      );
    } else if (!branchExists) {
      return {
        status: "skipped",
        reason: "The generated output matches the base branch; no PR is needed",
      };
    }
  } finally {
    try {
      await sandbox.commands.run(`rm -f -- ${shellQuote(askpassPath)}`, {
        cwd: "/home/user",
        requestTimeoutMs: 10_000,
      });
    } catch {
      // The E2B sandbox is disposable; never mask the publish error on cleanup.
    }
  }

  const pullRequestUrl = await createPullRequest(
    repository,
    token,
    branch,
    env.GITHUB_BASE_BRANCH,
    projectId,
  );
  return { status: "published", branch, pullRequestUrl };
}
