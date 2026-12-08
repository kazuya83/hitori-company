// マネージャーによる割り振りと、社員どうしの引き継ぎの決まりごと（画面に依存しない純粋な関数）
import { AGENTS } from "./agents";
import type { AppData, Employee, PlanItem, Project, RelayStep, Run, Task } from "./types";
import { QUESTIONS_INSTRUCTION, withoutQuestions } from "./questions";
import { rescheduleInstruction } from "./reschedule";

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n) + "…" : s);

export const MAX_PLAN_TASKS = 10;

/** マネージャーが割り振る相手（部署のマネージャーなら、その部署の社員。いなければ全員） */
export function membersFor(manager: Employee | undefined, data: AppData): Employee[] {
  const members = data.employees.filter((e) => e.kind === "member");
  if (!manager?.departmentId) return members;
  const mine = members.filter((e) => e.departmentId === manager.departmentId);
  return mine.length ? mine : members;
}

/**
 * 計画・最終報告に渡す目標の文。続きの回なら、これまでの最終報告・終わったタスク・追加の指示も入れる
 */
export function goalWithContext(project: Project, data: AppData): string {
  return [goalWithFollowUps(project, data), planFeedbackText(project)].filter(Boolean).join("\n\n");
}

/** 計画の立て直しを頼まれたときに、マネージャーへ伝えること（前の計画と、それへの意見） */
export function planFeedbackText(project: Project): string {
  const list = project.planFeedback ?? [];
  const last = list[list.length - 1];
  if (!last) return "";
  return [
    last.previousPlan.length ? `# 前に立てた計画（依頼した人から、立て直しを頼まれました）\n${last.previousPlan.join("\n")}` : "",
    list.length > 1 ? `# これまでの計画への意見\n${list.slice(0, -1).map((f) => `- ${clip(f.text, 300)}`).join("\n")}` : "",
    last.text.trim()
      ? `# 計画への意見（なぜ前の計画ではダメか・何をしてほしいか。必ず反映すること）\n${last.text.trim()}`
      : "# 計画への意見\n理由は書かれていませんが、前の計画とは違う、よりよい計画にしてください。",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** 計画を、意見を書くときに見せる行にする */
export function planLines(plan: PlanItem[], data: AppData): string[] {
  return plan.map((it, i) => {
    const who = data.employees.find((e) => e.id === it.assigneeId)?.name ?? "担当なし";
    const after = it.after.map((k) => plan.findIndex((x) => x.key === k) + 1).filter((n) => n > 0);
    return `${i + 1}. ${it.title}（担当: ${who}${after.length ? `・${after.join("、")} のあと` : ""}）`;
  });
}

function goalWithFollowUps(project: Project, data: AppData): string {
  const ups = project.followUps ?? [];
  if (!ups.length) return project.goal;
  const done = data.tasks.filter((t) => t.projectId === project.id && t.status === "done").map((t) => `- ${t.title}`);
  const running = data.tasks.filter((t) => t.projectId === project.id && t.status === "running" && !t.superseded).map((t) => `- ${t.title}`);
  const skipped = data.tasks.filter((t) => t.projectId === project.id && t.superseded).map((t) => `- ${t.title}`);
  const last = project.history?.[project.history.length - 1];
  return [
    project.goal.trim(),
    last?.report.trim() ? `# これまでの最終報告（${last.round} 回目）\n${clip(last.report.trim(), 3000)}` : "",
    done.length ? `# これまでに終わったタスク（繰り返さないこと）\n${done.join("\n")}` : "",
    skipped.length ? `# 途中で止まって終わらなかったタスク（必要なら、続きの計画に含める）\n${skipped.join("\n")}` : "",
    ups.length > 1 ? `# これまでの追加の指示\n${ups.slice(0, -1).map((u) => `- ${clip(u.text, 300)}`).join("\n")}` : "",
    running.length ? `# いま作業中のタスク（終わるまで続く。繰り返さないこと）\n${running.join("\n")}` : "",
    ups[ups.length - 1].change
      ? `# 途中の変更の指示（これに合わせて、まだ終わっていない残りの作業を計画し直す）\n${ups[ups.length - 1].text.trim()}`
      : `# 今回の追加の指示（これを進める）\n${ups[ups.length - 1].text.trim()}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** マネージャーに計画を立ててもらう指示 */
export function buildPlanPrompt(manager: Employee, goal: string, members: Employee[]): string {
  const roster = members
    .map((m) => {
      const parts = [`- 名前: ${m.name}`, `役割: ${m.role || "（なし）"}`, `エージェント: ${AGENTS[m.agent].label}`, `作業フォルダ: ${m.workdir}`];
      if (m.instructions.trim()) parts.push(`得意・方針: ${clip(m.instructions.trim().replace(/\s+/g, " "), 160)}`);
      return parts.join(" / ");
    })
    .join("\n");
  return [
    `あなたは「${manager.name}」という名前の、AI エージェント社員のチームのマネージャーです。${manager.role ? `役割: ${manager.role}` : ""}`,
    manager.instructions.trim() ? `# いつも守ること\n${manager.instructions.trim()}` : "",
    `# 目標\n${goal.trim()}`,
    `# チームのメンバー\n${roster}`,
    `# やること
目標を、メンバーに割り振るタスクに分けてください。あなた自身は作業をせず、計画だけを立てます。
必要なら作業フォルダの中身を読んで、計画の参考にしてかまいません（ファイルは変えないでください）。

決まり:
- タスクは ${MAX_PLAN_TASKS} 件まで。1 件は 1 人が 1 回で終えられる大きさにする
- assignee はメンバーの名前をそのまま書く。役割と得意なことに合う人に割り振る
- タスクは実行する順に並べる。after（前のタスク）につなぐのは、前のタスクの結果（作ったファイル・決めたこと）が本当に必要なときだけにする（自分より前のタスクだけ）。必要でなければ after は空にして、同時に進められるようにする
- 独立したタスク（互いの結果を使わないもの）は、できるだけ別のメンバーに分ける。同じ人に独立したタスクを並べて、一列に待たせないこと
- prompt は、担当がそれだけ読んで作業できるように具体的に書き、終わったと判断する条件も入れる。前のタスクの結果は、自動で「引き継ぎ」として渡される

最後に、次の形の JSON を \`\`\`json のコードブロックで 1 つだけ出してください。
\`\`\`json
{
  "summary": "計画の要点（1〜2 文）",
  "tasks": [
    { "key": "t1", "title": "短いタスク名", "assignee": "メンバーの名前", "prompt": "頼む内容", "after": [] },
    { "key": "t2", "title": "…", "assignee": "…", "prompt": "…", "after": ["t1"] }
  ]
}
\`\`\``,
  ]
    .filter(Boolean)
    .join("\n\n");
}

function extractJson(text: string): unknown {
  const blocks = [...text.matchAll(/```(?:json)?\s*([\s\S]*?)```/g)].map((m) => m[1]);
  const candidates = [...blocks.reverse()];
  const a = text.indexOf("{");
  const b = text.lastIndexOf("}");
  if (a >= 0 && b > a) candidates.push(text.slice(a, b + 1));
  for (const c of candidates) {
    try {
      return JSON.parse(c.trim());
    } catch {
      /* 次を試す */
    }
  }
  return null;
}

const norm = (s: string) => s.replace(/\s|さん$/g, "").toLowerCase();

/** マネージャーの返事から計画を読み取る */
export function parsePlan(text: string, members: Employee[]): { items: PlanItem[]; summary?: string } | { error: string } {
  const json = extractJson(text) as { summary?: unknown; tasks?: unknown } | null;
  const list = Array.isArray(json) ? json : json?.tasks;
  if (!Array.isArray(list) || list.length === 0) return { error: "マネージャーの返事から計画（JSON）を読み取れませんでした" };
  const seen = new Set<string>();
  const items: PlanItem[] = [];
  for (const [i, raw] of list.slice(0, MAX_PLAN_TASKS).entries()) {
    const r = (raw ?? {}) as Record<string, unknown>;
    const title = String(r.title ?? "").trim();
    if (!title) continue;
    let key = String(r.key ?? `t${i + 1}`).trim() || `t${i + 1}`;
    while (seen.has(key)) key += "_";
    const name = norm(String(r.assignee ?? ""));
    const who = members.find((m) => norm(m.name) === name) ?? members.find((m) => name && (norm(m.name).includes(name) || name.includes(norm(m.name))));
    // 自分より前のタスクだけを「前のタスク」にできる（順番が回らないように）
    const after = (Array.isArray(r.after) ? r.after : []).map((x) => String(x)).filter((k) => seen.has(k));
    items.push({ key, title: clip(title, 80), prompt: String(r.prompt ?? "").trim() || title, assigneeId: who?.id ?? null, after: [...new Set(after)] });
    seen.add(key);
  }
  if (!items.length) return { error: "計画にタスクがありませんでした" };
  const summary = typeof (json as { summary?: unknown })?.summary === "string" ? String((json as { summary: string }).summary) : undefined;
  return { items, summary };
}

/** 承認した計画からタスクを作る */
export function planToTasks(project: Project, newId: () => string, now: number): Task[] {
  const ids = new Map(project.plan.map((p) => [p.key, newId()]));
  return project.plan.map((p) => ({
    id: ids.get(p.key)!,
    title: p.title,
    prompt: p.prompt,
    assigneeId: p.assigneeId,
    status: "todo",
    createdAt: now,
    updatedAt: now,
    projectId: project.id,
    dependsOn: p.after.map((k) => ids.get(k)!).filter(Boolean),
    autoStart: true,
  }));
}

export interface Handoff {
  from: string;
  title: string;
  result: string;
}

/** 前のタスクの結果（引き継ぎ） */
export function handoffsFor(task: Task, data: AppData): Handoff[] {
  return task.dependsOn
    .map((id) => data.tasks.find((t) => t.id === id))
    .filter((t): t is Task => !!t)
    .map((t) => {
      const run = data.runs.find((r) => r.id === t.lastRunId);
      const emp = data.employees.find((e) => e.id === (run?.employeeId ?? t.assigneeId));
      return { from: emp?.name ?? "（不明）", title: t.title, result: clip(run?.resultText?.trim() || "（報告なし）", 3000) };
    });
}

export type Blocked = { kind: "ready" } | { kind: "waitingDeps"; names: string[] } | { kind: "depFailed"; names: string[] } | { kind: "busy" } | { kind: "noAssignee" };

/** そのタスクを今始められるか */
/** 1 人が同時に進められる仕事の数 */
export const maxConcurrent = (data: AppData) => Math.min(5, Math.max(1, data.settings.maxConcurrentPerEmployee || 1));

/** 動いている仕事の数（人ごと） */
export function runningCounts(data: AppData): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of data.runs) if (r.status === "running") m.set(r.employeeId, (m.get(r.employeeId) ?? 0) + 1);
  return m;
}

