import { useEffect, useState } from "react";
import { backend } from "../backend";
import {
  commitAll, createPullRequest, gitStatus, mergeBaseIntoBranch, mergeIntoBase, push, removeWorktree, type GitRun, type GitStatus,
} from "../gitOps";
import { Download, FolderOpen, FolderX, GitBranch, GitCommitHorizontal, GitMerge, GitPullRequest, Ic, RefreshCw, Upload, Warning } from "../icons";
import { useStore } from "../store";
import { fmtTime } from "../stats";
import type { Project } from "../types";
import { confirmAsk } from "../ui";

const run: GitRun = (cwd, args) => backend.git(cwd, args);
const gh: GitRun = (cwd, args) => backend.gh(cwd, args);

/** プロジェクトの git（作業フォルダとブランチ）を見て、コミット・プッシュ・マージなどをする */
export default function GitPanel({ project }: { project: Project }) {
  const { state, dispatch, busyEmployeeIds } = useStore();
  const g = project.git!;
  const repo = state.data.repositories.find((r) => r.id === g.repoId);
  const [st, setSt] = useState<GitStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [out, setOut] = useState<{ ok: boolean; text: string } | null>(null);
  const [message, setMessage] = useState("");
  const ready = g.status === "ready";
  // エージェントが動いているあいだは、作業フォルダを書き換える操作をしない
  const agentWorking = state.data.runs.some((r) => r.status === "running" && r.projectId === project.id && busyEmployeeIds.has(r.employeeId));

  const patchGit = (patch: Partial<typeof g>) => {
    const cur = state.data.projects.find((p) => p.id === project.id);
    if (cur?.git) dispatch({ type: "upsertProject", project: { ...cur, git: { ...cur.git, ...patch } } });
  };

  const refresh = async () => {
    if (!ready) return;
    try {
      setSt(await gitStatus(run, g.worktree, g.baseBranch));
    } catch (e) {
      setOut({ ok: false, text: String(e instanceof Error ? e.message : e) });
    }
  };
  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id, g.status, state.data.runs.length]);

  const act = async (label: string, fn: () => Promise<string | void>, after?: () => void) => {
    setBusy(label);
    setOut(null);
    try {
      const text = await fn();
      setOut({ ok: true, text: `${label}: 完了${text ? `\n${text}` : ""}` });
      after?.();
    } catch (e) {
      setOut({ ok: false, text: `${label}: ${e instanceof Error ? e.message : e}` });
    } finally {
      setBusy(null);
      await refresh();
    }
  };

  if (!repo) return <div className="task-error"><Ic icon={Warning} size={13} /> リポジトリの登録が外されています。</div>;

  return (
    <div className="panel-section git-panel">
      <h3><Ic icon={GitBranch} size={14} /> Git</h3>
      <div className="git-facts">
        <span><b>{repo.name}</b></span>
        <span className="tag mono"><Ic icon={GitBranch} size={12} /> {g.branch}</span>
        <span className="muted small">← {g.baseBranch} から</span>
        {g.autoCommit && <span className="muted small">タスクごとに自動でコミット</span>}
        {g.pushedAt && <span className="muted small">プッシュ {fmtTime(g.pushedAt)}</span>}
        {g.mergedAt && <span className="tag success">マージ済み {fmtTime(g.mergedAt)}</span>}
      </div>
      <div className="folder-row">
        <span className="muted small git-path" title={g.worktree}>作業フォルダ: {g.status === "removed" ? "（片付けました）" : g.worktree}</span>
        {g.status === "ready" && <button className="btn small" onClick={() => void backend.revealFolder(g.worktree)}><Ic icon={FolderOpen} size={12} /> 開く</button>}
      </div>
      {g.status === "creating" && <div className="hint">作業フォルダとブランチを作っています…</div>}
      {g.error && <div className="task-error"><Ic icon={Warning} size={13} /> {g.error}</div>}

      {ready && (
        <>
          {st && (
            <div className="git-status">
              <span>{g.baseBranch} より <b>{st.ahead}</b> コミット進んでいる</span>
              {st.behind > 0 && <span className="git-warn">{g.baseBranch} が <b>{st.behind}</b> コミット進んでいます（取り込めます）</span>}
              {st.unpushed !== null && <span>{st.unpushed > 0 ? `まだプッシュしていないコミット ${st.unpushed}` : "プッシュ済み"}</span>}
              <span>{st.changes.length ? `コミットしていない変更 ${st.changes.length} 件` : "コミットしていない変更なし"}</span>
            </div>
          )}
          {st && st.changes.length > 0 && <pre className="git-list">{st.changes.slice(0, 20).join("\n")}{st.changes.length > 20 ? "\n…" : ""}</pre>}
          {st && st.commits.length > 0 && (
            <details>
              <summary className="muted small">このブランチのコミット（{st.commits.length}）</summary>
              <pre className="git-list">{st.commits.join("\n")}</pre>
            </details>
          )}
          {agentWorking && <div className="hint">社員が作業中のあいだは、git の操作はできません。</div>}
          <div className="input-row">
            <input value={message} onChange={(e) => setMessage(e.target.value)} placeholder="コミットのメッセージ（空なら「手動のコミット」）" />
            <button
              className="btn"
              disabled={!!busy || agentWorking || !st?.changes.length}
              onClick={() => act("コミット", async () => ((await commitAll(run, g.worktree, message.trim() || "手動のコミット")) ? "" : "変更はありませんでした"), () => setMessage(""))}
            >
              <Ic icon={GitCommitHorizontal} size={14} /> コミット
            </button>
          </div>
          <div className="git-actions">
            <button className="btn" disabled={!!busy} onClick={refresh}><Ic icon={RefreshCw} size={13} /> 状態を更新</button>
            <button className="btn" disabled={!!busy || agentWorking} onClick={() => act(`${g.baseBranch} の最新を取り込む`, () => mergeBaseIntoBranch(run, g.worktree, g.baseBranch))}>
              <Ic icon={Download} size={13} /> {g.baseBranch} を取り込む
            </button>
            <button className="btn" disabled={!!busy || agentWorking} onClick={() => act("プッシュ", () => push(run, g.worktree, g.branch), () => patchGit({ pushedAt: Date.now() }))}>
              <Ic icon={Upload} size={13} /> プッシュ
            </button>
            <button
              className="btn"
              disabled={!!busy || agentWorking}
              onClick={() =>
                act("プルリクエスト", () =>
                  createPullRequest(gh, g.worktree, g.baseBranch, g.branch, project.title, `${project.goal}\n\n${project.report ? `## 最終報告\n${project.report}\n\n` : ""}Agent Office のプロジェクトから作りました。`),
                )
              }
              title="GitHub の gh コマンドで作ります（先にプッシュしてください）"
            >
              <Ic icon={GitPullRequest} size={13} /> プルリクエストを作る
            </button>
            <button
              className="btn"
              disabled={!!busy || agentWorking}
              onClick={async () => {
                if (!(await confirmAsk(`「${g.branch}」を「${g.baseBranch}」にマージしますか？\n（メインのフォルダ ${repo.path} で、マージのコミットを作ります）`))) return;
                await act(`${g.baseBranch} にマージ`, () => mergeIntoBase(run, repo.path, g.baseBranch, g.branch), () => patchGit({ mergedAt: Date.now() }));
              }}
            >
              <Ic icon={GitMerge} size={13} /> {g.baseBranch} にマージ
            </button>
            <button
              className="btn ghost"
              disabled={!!busy || agentWorking}
              onClick={async () => {
                if (!(await confirmAsk("作業フォルダを片付けますか？（ブランチ「" + g.branch + "」は残ります。コミットしていない変更があると片付けられません）"))) return;
                await act("作業フォルダを片付ける", () => removeWorktree(run, repo.path, g.worktree), () => patchGit({ status: "removed" }));
              }}
            >
              <Ic icon={FolderX} size={13} /> 作業フォルダを片付ける
            </button>
          </div>
        </>
      )}
      {busy && <div className="hint">{busy}をしています…</div>}
      {out && <pre className={`git-out ${out.ok ? "ok" : "ng"}`}>{out.text}</pre>}
    </div>
  );
}
