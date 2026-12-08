import type { AppData, Department, Employee, HireRequest, PermissionMode, Repository, Project, Run, Schedule, Settings, Task, TaskStatus } from "./types";
import { parseCandidates } from "./hr";
import { membersFor, parsePlan, planToTasks } from "./workflow";
import { parseQuestions } from "./questions";
import { resumeInterrupted } from "./resume";
import { applyRescheduleFromRun } from "./reschedule";
import { freeFace, presetIndex, uniqueName, usedFaces } from "./faces";
import { addUsage } from "./stats";
import { appendItems, lastText, parseLine, type LogItem } from "./streamParse";

export interface State {
  loaded: boolean;
  data: AppData;
  /** 実行中のログ（保存しない。終わったらファイルから読む） */
  live: Record<string, LogItem[]>;
}

export type Action =
  | { type: "load"; data: AppData }
  | { type: "upsertEmployee"; employee: Employee }
  | { type: "deleteEmployee"; id: string }
  | { type: "upsertTask"; task: Task }
  | { type: "deleteTask"; id: string }
  | { type: "moveTask"; id: string; status: TaskStatus }
  | { type: "runStarted"; run: Run }
  | { type: "runLine"; runId: string; line: string }
  | { type: "runExit"; runId: string; code: number | null; cancelled: boolean; now?: number }
  | { type: "runFailed"; runId: string; error: string; now?: number }
  | { type: "deleteRuns"; ids: string[] }
  | { type: "settings"; settings: Partial<Settings> }
  | { type: "upsertProject"; project: Project }
  | { type: "approvePlan"; id: string; now?: number }
  | { type: "cancelProject"; id: string; now?: number }
  | { type: "deleteProject"; id: string }
  | { type: "continueProject"; id: string; text: string; now?: number }
  | { type: "changeProject"; id: string; text: string; stopRunning: boolean; now?: number }
  | { type: "resumeProject"; id: string; now?: number }
  | { type: "markAnswered"; runId: string }
  | { type: "markDenialsHandled"; runId: string }
  | { type: "resumeInterrupted"; runIds: string[]; now?: number }
  | { type: "dismissInterrupted"; runIds: string[] }
  | { type: "queueFollowUp"; taskId: string; text: string; mode?: PermissionMode }
  | { type: "upsertRepository"; repository: Repository }
  | { type: "deleteRepository"; id: string }
  | { type: "upsertDepartment"; department: Department }
  | { type: "deleteDepartment"; id: string }
  | { type: "moveDepartment"; id: string; delta: -1 | 1 }
  | { type: "upsertSchedule"; schedule: Schedule }
  | { type: "deleteSchedule"; id: string }
  | { type: "scheduleRan"; id: string; fired: boolean; next: number; now?: number }
  | { type: "upsertHireRequest"; request: HireRequest }
  | { type: "deleteHireRequest"; id: string }
  | { type: "markHired"; requestId: string; index: number; employeeId: string };

const upsert = <T extends { id: string }>(list: T[], item: T) =>
  list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [...list, item];

const patchRun = (data: AppData, id: string, f: (r: Run) => Run): AppData => ({
  ...data,
  runs: data.runs.map((r) => (r.id === id ? f(r) : r)),
});

const setTaskStatus = (data: AppData, taskId: string, status: TaskStatus, now: number): AppData => ({
  ...data,
  tasks: data.tasks.map((t) => (t.id === taskId ? { ...t, status, updatedAt: now } : t)),
});

const patchProject = (data: AppData, id: string | undefined, f: (p: Project) => Project): AppData =>
  id ? { ...data, projects: data.projects.map((p) => (p.id === id ? f(p) : p)) } : data;

/** 計画を承認して、タスクを作って動かし始める */
function approve(data: AppData, id: string, now: number): AppData {
  const p = data.projects.find((x) => x.id === id);
  if (!p || p.status !== "review") return data;
  // 定期タスクの計画の確認: OK した計画を定期タスクに保存して、このプロジェクトは終わりにする（ここではタスクを作らない）
  if (p.planFor) {
    const sc = data.schedules.find((s) => s.id === p.planFor);
    return {
      ...data,
      schedules: data.schedules.map((s) =>
        s.id === p.planFor ? { ...s, approvedPlan: { items: p.plan, summary: p.planSummary, at: now }, planProjectId: undefined, lastError: undefined } : s,
      ),
      projects: data.projects.map((x) =>
        x.id === id
          ? {
              ...x,
              status: "done",
              report: sc
                ? `この計画（${p.plan.length} 件のタスク）を定期タスク「${sc.title}」に保存しました。決まった時刻になると、毎回この計画で実行します。`
                : "定期タスクが見つからないため、計画を保存できませんでした。",
              updatedAt: now,
            }
          : x,
      ),
    };
  }
  const tasks = planToTasks(p, () => crypto.randomUUID(), now);
  return {
    ...data,
    tasks: [...data.tasks, ...tasks],
    projects: data.projects.map((x) => (x.id === id ? { ...x, status: "running", updatedAt: now } : x)),
  };
}

