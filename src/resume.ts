// 前回アプリが途中で閉じた（落ちた）ときに中断した作業を見つけて、再開する
import type { AppData, Run } from "./types";

/** 会話の続きから再開するときに送る指示 */
export const RESUME_TEXT =
  "前回はアプリが途中で閉じたため、作業が中断しました。作業フォルダの今の状態を確かめて、中断したところから続けて、最後まで仕上げてください。";

/** 中断して、まだ再開するかどうかを決めていない実行（今も意味があるものだけ） */
export function interruptedRuns(data: AppData): Run[] {
  return data.runs.filter((r) => {
    if (!r.interrupted || r.interruptHandled) return false;
    const p = r.projectId ? data.projects.find((x) => x.id === r.projectId) : undefined;
    switch (r.kind) {
      case "task": {
        const t = data.tasks.find((x) => x.id === r.taskId);
        if (!t || t.lastRunId !== r.id || t.status !== "failed" || t.superseded) return false;
        return !p || p.status === "running";
      }
      case "plan":
        return p?.status === "failed" && p.planRunId === r.id;
      case "report":
        return p?.status === "failed" && p.reportRunId === r.id;
      case "hire": {
        const h = data.hireRequests.find((x) => x.id === r.hireRequestId);
        return !!h && h.status === "failed" && h.runId === r.id && !h.auto;
      }
    }
  });
}

/**
 * 中断したものを、また動く状態に戻す（実際に動かすのは自動の仕組み。「同時に進められる数」も守られる）。
 * タスクは、会話が残っていれば続きから、なければ最初からやり直す。計画・最終報告・採用の相談は最初からやり直す
 */
export function resumeInterrupted(data: AppData, runIds: string[], now = Date.now()): AppData {
  const targets = interruptedRuns(data).filter((r) => runIds.includes(r.id));
  if (!targets.length) return data;
  let d: AppData = { ...data, runs: data.runs.map((r) => (targets.some((t) => t.id === r.id) ? { ...r, interruptHandled: true } : r)) };
  for (const r of targets) {
    if (r.kind === "task") {
      d = {
        ...d,
        tasks: d.tasks.map((t) => {
          if (t.id !== r.taskId) return t;
          const emp = d.employees.find((e) => e.id === t.assigneeId);
          // 会話が残っていれば続きから（失敗のまま、順番が来たら続きを送る）。なければ最初からやり直す
          if (r.sessionId && emp?.agent === r.agent) return { ...t, queuedFollowUp: { text: RESUME_TEXT }, updatedAt: now };
          return { ...t, status: "todo", autoStart: true, queuedFollowUp: undefined, updatedAt: now };
        }),
      };
    } else if (r.kind === "plan" || r.kind === "report") {
      d = {
        ...d,
        projects: d.projects.map((p) =>
          p.id !== r.projectId
            ? p
            : r.kind === "plan"
              ? { ...p, status: "planning", planRunId: undefined, error: undefined, updatedAt: now }
              : { ...p, status: "running", reportRunId: undefined, error: undefined, updatedAt: now },
        ),
      };
    } else {
      d = { ...d, hireRequests: d.hireRequests.map((h) => (h.id === r.hireRequestId ? { ...h, status: "thinking", runId: undefined, error: undefined } : h)) };
    }
  }
  return d;
}

/** 同じタスクを続けて自動で再開するのは、この回数まで（毎回落ちるときに、繰り返し続けないように） */
export const MAX_AUTO_RESUME = 3;

/**
 * 起動したときに自動で再開してよいもの。
 * 再開した続きがまた中断した、が続いているタスクは、自動では再開せず、画面で選んでもらう
 */
export function autoResumable(data: AppData): Run[] {
  return interruptedRuns(data).filter((r) => {
    if (r.kind !== "task") return true;
    const runs = data.runs.filter((x) => x.kind === "task" && x.taskId === r.taskId).sort((a, b) => a.startedAt - b.startedAt);
    let n = 0;
    for (let i = runs.length - 1; i >= 0 && runs[i].interrupted && runs[i].prompt === RESUME_TEXT; i--) n++;
    return n < MAX_AUTO_RESUME;
  });
}
