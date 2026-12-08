import { describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import { mkdtempSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { branchName, commitAll, createWorktree, gitStatus, inspectRepo, mergeBaseIntoBranch, mergeIntoBase, removeWorktree, worktreePath, type GitRun } from "./gitOps";

// 本物の git を一時フォルダで動かす
const run: GitRun = (cwd, args) =>
  new Promise((resolve) =>
    execFile("git", args, { cwd, env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@e", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@e" } }, (err, stdout, stderr) =>
      resolve({ code: err ? (typeof err.code === "number" ? err.code : 1) : 0, stdout, stderr }),
    ),
  );
const sh = async (cwd: string, ...args: string[]) => {
  const o = await run(cwd, args);
  if (o.code) throw new Error(o.stderr);
  return o.stdout;
};

async function newRepo() {
  const dir = mkdtempSync(join(tmpdir(), "ao-repo-"));
  await sh(dir, "init", "-b", "main");
  writeFileSync(join(dir, "README.md"), "hello\n");
  await sh(dir, "add", "-A");
  await sh(dir, "commit", "-m", "init");
  return dir;
}

describe("git の操作（本物の git）", () => {
  it("リポジトリを調べ、プロジェクトごとの作業フォルダで作業して、ベースにマージする", async () => {
    const repo = await newRepo();
    const info = await inspectRepo(run, repo);
    expect(info.baseBranch).toBe("main");

    const data = mkdtempSync(join(tmpdir(), "ao-data-"));
    const wt = worktreePath(data, info.name, "proj-1234abcd");
    const branch = branchName("p1234abcd", new Date(2026, 11, 6).getTime());
    expect(branch).toBe("agent-office/20261206-p1234a");
    await createWorktree(run, repo, "main", branch, wt);
    expect(existsSync(join(wt, "README.md"))).toBe(true);

    // 2 つ目のプロジェクトも同じリポジトリに立てられる
    const wt2 = worktreePath(data, info.name, "proj-zzzz9999");
    await createWorktree(run, repo, "main", "agent-office/other", wt2);

    writeFileSync(join(wt, "a.txt"), "a\n");
    expect(await commitAll(run, wt, "a を足す（佐藤）")).toBe(true);
    expect(await commitAll(run, wt, "何もない")).toBe(false);

    // ベースが進んだら取り込める
    writeFileSync(join(repo, "b.txt"), "b\n");
    await sh(repo, "add", "-A");
    await sh(repo, "commit", "-m", "base を進める");
    let st = await gitStatus(run, wt, "main");
    expect(st.branch).toBe(branch);
    expect(st.ahead).toBe(1);
    expect(st.behind).toBe(1);
    expect(st.commits[0]).toContain("a を足す");
    await mergeBaseIntoBranch(run, wt, "main");
    st = await gitStatus(run, wt, "main");
    expect(st.behind).toBe(0);

    // メインのフォルダに変更があるとマージしない
    writeFileSync(join(repo, "dirty.txt"), "x\n");
    await expect(mergeIntoBase(run, repo, "main", branch)).rejects.toThrow("コミットしていない変更");
    await sh(repo, "add", "-A");
    await sh(repo, "commit", "-m", "片付け");
    await mergeIntoBase(run, repo, "main", branch);
    expect(existsSync(join(repo, "a.txt"))).toBe(true);

    await removeWorktree(run, repo, wt);
    expect(existsSync(wt)).toBe(false);
  });

  it("git でないフォルダは断る", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ao-plain-"));
    await expect(inspectRepo(run, dir)).rejects.toThrow("git のリポジトリではありません");
  });
});