const patchHire = (data: AppData, runId: string, f: (h: HireRequest) => HireRequest): AppData => ({
  ...data,
  hireRequests: data.hireRequests.map((h) => (h.runId === runId ? f(h) : h)),
});

/** 人事の実行が終わったとき: 返事から候補を読み取る。自動の採用なら、そのまま雇って次へ進める */
function finishHireRun(data: AppData, run: Run, status: Run["status"], now = Date.now()): AppData {
  const req = data.hireRequests.find((h) => h.runId === run.id);
  let next: AppData;
  if (status !== "success") {
    next = patchHire(data, run.id, (h) => ({ ...h, status: "failed", error: status === "cancelled" ? "止めました" : run.errorMessage ?? "エラー" }));
  } else {
    const c = parseCandidates(run.resultText ?? "", data, { allowNone: req?.allowNone });
    next = "error" in c
      ? patchHire(data, run.id, (h) => ({ ...h, status: "failed", error: c.error }))
      : patchHire(data, run.id, (h) => ({ ...h, status: "ready", candidates: c, error: undefined }));
  }
  const done = next.hireRequests.find((h) => h.runId === run.id);
  return done?.auto ? continueAfterAutoHire(next, done, now) : next;
}

/** 自動の採用: 候補の上から雇い、プロジェクトなら計画へ、定期タスクなら担当にしてタスクを作る */
export function continueAfterAutoHire(data: AppData, req: HireRequest, now: number): AppData {
  let d = data;
  const hiredIds: string[] = [];
  if (req.status === "ready") {
    const take = req.candidates.slice(0, Math.max(0, req.maxHires ?? 1));
    // 名前・顔写真は、今いる社員（と、いっしょに雇う人）と重ならないようにする
    const names = d.employees.map((e) => e.name);
    const faces = new Set(usedFaces(d.employees).keys());
    const employees: Employee[] = take.map((c) => {
      const name = uniqueName(c.name, names);
      names.push(name);
      const want = presetIndex(c.avatar);
      const face = want === null ? null : freeFace(faces, want);
      if (face !== null) faces.add(face);
      return {
        id: crypto.randomUUID(), kind: "member", name, role: c.role, instructions: c.instructions, agent: c.agent, model: c.model,
        // 作業フォルダは指定がなければ空（＝置き場所の下に自動で作る）
        workdir: req.workdir ?? "", permissionMode: c.permissionMode, allowedTools: "", avatar: face === null ? c.avatar : `preset:${face}`, color: c.color,
        departmentId: req.departmentId, createdAt: now,
      };
    });
    employees.forEach((e) => hiredIds.push(e.id));
    d = {
      ...d,
      employees: [...d.employees, ...employees],
      hireRequests: d.hireRequests.map((h) =>
        h.id === req.id ? { ...h, candidates: h.candidates.map((c, i) => (i < employees.length ? { ...c, hiredId: employees[i].id } : c)) } : h,
      ),
    };
  }
  const failed = req.status === "failed" ? `人事の採用がうまくいきませんでした（${req.error ?? "エラー"}）` : undefined;
  if (req.projectId) {
    // 採用が終わったら（失敗しても）、今のメンバーで計画へ進む。止めたプロジェクトは動かさない
    d = patchProject(d, req.projectId, (p) =>
      p.status !== "staffing" ? p : { ...p, status: "planning", planRunId: undefined, error: failed ? `${failed}。今のメンバーで計画します` : undefined, updatedAt: now },
    );
  }
  if (req.scheduleId) {
    const sc = d.schedules.find((x) => x.id === req.scheduleId);
    const who = hiredIds[0];
    if (sc && who) {
      // 雇った人を担当にして、次の回からも続けて担当してもらう
      d = {
        ...d,
        schedules: d.schedules.map((x) => (x.id === sc.id ? { ...x, employeeId: who, lastError: undefined } : x)),
        tasks: [
          ...d.tasks,
          {
            id: crypto.randomUUID(), title: req.request.split("\n")[0].replace(/^担当の採用: /, ""), prompt: sc.prompt, assigneeId: who,
            status: "todo", createdAt: now, updatedAt: now, dependsOn: [], autoStart: true, scheduleId: sc.id,
          },
        ],
      };
    } else if (sc) {
      d = { ...d, schedules: d.schedules.map((x) => (x.id === sc.id ? { ...x, lastError: failed ?? "人事が担当の候補を出しませんでした" } : x)) };
    }
  }
  return d;
}