/** 決めた数まで仕事が入っていて、これ以上始められない人 */
export function fullEmployees(data: AppData): Set<string> {
  const max = maxConcurrent(data);
  return new Set([...runningCounts(data)].filter(([, n]) => n >= max).map(([id]) => id));
}

/** そのタスクを今始められるか（full = 仕事が決めた数まで入っている人） */
export function blockedOf(task: Task, data: AppData, busy: Set<string>): Blocked {
  if (!task.assigneeId || !data.employees.some((e) => e.id === task.assigneeId)) return { kind: "noAssignee" };
  const deps = task.dependsOn.map((id) => data.tasks.find((t) => t.id === id)).filter((t): t is Task => !!t);
  const failed = deps.filter((t) => t.status === "failed");
  if (failed.length) return { kind: "depFailed", names: failed.map((t) => t.title) };
  const waiting = deps.filter((t) => t.status !== "done");
  if (waiting.length) return { kind: "waitingDeps", names: waiting.map((t) => t.title) };
  if (busy.has(task.assigneeId)) return { kind: "busy" };
  return { kind: "ready" };
}

/**
 * 自動で始めるタスク。同じ人には、設定の「同時に進められる数」まで始める。
 * full は、ほかの理由で今は始めない人（決めた数まで仕事が入っている人など）
 */
