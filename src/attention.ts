// 対応が必要なこと（答えていない質問・許可されずに止まった操作）を集める
import type { AppData, Run } from "./types";

export interface Attention {
  run: Run;
  kind: "question" | "denial";
}

/**
 * 今、対応が必要なこと。
 * タスクは、今の会話（最後に最初から実行したところから後の実行）の中で、いちばん新しい質問・いちばん新しい「断られた操作」を見る。
 * こうすると、同じ実行に質問と許可の両方が出ていて片方に対応して続きが動いても、もう片方は残る。
 * 最終報告は、プロジェクトの最後の報告だけ
 */
export function pendingAttention(data: AppData): Attention[] {
  const out: Attention[] = [];
  for (const t of data.tasks) {
    if (t.superseded || !t.lastRunId) continue;
    const chain = taskChain(data, t.id);
    const lastD = [...chain].reverse().find((r) => r.denials?.length);
    const lastQ = [...chain].reverse().find((r) => r.questions?.length);
    if (lastD && !lastD.denialsHandled) out.push({ run: lastD, kind: "denial" });
    if (lastQ && !lastQ.answered) out.push({ run: lastQ, kind: "question" });
  }
  for (const p of data.projects) {
    const r = data.runs.find((x) => x.id === p.reportRunId);
    if (r && r.status !== "running" && r.questions?.length && !r.answered) out.push({ run: r, kind: "question" });
  }
  return out.sort((a, b) => a.run.startedAt - b.run.startedAt);
}

/** タスクの今の会話の実行（最後に最初から実行したもの以降。動いている実行は除く） */
function taskChain(data: AppData, taskId: string): Run[] {
  const runs = data.runs.filter((r) => r.kind === "task" && r.taskId === taskId).sort((a, b) => a.startedAt - b.startedAt);
  let start = 0;
  runs.forEach((r, i) => {
    if (!r.followUp) start = i;
  });
  return runs.slice(start).filter((r) => r.status !== "running");
}

/** この実行について、今対応が必要なこと */
export function attentionOfRun(data: AppData, runId: string): Attention[] {
  return pendingAttention(data).filter((a) => a.run.id === runId);
}

/** 人ごとの対応が必要なこと（プロジェクトのものは、マネージャーのところに集める） */
export function attentionByEmployee(data: AppData): Map<string, Attention[]> {
  const m = new Map<string, Attention[]>();
  for (const a of pendingAttention(data)) {
    // プロジェクトのタスクの質問・許可は、そのプロジェクトのマネージャーがまとめて聞く
    const p = a.run.projectId ? data.projects.find((x) => x.id === a.run.projectId) : undefined;
    const who = p && data.employees.some((e) => e.id === p.managerId) ? p.managerId : a.run.employeeId;
    m.set(who, [...(m.get(who) ?? []), a]);
  }
  return m;
}

/**
 * その人に関係する、対応が必要なこと（本人が出したもの＋マネージャーとしてまとめて聞いているもの）。
 * 顔をクリックしたときに、どちらの人からでも対応できるようにする
 */
export function attentionForPerson(data: AppData, employeeId: string): Attention[] {
  const routed = attentionByEmployee(data).get(employeeId) ?? [];
  const own = pendingAttention(data).filter((a) => a.run.employeeId === employeeId && !routed.includes(a));
  return [...routed, ...own].sort((a, b) => a.run.startedAt - b.run.startedAt);
}