/** マネージャーの実行（計画・最終報告）が終わったとき */
function finishManagerRun(data: AppData, run: Run, status: Run["status"], now: number): AppData {
  const p = data.projects.find((x) => x.id === run.projectId);
  if (!p) return data;
  if (status === "cancelled") return patchProject(data, p.id, (x) => ({ ...x, status: "cancelled", updatedAt: now }));
  if (status !== "success")
    return patchProject(data, p.id, (x) => ({
      ...x,
      status: "failed",
      error: (run.kind === "plan" ? "計画を立てられませんでした: " : "最終報告を書けませんでした: ") + (run.errorMessage ?? "エラー"),
      updatedAt: now,
    }));
  if (run.kind === "report") return patchProject(data, p.id, (x) => ({ ...x, status: "done", report: run.resultText ?? "", updatedAt: now }));
  const members = membersFor(data.employees.find((e) => e.id === p.managerId), data);
  const plan = parsePlan(run.resultText ?? "", members);
  if ("error" in plan) return patchProject(data, p.id, (x) => ({ ...x, status: "failed", error: plan.error, updatedAt: now }));
  const next = patchProject(data, p.id, (x) => ({ ...x, status: "review", plan: plan.items, planSummary: plan.summary, error: undefined, updatedAt: now }));
  return p.autoApprove ? approve(next, p.id, now) : next;
}

/** 読み込んだときに「実行中」のまま残っているもの（前回アプリが途中で閉じた）を片付ける */
export function recoverStale(data: AppData, now = Date.now()): AppData {
  const r = recoverStaleInner(data, now);
  // 中断した自動の採用は、次へ進める（プロジェクトなら今のメンバーで計画する）
  return r.hireRequests
    .filter((h) => h.auto && h.status === "failed" && data.hireRequests.find((x) => x.id === h.id)?.status === "thinking")
    .reduce((d, h) => continueAfterAutoHire(d, h, now), r);
}

function recoverStaleInner(data: AppData, now: number): AppData {
  const stale = new Set(data.runs.filter((r) => r.status === "running").map((r) => r.id));
  return {
    ...data,
    runs: data.runs.map((r) =>
      stale.has(r.id) ? { ...r, status: "error", endedAt: r.endedAt ?? now, errorMessage: "アプリが閉じられたため中断しました", interrupted: true } : r,
    ),
    tasks: data.tasks.map((t) => (t.status === "running" ? { ...t, status: "failed" } : t)),
    projects: data.projects.map((p) =>
      (p.status === "planning" && p.planRunId) || p.status === "reporting" ? { ...p, status: "failed", error: "アプリが閉じられたため中断しました" } : p,
    ),
    // 人事が動いていた相談は失敗にする（まだ順番待ちで動いていなかったものは、そのまま待つ）
    hireRequests: data.hireRequests.map((h) => (h.status === "thinking" && h.runId ? { ...h, status: "failed", error: "アプリが閉じられたため中断しました" } : h)),
  };
}