export function readyTasks(data: AppData, full: Set<string>): Task[] {
  const max = maxConcurrent(data);
  const counts = runningCounts(data);
  const taken = new Set(full);
  const out: Task[] = [];
  for (const t of [...data.tasks].sort((a, b) => a.createdAt - b.createdAt)) {
    if (!t.autoStart || t.status !== "todo") continue;
    if (blockedOf(t, data, taken).kind !== "ready") continue;
    // 承認前・止めたプロジェクトのタスクは動かさない
    const p = t.projectId ? data.projects.find((x) => x.id === t.projectId) : undefined;
    if (p && p.status !== "running") continue;
    const n = (counts.get(t.assigneeId!) ?? 0) + 1;
    counts.set(t.assigneeId!, n);
    if (n >= max) taken.add(t.assigneeId!);
    out.push(t);
  }
  return out;
}

/** 最終報告を書く時期になったプロジェクト */
export function projectsToReport(data: AppData, busy: Set<string>): Project[] {
  return data.projects.filter((p) => {
    if (p.status !== "running" || p.reportRunId) return false;
    // 見送ったタスクは数えない
    const tasks = data.tasks.filter((t) => t.projectId === p.id && !t.superseded);
    return tasks.length > 0 && tasks.every((t) => t.status === "done") && !busy.has(p.managerId);
  });
}

