// git の操作（プロジェクトごとの作業フォルダ＝worktree とブランチ、コミット・プッシュ・マージなど）。
// git を動かす関数（run）を外から渡すので、テストでは本物の git を一時フォルダで動かせる
import type { GitOutput } from "./backend";

export type GitRun = (cwd: string, args: string[]) => Promise<GitOutput>;

export class GitError extends Error {
  constructor(message: string, public output?: GitOutput) {
    super(message);
  }
}

async function must(run: GitRun, cwd: string, args: string[]): Promise<string> {
  const out = await run(cwd, args);
  if (out.code !== 0) throw new GitError((out.stderr || out.stdout).trim() || `git ${args[0]} が失敗しました`, out);
  return out.stdout;
}

/** フォルダが git のリポジトリかを確かめ、名前とベースのブランチを読み取る */
export async function inspectRepo(run: GitRun, path: string): Promise<{ root: string; name: string; baseBranch: string }> {
  let root: string;
  try {
    root = (await must(run, path, ["rev-parse", "--show-toplevel"])).trim();
  } catch {
    throw new GitError("git のリポジトリではありません（git init されたフォルダを選んでください）");
  }
  const name = root.split(/[\\/]/).filter(Boolean).pop() ?? root;
  let baseBranch = "";
  const head = await run(root, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]);
  if (head.code === 0 && head.stdout.trim()) baseBranch = head.stdout.trim().replace(/^origin\//, "");
  if (!baseBranch) baseBranch = (await must(run, root, ["rev-parse", "--abbrev-ref", "HEAD"])).trim();
  return { root, name, baseBranch };
}

/** プロジェクトのブランチ名（例: agent-office/20261206-ab12cd） */
export function branchName(projectId: string, now: number): string {
  const d = new Date(now);
  const p = (n: number) => String(n).padStart(2, "0");
  return `agent-office/${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${projectId.replace(/[^a-zA-Z0-9]/g, "").slice(0, 6)}`;
}

/** プロジェクト専用の作業フォルダの場所（アプリのデータのフォルダの中） */
export function worktreePath(dataDir: string, repoName: string, projectId: string): string {
  const safe = repoName.replace(/[^\w.-]+/g, "_").slice(0, 40) || "repo";
  return `${dataDir.replace(/[\\/]+$/, "")}/worktrees/${safe}-${projectId.replace(/[^a-zA-Z0-9]/g, "").slice(0, 8)}`;
}

/** ベースのブランチから、新しいブランチと作業フォルダを作る */
export async function createWorktree(run: GitRun, repoPath: string, baseBranch: string, branch: string, path: string) {
  await must(run, repoPath, ["worktree", "add", "-b", branch, path, baseBranch]);
}

export interface GitStatus {
  branch: string;
  /** ベースより進んでいる・遅れているコミットの数 */
  ahead: number;
  behind: number;
  /** リモートにまだ送っていないコミットの数（追跡ブランチがあるとき） */
  unpushed: number | null;
  /** まだコミットしていない変更（"M README.md" など） */
  changes: string[];
  /** ベースから進んだコミット */
  commits: string[];
}

export async function gitStatus(run: GitRun, worktree: string, baseBranch: string): Promise<GitStatus> {
  const st = await must(run, worktree, ["status", "--porcelain=v1", "-b"]);
  const lines = st.split("\n").filter(Boolean);
  const head = lines[0]?.startsWith("## ") ? lines.shift()!.slice(3) : "";
  const branch = head.split("...")[0];
  const tracking = head.includes("...");
  const ahead = /ahead (\d+)/.exec(head);
  const counts = (await must(run, worktree, ["rev-list", "--left-right", "--count", `${baseBranch}...HEAD`])).trim().split(/\s+/).map(Number);
  const log = await must(run, worktree, ["log", "--oneline", "-n", "30", `${baseBranch}..HEAD`]);
  return {
    branch,
    behind: counts[0] || 0,
    ahead: counts[1] || 0,
    unpushed: tracking ? Number(ahead?.[1] ?? 0) : null,
    changes: lines,
    commits: log.split("\n").filter(Boolean),
  };
}

/** まだの変更をすべてコミットする（変更がなければ何もしない）。コミットしたら true */
export async function commitAll(run: GitRun, worktree: string, message: string): Promise<boolean> {
  await must(run, worktree, ["add", "-A"]);
  const diff = await run(worktree, ["diff", "--cached", "--quiet"]);
  if (diff.code === 0) return false;
  await must(run, worktree, ["commit", "-m", message]);
  return true;
}

/** ベースのブランチの最新を、このブランチに取り込む */
export async function mergeBaseIntoBranch(run: GitRun, worktree: string, baseBranch: string): Promise<string> {
  return must(run, worktree, ["merge", "--no-edit", baseBranch]);
}

export async function push(run: GitRun, worktree: string, branch: string): Promise<string> {
  const out = await run(worktree, ["push", "-u", "origin", branch]);
  if (out.code !== 0) throw new GitError((out.stderr || out.stdout).trim() || "プッシュに失敗しました", out);
  return (out.stdout + out.stderr).trim();
}

export async function createPullRequest(gh: GitRun, worktree: string, baseBranch: string, branch: string, title: string, body: string): Promise<string> {
  return (await must(gh, worktree, ["pr", "create", "--base", baseBranch, "--head", branch, "--title", title, "--body", body])).trim();
}

/**
 * このブランチをベースにマージする。メインのリポジトリのフォルダがベースのブランチで、
 * コミットしていない変更がないときだけ行う（作業中のものを壊さないため）
 */
export async function mergeIntoBase(run: GitRun, repoPath: string, baseBranch: string, branch: string): Promise<string> {
  const current = (await must(run, repoPath, ["rev-parse", "--abbrev-ref", "HEAD"])).trim();
  if (current !== baseBranch)
    throw new GitError(`メインのフォルダが「${current}」になっています。「${baseBranch}」に切り替えてからマージしてください。`);
  const dirty = (await must(run, repoPath, ["status", "--porcelain"])).trim();
  if (dirty) throw new GitError("メインのフォルダに、コミットしていない変更があります。片付けてからマージしてください。");
  return must(run, repoPath, ["merge", "--no-ff", "--no-edit", branch]);
}

/** 作業フォルダを消す（ブランチは残す） */
export async function removeWorktree(run: GitRun, repoPath: string, worktree: string): Promise<void> {
  await must(run, repoPath, ["worktree", "remove", worktree]);
}