export function reducer(state: State, a: Action): State {
  const now = "now" in a && a.now ? a.now : Date.now();
  const d = state.data;
  switch (a.type) {
    case "load":
      return { ...state, loaded: true, data: a.data };
    case "upsertEmployee":
      return { ...state, data: { ...d, employees: upsert(d.employees, a.employee) } };
    case "deleteEmployee":
      return {
        ...state,
        data: {
          ...d,
          employees: d.employees.filter((e) => e.id !== a.id),
          tasks: d.tasks.map((t) => (t.assigneeId === a.id ? { ...t, assigneeId: null } : t)),
        },
      };
    case "upsertTask":
      return { ...state, data: { ...d, tasks: upsert(d.tasks, a.task) } };
    case "deleteTask":
      return {
        ...state,
        data: {
          ...d,
          tasks: d.tasks.filter((t) => t.id !== a.id).map((t) => (t.dependsOn.includes(a.id) ? { ...t, dependsOn: t.dependsOn.filter((x) => x !== a.id) } : t)),
        },
      };
    case "moveTask":
      return { ...state, data: setTaskStatus(d, a.id, a.status, now) };
    case "runStarted": {
      if (a.run.kind === "hire") {
        const data = {
          ...d,
          runs: [...d.runs, a.run],
          hireRequests: d.hireRequests.map((h) => (h.id === a.run.hireRequestId ? { ...h, status: "thinking" as const, runId: a.run.id, error: undefined } : h)),
        };
        return { ...state, data, live: { ...state.live, [a.run.id]: [] } };
      }
      if (a.run.kind !== "task") {
        const data = patchProject({ ...d, runs: [...d.runs, a.run] }, a.run.projectId, (p) =>
          a.run.kind === "plan"
            ? { ...p, status: "planning", planRunId: a.run.id, error: undefined, updatedAt: now }
            : { ...p, status: "reporting", reportRunId: a.run.id, error: undefined, updatedAt: now },
        );
        return { ...state, data, live: { ...state.live, [a.run.id]: [] } };
      }
      const data = setTaskStatus({ ...d, runs: [...d.runs, a.run] }, a.run.taskId, "running", now);
      return {
        ...state,
        data: { ...data, tasks: data.tasks.map((t) => (t.id === a.run.taskId ? { ...t, lastRunId: a.run.id, queuedFollowUp: undefined } : t)) },
        live: { ...state.live, [a.run.id]: [] },
      };
    }
    case "runLine": {
      const run = d.runs.find((r) => r.id === a.runId);
      if (!run) return state;
      const p = parseLine(a.line, run.agent);
      const prevLive = state.live[a.runId];
      const live = prevLive ? appendItems(prevLive, p.items) : undefined;
      let data = d;
      if (p.init) {
        const init = p.init;
        data = patchRun(data, a.runId, (r) => ({ ...r, sessionId: init.sessionId || r.sessionId, model: init.model ?? r.model }));
      }
      if (p.result) {
        const res = p.result;
        // 報告を出さない CLI（Codex・Gemini）は、最後の発言を報告にする
        const text = res.text ?? (live ? lastText(live) : undefined) ?? "";
        const questions = parseQuestions(text).questions;
        data = patchRun(data, a.runId, (r) => ({
          ...r,
          questions: questions.length ? questions : undefined,
          denials: res.denials?.length ? res.denials : undefined,
          costUsd: r.costUsd + res.costUsd,
          usage: addUsage(r.usage, res.usage),
          numTurns: res.numTurns ?? r.numTurns,
          resultText: text,
          sessionId: res.sessionId ?? r.sessionId,
          errorMessage: res.isError ? text || "エラーで終了しました" : undefined,
        }));
      }
      const nextLive = live && live !== prevLive ? { ...state.live, [a.runId]: live } : state.live;
      return data === d && nextLive === state.live ? state : { ...state, data, live: nextLive };
    }
    case "runExit": {
      const run = d.runs.find((r) => r.id === a.runId);
      if (!run) return state;
      const gotResult = run.resultText !== undefined;
      const status: Run["status"] = a.cancelled
        ? "cancelled"
        : gotResult && !run.errorMessage && (a.code === 0 || a.code === null)
          ? "success"
          : "error";
      let data = patchRun(d, a.runId, (r) => ({
        ...r,
        status,
        endedAt: now,
        errorMessage:
          status === "error" ? r.errorMessage ?? `終了コード ${a.code ?? "不明"}（ログを確認してください）` : r.errorMessage,
      }));
      if (run.kind === "task") {
        data = setTaskStatus(data, run.taskId, status === "success" ? "done" : status === "cancelled" ? "todo" : "failed", now);
        // 手で止めたタスクは、自動ではもう始めない
        if (status === "cancelled") data = { ...data, tasks: data.tasks.map((t) => (t.id === run.taskId ? { ...t, autoStart: false } : t)) };
      } else if (run.kind === "hire") data = finishHireRun(data, data.runs.find((r) => r.id === a.runId)!, status);
      else data = finishManagerRun(data, data.runs.find((r) => r.id === a.runId)!, status, now);
      // 定期タスクの回で、時刻の自動変更がオンなら、エージェントが書いた新しい時刻に変える
      if (status === "success") data = applyRescheduleFromRun(data, data.runs.find((r) => r.id === a.runId)!, now);
      const { [a.runId]: _done, ...live } = state.live;
      return { ...state, data, live };
    }
    case "runFailed": {
      const run = d.runs.find((r) => r.id === a.runId);
      if (!run) return state;
      let data = patchRun(d, a.runId, (r) => ({ ...r, status: "error", endedAt: now, errorMessage: a.error }));
      if (run.kind === "task") data = setTaskStatus(data, run.taskId, "failed", now);
      else if (run.kind === "hire") data = finishHireRun(data, data.runs.find((r) => r.id === a.runId)!, "error");
      else data = finishManagerRun(data, data.runs.find((r) => r.id === a.runId)!, "error", now);
      const { [a.runId]: _done, ...live } = state.live;
      return { ...state, data, live };
    }
    case "deleteRuns": {
      const ids = new Set(a.ids);
      return { ...state, data: { ...d, runs: d.runs.filter((r) => !ids.has(r.id)) } };
    }
    case "settings":
      return { ...state, data: { ...d, settings: { ...d.settings, ...a.settings } } };
    case "upsertProject":
      return { ...state, data: { ...d, projects: upsert(d.projects, a.project) } };
    case "approvePlan":
      return { ...state, data: approve(d, a.id, now) };
    case "cancelProject": {
      // 採用中なら、人事への相談も止まったことにする
      const data = patchProject(d, a.id, (p) => (p.status === "done" ? p : { ...p, status: "cancelled", updatedAt: now }));
      return { ...state, data: { ...data, tasks: data.tasks.map((t) => (t.projectId === a.id ? { ...t, autoStart: false } : t)) } };
    }
    case "upsertRepository":
      return { ...state, data: { ...d, repositories: upsert(d.repositories, a.repository) } };
    case "deleteRepository":
      return {
        ...state,
        data: {
          ...d,
          repositories: d.repositories.filter((r) => r.id !== a.id),
          departments: d.departments.map((x) => (x.repoId === a.id ? { ...x, repoId: undefined } : x)),
          schedules: d.schedules.map((x) => (x.repoId === a.id ? { ...x, repoId: undefined } : x)),
        },
      };
    case "upsertDepartment":
      return { ...state, data: { ...d, departments: upsert(d.departments, a.department) } };
    case "deleteDepartment":
      return {
        ...state,
        data: {
          ...d,
          departments: d.departments.filter((x) => x.id !== a.id),
          employees: d.employees.map((e) => (e.departmentId === a.id ? { ...e, departmentId: undefined } : e)),
        },
      };
    case "moveDepartment": {
      const list = [...d.departments].sort((x, y) => x.order - y.order);
      const i = list.findIndex((x) => x.id === a.id);
      const j = i + a.delta;
      if (i < 0 || j < 0 || j >= list.length) return state;
      [list[i], list[j]] = [list[j], list[i]];
      return { ...state, data: { ...d, departments: list.map((x, k) => ({ ...x, order: k })) } };
    }
    case "upsertSchedule":
      return { ...state, data: { ...d, schedules: upsert(d.schedules, a.schedule) } };
    case "deleteSchedule":
      return { ...state, data: { ...d, schedules: d.schedules.filter((x) => x.id !== a.id) } };
    case "scheduleRan":
      return {
        ...state,
        data: { ...d, schedules: d.schedules.map((x) => (x.id === a.id ? { ...x, nextRunAt: a.next, lastRunAt: a.fired ? now : x.lastRunAt } : x)) },
      };
    case "upsertHireRequest":
      return { ...state, data: { ...d, hireRequests: upsert(d.hireRequests, a.request) } };
    case "deleteHireRequest":
      return { ...state, data: { ...d, hireRequests: d.hireRequests.filter((x) => x.id !== a.id) } };
    case "markHired":
      return {
        ...state,
        data: {
          ...d,
          hireRequests: d.hireRequests.map((h) =>
            h.id === a.requestId ? { ...h, candidates: h.candidates.map((c, i) => (i === a.index ? { ...c, hiredId: a.employeeId } : c)) } : h,
          ),
        },
      };
    case "continueProject": {
      // 最終報告のあとに続きを頼む: 同じプロジェクトのまま、マネージャーが続きを計画する
      const text = a.text.trim();
      if (!text) return state;
      // 中止・失敗のあとなら、終わらなかったタスクは見送る（自動では動かさず、続きの計画に含めるかはマネージャーに任せる）
      const tasks = d.tasks.map((t) =>
        t.projectId === a.id && t.status !== "done" && t.status !== "running" && !t.superseded ? { ...t, superseded: true, autoStart: false, updatedAt: now } : t,
      );
      return {
        ...state,
        data: patchProject({ ...d, tasks }, a.id, (p) => ({
          ...p,
          status: "planning",
          plan: [],
          planSummary: undefined,
          planRunId: undefined,
          reportRunId: undefined,
          error: undefined,
          // 回ごとの記録（最終報告がない回＝中止・失敗でも残す。画面で回ごとに並べるため）
          history: [...(p.history ?? []), { round: (p.history?.length ?? 0) + 1, report: p.report ?? "", at: now }],
          report: undefined,
          followUps: [...(p.followUps ?? []), { text, at: now }],
          updatedAt: now,
        })),
      };
    }
    case "changeProject": {
      // 進めている途中で変更を伝える: まだ始めていないタスクは見送り、マネージャーが残りの作業を計画し直す
      // （終わったタスクはそのまま。作業中のタスクは、止めるなら見送り、止めないなら終わるまで続ける）
      const text = a.text.trim();
      const p = d.projects.find((x) => x.id === a.id);
      if (!text || !p || p.status !== "running") return state;
      const tasks = d.tasks.map((t) =>
        t.projectId === a.id && t.status !== "done" && !t.superseded && (t.status !== "running" || a.stopRunning)
          ? { ...t, superseded: true, autoStart: false, queuedFollowUp: undefined, updatedAt: now }
          : t,
      );
      return {
        ...state,
        data: patchProject({ ...d, tasks }, a.id, (x) => ({
          ...x,
          status: "planning",
          plan: [],
          planSummary: undefined,
          planRunId: undefined,
          error: undefined,
          history: [...(x.history ?? []), { round: (x.history?.length ?? 0) + 1, report: "", at: now }],
          followUps: [...(x.followUps ?? []), { text, at: now, change: true }],
          updatedAt: now,
        })),
      };
    }
    case "markAnswered":
      return { ...state, data: patchRun(d, a.runId, (r) => ({ ...r, answered: true })) };
    case "resumeInterrupted":
      return { ...state, data: resumeInterrupted(d, a.runIds, now) };
    case "queueFollowUp":
      return {
        ...state,
        data: {
          ...d,
          tasks: d.tasks.map((t) => {
            if (t.id !== a.taskId) return t;
            // すでに待っている指示があれば、1 回にまとめて送る（許可が要るものがあれば許可して動かす）
            const q = t.queuedFollowUp;
            return { ...t, queuedFollowUp: q ? { text: `${q.text}\n\n${a.text}`, mode: q.mode ?? a.mode } : { text: a.text, mode: a.mode }, updatedAt: now };
          }),
        },
      };
    case "dismissInterrupted":
      return { ...state, data: { ...d, runs: d.runs.map((r) => (a.runIds.includes(r.id) ? { ...r, interruptHandled: true } : r)) } };
    case "markDenialsHandled":
      return { ...state, data: patchRun(d, a.runId, (r) => ({ ...r, denialsHandled: true })) };
    case "resumeProject": {
      // 中止したプロジェクトを、中断したところから再開する（計画の前に止めていたら、計画から）
      const p = d.projects.find((x) => x.id === a.id);
      if (!p || p.status !== "cancelled") return state;
      const left = d.tasks.filter((t) => t.projectId === a.id && t.status !== "done" && !t.superseded);
      if (!left.length && !d.tasks.some((t) => t.projectId === a.id && !t.superseded))
        return { ...state, data: patchProject(d, a.id, (x) => ({ ...x, status: "planning", planRunId: undefined, error: undefined, updatedAt: now })) };
      return {
        ...state,
        data: patchProject(
          { ...d, tasks: d.tasks.map((t) => (left.some((l) => l.id === t.id) ? { ...t, autoStart: true, status: t.status === "failed" ? "todo" : t.status, updatedAt: now } : t)) },
          a.id,
          (x) => ({ ...x, status: "running", error: undefined, updatedAt: now }),
        ),
      };
    }
    case "deleteProject":
      return {
        ...state,
        data: { ...d, projects: d.projects.filter((p) => p.id !== a.id), tasks: d.tasks.map((t) => (t.projectId === a.id ? { ...t, projectId: undefined } : t)) },
      };
  }
}