export function buildReportPrompt(project: Project, data: AppData): string {
  const tasks = data.tasks.filter((t) => t.projectId === project.id);
  const body = tasks
    .map((t) => {
      const run = data.runs.find((r: Run) => r.id === t.lastRunId);
      const emp = data.employees.find((e) => e.id === (run?.employeeId ?? t.assigneeId));
      return `## ${t.title}（担当: ${emp?.name ?? "不明"}）\n${clip(run?.resultText?.trim() || "（報告なし）", 2500)}`;
    })
    .join("\n\n");
  const ups = project.followUps ?? [];
  return [
    `あなたはこのプロジェクトのマネージャーです。メンバーに割り振ったタスクがすべて終わりました。`,
    `# 目標\n${project.goal.trim()}`,
    ups.length ? `# 今回の追加の指示\n${ups[ups.length - 1].text.trim()}` : "",
    `# 各メンバーの報告\n${body}`,
    `# やること\n目標に対して何ができたかを、依頼した人向けに短くまとめて最終報告してください。うまくいかなかった所や、次にやるとよいことがあれば書いてください。ファイルは変えないでください。\n次にやるとよいことが複数あるときは、どれを進めるかを質問の形（選択肢つき）で聞いてください。\nメンバーは依頼した人に直接質問せず、報告の「確認してほしいこと」に書いています。依頼した人への質問・確認は、あなたがまとめて行ってください（同じものはまとめ、あなたが判断できるものは聞かずに決めて、その旨を報告に書く）。`,
    QUESTIONS_INSTRUCTION,
    // 時刻の自動変更がオンの定期タスクの回なら、メンバーの報告から時刻を見直してよいことを伝える
    (() => {
      const sc = project.scheduleId ? data.schedules.find((x) => x.id === project.scheduleId) : undefined;
      return sc?.autoReschedule ? rescheduleInstruction(sc) : "";
    })(),
  ].filter(Boolean).join("\n\n");
}

/** オフィスに出す「動いているプロジェクト」（終わった・中止したものは出さない。失敗は要確認として出す） */
export const ACTIVE_PROJECT_STATUSES: Project["status"][] = ["staffing", "planning", "review", "running", "reporting", "failed"];

export interface ProjectProgress {
  total: number;
  done: number;
  running: number;
  failed: number;
  /** 動いているタスクと担当 */
  current: { title: string; employeeId: string | null }[];
}

/** プロジェクトの進み具合（見送ったタスクは数えない。続きを頼んだときは、今の回のタスクだけ） */
export function projectProgress(p: Project, data: AppData): ProjectProgress {
  const since = p.followUps?.length ? p.followUps[p.followUps.length - 1].at : 0;
  // 今の回のタスクと、前の回から続いている（まだ終わっていない）タスク
  const tasks = data.tasks.filter((t) => t.projectId === p.id && !t.superseded && (t.createdAt >= since || t.status !== "done"));
  return {
    total: tasks.length,
    done: tasks.filter((t) => t.status === "done").length,
    running: tasks.filter((t) => t.status === "running").length,
    failed: tasks.filter((t) => t.status === "failed").length,
    current: tasks.filter((t) => t.status === "running").map((t) => ({ title: t.title, employeeId: t.assigneeId })),
  };
}

/** 終わって、次の部署へ引き継ぐ時期になったプロジェクト */
export function projectsToRelay(data: AppData): Project[] {
  return data.projects.filter((p) => p.status === "done" && !!p.relay?.length && !p.relayedTo);
}

/** 部署の名前（なければ「全社」） */
export function deptNameOf(data: AppData, employeeId: string): string {
  const e = data.employees.find((x) => x.id === employeeId);
  return data.departments.find((d) => d.id === e?.departmentId)?.name ?? "全社";
}

/** 次の部署に渡す目標（頼むこと＋前の部署の最終報告＋作業フォルダ） */
export function buildRelayGoal(prev: Project, step: RelayStep, data: AppData, folder?: string): string {
  const from = deptNameOf(data, prev.managerId);
  const manager = data.employees.find((e) => e.id === prev.managerId);
  return [
    step.goal.trim(),
    `# ${from}からの引き継ぎ（プロジェクト「${prev.title}」${manager ? `・${manager.name} さんの最終報告` : ""}）`,
    withoutQuestions(prev.report ?? "").trim() || "（最終報告はありません）",
    folder
      ? `# 作業フォルダ\n${from}が作ったものは、この作業フォルダ（${folder}）にあります。必要なものはここから読んで使ってください。`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}
