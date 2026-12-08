import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";
import { backend } from "./backend";
import { notify } from "./ui";
import { buildPrompt, splitTools } from "./prompt";
import { reducer, recoverStale, type Action, type State } from "./reducer";
import { autoResumable, resumeInterrupted } from "./resume";
import { rescheduleInstruction } from "./reschedule";
import { freeFace, presetIndex, uniqueName, usedFaces } from "./faces";
import { emptyUsage, type Employee, type HireRequest, type PermissionMode, type PlanFeedback, type PlanItem, type Project, type RelayStep, type Run, type RunKind, type Schedule } from "./types";
import { dateLabel, dueSchedules } from "./schedule";
import { buildHirePrompt } from "./hr";
import { titleFrom } from "./titles";
import { branchName, commitAll, createWorktree, type GitRun } from "./gitOps";
import { employeeDir, projectDir } from "./workspace";
import { planLines, buildRelayGoal, deptNameOf, projectsToRelay, blockedOf, fullEmployees, goalWithContext, maxConcurrent, membersFor, runningCounts, buildPlanPrompt, buildReportPrompt, handoffsFor, projectsToReport, readyTasks } from "./workflow";
import { initialData, migrate } from "./data";
import { AGENTS, agentCommand, buildInvocation } from "./agents";

interface Store {
  state: State;
  dispatch: (a: Action) => void;
  /** タスクを担当の社員に実行させる。followUp があれば前回の続きとして追加の指示を送る */
  runTask: (taskId: string, followUp?: string, opts?: { mode?: PermissionMode }) => Promise<void>;
  cancelRun: (runId: string) => Promise<void>;
  /** マネージャーに目標を渡して、計画を立ててもらう */
  startProject: (
    managerId: string,
    goal: string,
    autoApprove: boolean,
    opts?: { scheduleId?: string; title?: string; autoHire?: boolean; repoId?: string; autoCommit?: boolean; id?: string; folder?: string; relay?: RelayStep[]; relayFrom?: string },
  ) => Promise<string | null>;
  /** 定期タスクを今すぐ 1 回実行する */
  runScheduleNow: (scheduleId: string) => Promise<void>;
  /** 定期タスクの計画を、マネージャーに立ててもらう（確認して OK すると、毎回その計画で実行する） */
  planSchedule: (sc: Schedule, feedback?: string) => Promise<string | null>;
  /** 進めている途中のプロジェクトに変更を伝える（マネージャーが残りの作業を計画し直す） */
  changeProject: (projectId: string, text: string, stopRunning: boolean) => Promise<void>;
  /** 定期タスクに変更を伝える（次からの回。applyNow なら、いま動いている回にも） */
  changeSchedule: (scheduleId: string, text: string, applyNow: boolean) => Promise<string | null>;
  /** 人事に採用の相談をする */
  askHR: (hrId: string, request: string) => Promise<string | null>;
  /** 人事の候補を採用する */
  hireCandidate: (requestId: string, index: number, workdir: string, departmentId?: string) => void;
  /** 計画を立て直す（feedback: なぜ前の計画がダメで、何をしてほしいか） */
  replan: (projectId: string, feedback?: string) => Promise<void>;
  /** 最終報告のあとに、同じプロジェクトで続きを頼む */
  continueProject: (projectId: string, text: string) => Promise<void>;
  /** プロジェクトを止める（動いているタスクも止める） */
  cancelProject: (projectId: string) => Promise<void>;
  /** 仕事が 1 件でも動いている人（オフィスの動きなど） */
  busyEmployeeIds: Set<string>;
  /** 仕事が「同時に進められる数」まで入っていて、これ以上始められない人 */
  fullEmployeeIds: Set<string>;
  /** 起動したときに自動で再開した、前回中断していた作業 */
  autoResumed: Run[];
  clearAutoResumed: () => void;
}

const Ctx = createContext<Store | null>(null);

/** プロジェクトの作業フォルダ（git なら worktree、なければ共有フォルダ。どちらもなければ undefined = 社員の作業フォルダ） */
function projectWorkdir(p: Project | undefined): string | undefined {
  if (p?.git) return p.git.status === "ready" ? p.git.worktree : undefined;
  return p?.folder;
}

/** 始めている途中の計画・人事の相談（自動の仕組みが二重に始めないように） */
const launching = new Set<string>();

/** 作業フォルダの置き場所（設定になければ ~/AgentOffice） */
let defaultRoot: string | null = null;
export async function workspaceRoot(settingsRoot: string): Promise<string> {
  if (settingsRoot.trim()) return settingsRoot.trim();
  if (!defaultRoot) defaultRoot = await backend.defaultWorkspace();
  return defaultRoot;
}

const gitRun: GitRun = (cwd, args) => backend.git(cwd, args);

/** 採用を頼む人事（同じ部署の人事を優先し、いなければほかの人事） */
function pickHR(employees: Employee[], departmentId: string | undefined): Employee | undefined {
  const hrs = employees.filter((e) => e.kind === "hr");
  return hrs.find((e) => departmentId && e.departmentId === departmentId) ?? hrs[0];
}

export const newId = () => crypto.randomUUID();

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, { loaded: false, data: initialData(), live: {} });
  const ref = useRef(state);
  ref.current = state;
  // 起動したときに自動で再開した、中断していた作業（お知らせに出す）
  const [autoResumed, setAutoResumed] = useState<Run[]>([]);

  // 読み込み
  useEffect(() => {
    backend
      .loadState()
      .then((json) => {
        const data = json ? migrate(JSON.parse(json)) : initialData();
        const recovered = recoverStale(data);
        // 設定で決めていれば、中断した作業をそのまま再開する
        const auto = recovered.settings.autoResume ? autoResumable(recovered) : [];
        const resumed = auto.length ? resumeInterrupted(recovered, auto.map((r) => r.id)) : recovered;
        if (auto.length) setAutoResumed(auto);
        dispatch({ type: "load", data: resumed });
      })
      .catch((e) => {
        console.error(e);
        void notify(`データを読み込めませんでした: ${e}`);
        dispatch({ type: "load", data: initialData() });
      });
  }, []);

  // 作業フォルダの置き場所を先に読んでおく（実行のたびに待たないように）
  useEffect(() => {
    if (state.loaded) void workspaceRoot(state.data.settings.workspaceRoot);
  }, [state.loaded, state.data.settings.workspaceRoot]);

  // 保存（少しまとめてから書く）
  useEffect(() => {
    if (!state.loaded) return;
    const t = setTimeout(() => {
      backend.saveState(JSON.stringify(state.data)).catch((e) => console.error("保存に失敗", e));
    }, 400);
    return () => clearTimeout(t);
  }, [state.data, state.loaded]);

  // 実行の出力を受け取る
  useEffect(() => {
    const offs: Promise<() => void>[] = [
      backend.onRunLine((e) => dispatch({ type: "runLine", runId: e.runId, line: e.line })),
      backend.onRunExit((e) => dispatch({ type: "runExit", runId: e.runId, code: e.code, cancelled: e.cancelled })),
    ];
    return () => offs.forEach((p) => p.then((off) => off()));
  }, []);

  const busyEmployeeIds = useMemo(
    () => new Set(state.data.runs.filter((r) => r.status === "running").map((r) => r.employeeId)),
    [state.data.runs],
  );
  const fullEmployeeIds = useMemo(() => fullEmployees(state.data), [state.data.runs, state.data.settings.maxConcurrentPerEmployee]);

  /**
   * 社員にエージェントを 1 回動かしてもらう。
   * auto（自動で始めたもの）のときは、ダイアログを出さずに失敗として記録する
   */
  const launch = useCallback(
    async (
      emp: Employee,
      spec: {
        kind: RunKind;
        title: string;
        prompt: string;
        taskId?: string;
        projectId?: string;
        hireRequestId?: string;
        mode?: PermissionMode;
        resumeSessionId?: string;
        followUp?: boolean;
        auto?: boolean;
        /** 社員の作業フォルダの代わりに使うフォルダ（git のプロジェクトの作業フォルダ） */
        workdir?: string;
      },
    ) => {
      const { data } = ref.current;
      const agentSettings = data.settings.agents[emp.agent];
      // 作業フォルダ: プロジェクトのフォルダ ＞ 社員に指定したフォルダ ＞ 置き場所の下に自動で作るフォルダ
      const root = await workspaceRoot(data.settings.workspaceRoot);
      const workdir = spec.workdir?.trim() || employeeDir(root, emp);
      const needDir = !!spec.workdir?.trim() || !emp.workdir.trim();
      const problem = !agentSettings?.enabled
          ? `${AGENTS[emp.agent].label} は設定で「使わない」になっています。設定の「エージェント」で使うにしてください。`
          : fullEmployees(data).has(emp.id)
            ? `${emp.name} さんは、同時に進められる数（${maxConcurrent(data)} 件）まで仕事が入っています。終わってから実行してください。`
            : null;
      const model = emp.model.trim() || agentSettings?.model.trim() || undefined;
      const run: Run = {
        id: newId(),
        kind: spec.kind,
        taskId: spec.taskId ?? "",
        projectId: spec.projectId,
        hireRequestId: spec.hireRequestId,
        taskTitle: spec.title,
        employeeId: emp.id,
        agent: emp.agent,
        followUp: !!spec.followUp,
        prompt: spec.prompt,
        startedAt: Date.now(),
        status: "running",
        costUsd: 0,
        usage: emptyUsage(),
        model,
      };
      let invocation;
      try {
        if (problem) throw new Error(problem);
        invocation = buildInvocation(emp.agent, {
          prompt: spec.prompt,
          model,
          mode: spec.mode ?? emp.permissionMode,
          allowedTools: emp.agent === "claude" ? splitTools(emp.allowedTools) : [],
          sessionId: spec.resumeSessionId,
        });
      } catch (e) {
        const msg = String(e instanceof Error ? e.message : e);
        if (!spec.auto) return void notify(msg);
        dispatch({ type: "runStarted", run });
        dispatch({ type: "runFailed", runId: run.id, error: msg });
        return;
      }
      dispatch({ type: "runStarted", run });
      // フォルダは、実行を「作業中」にしてから作る（待っているあいだに、同じ仕事が二重に始まらないように）
      if (needDir) {
        try {
          await backend.ensureDir(workdir);
        } catch (e) {
          dispatch({ type: "runFailed", runId: run.id, error: String(e instanceof Error ? e.message : e) });
          return;
        }
      }
      try {
        await backend.startRun({
          runId: run.id,
          agent: emp.agent,
          command: agentCommand(emp.agent, agentSettings),
          defaultCommand: AGENTS[emp.agent].defaultCmd,
          workdir,
          args: invocation.args,
          stdin: invocation.stdin ?? null,
          prompt: spec.prompt,
          envRemove: data.settings.subscriptionOnly ? AGENTS[emp.agent].apiKeyEnv : [],
        });
      } catch (e) {
        dispatch({ type: "runFailed", runId: run.id, error: String(e) });
      }
    },
    [],
  );

  const runTaskInner = useCallback(
    async (taskId: string, followUp?: string, auto = false, modeOverride?: PermissionMode) => {
      const { data } = ref.current;
      const task = data.tasks.find((t) => t.id === taskId);
      if (!task) return;
      const emp = data.employees.find((e) => e.id === task.assigneeId);
      if (!emp) return void notify("先に担当の社員を決めてください。");
      const prev = followUp ? data.runs.find((r) => r.id === task.lastRunId) : undefined;
      // 待っていた続きの指示が送れないときは、何度も試さないように取り消す
      const dropQueue = () => task.queuedFollowUp && dispatch({ type: "upsertTask", task: { ...task, queuedFollowUp: undefined } });
      if (followUp && !prev?.sessionId) {
        dropQueue();
        return void notify(`「${task.title}」の前回の会話が見つからないため、続きから実行できません。`);
      }
      if (followUp && prev && prev.agent !== emp.agent) {
        dropQueue();
        return void notify(`「${task.title}」は前回と違うエージェントになっているため、続きから実行できません。「もう一度実行」してください。`);
      }
      if (!followUp && !auto) {
        const b = blockedOf(task, data, new Set());
        if (b.kind === "waitingDeps" || b.kind === "depFailed")
          return void notify(`前のタスク（${b.names.join("、")}）がまだ完了していません。完了すると、結果を引き継いで始められます。`);
      }
      const project = task.projectId ? data.projects.find((p) => p.id === task.projectId) : undefined;
      const manager = project ? data.employees.find((e) => e.id === project.managerId) : undefined;
      // 時刻の自動変更がオンの定期タスクの回なら、時刻を見直してよいことを伝える
      const sc = task.scheduleId ? data.schedules.find((x) => x.id === task.scheduleId) : undefined;
      const prompt =
        followUp ??
        buildPrompt(emp, task, { goal: project?.goal, handoffs: handoffsFor(task, data), manager: manager?.name, extra: sc?.autoReschedule ? rescheduleInstruction(sc) : undefined });
      await launch(emp, {
        kind: "task", title: task.title, prompt, taskId: task.id, projectId: task.projectId, resumeSessionId: prev?.sessionId,
        followUp: !!followUp, auto, workdir: projectWorkdir(project),
        // プロジェクトのタスクは「実行」なので、計画モード（計画だけ）では動かさない
        mode: modeOverride ?? (project && emp.permissionMode === "plan" ? "acceptEdits" : undefined),
      });
    },
    [launch],
  );

  const runTask = useCallback(
    (taskId: string, followUp?: string, opts?: { mode?: PermissionMode }) => runTaskInner(taskId, followUp, false, opts?.mode),
    [runTaskInner],
  );

  const launchHire = useCallback(
    async (hr: Employee, req: HireRequest) => {
      const key = `hire:${req.id}`;
      if (launching.has(key)) return;
      launching.add(key);
      try {
        await launchHireInner(hr, req);
      } finally {
        launching.delete(key);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [launch],
  );

  const launchHireInner = useCallback(
    async (hr: Employee, req: HireRequest) => {
      const { data } = ref.current;
      const first = req.request.split("\n")[0];
      await launch(hr, {
        kind: "hire",
        title: `採用の相談: ${first.length > 30 ? first.slice(0, 30) + "…" : first}`,
        prompt: buildHirePrompt(hr, req.request, data, { max: req.maxHires, allowNone: req.allowNone }),
        hireRequestId: req.id,
        projectId: req.projectId,
        mode: "plan",
        auto: true,
      });
    },
    [launch],
  );

  /** 人事への相談を作る。人事が別の仕事中なら、手が空いたら始める（下の自動の仕組みが拾う） */
  const requestHire = useCallback(
    async (hr: Employee, req: HireRequest) => {
      dispatch({ type: "upsertHireRequest", request: req });
      const { data } = ref.current;
      if (data.runs.some((r) => r.status === "running" && r.employeeId === hr.id)) return;
      await launchHire(hr, req);
    },
    [launchHire],
  );

  const planProject = useCallback(
    async (p: Project, auto: boolean) => {
      const key = `plan:${p.id}`;
      if (launching.has(key)) return;
      launching.add(key);
      try {
        await planProjectInner(p, auto);
      } finally {
        launching.delete(key);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [launch],
  );

  const planProjectInner = useCallback(
    async (p: Project, auto: boolean) => {
      const { data } = ref.current;
      const manager = data.employees.find((e) => e.id === p.managerId);
      if (!manager) return void notify("マネージャーが見つかりません。");
      const members = membersFor(manager, data);
      if (!members.length) return void notify("割り振る社員がいません。先に社員を採用してください。");
      const found = ref.current.data.projects.find((x) => x.id === p.id);
      // 立て直しの意見は、渡されたもの（保存がまだ画面に反映されていないことがある）を優先する
      const cur = found
        ? { ...found, planFeedback: (p.planFeedback?.length ?? 0) > (found.planFeedback?.length ?? 0) ? p.planFeedback : found.planFeedback }
        : p;
      const round = (cur.followUps?.length ?? 0) + 1;
      await launch(manager, {
        kind: "plan",
        title: `計画: ${p.title}${round > 1 ? `（${round} 回目）` : ""}`,
        prompt: buildPlanPrompt(manager, goalWithContext(cur, data), members),
        projectId: p.id, mode: "plan", auto, workdir: projectWorkdir(cur),
      });
    },
    [launch],
  );

  const startProject = useCallback(
    async (
      managerId: string,
      goal: string,
      autoApprove: boolean,
      opts: {
        scheduleId?: string; title?: string; autoHire?: boolean; repoId?: string; autoCommit?: boolean;
        /** プロジェクトの ID を先に決めておく（部署間の引き継ぎで、二重に作らないように） */
        id?: string;
        /** この作業フォルダで作業する（前の部署と同じフォルダ。git の操作はしない） */
        folder?: string;
        relay?: RelayStep[];
        relayFrom?: string;
        /** この計画でそのまま始める（定期タスクで OK した計画。計画を立て直さない） */
        plan?: { items: PlanItem[]; summary?: string };
        /** 定期タスクの計画を確認してもらうためのプロジェクト */
        planFor?: string;
        /** 計画への意見（立て直しのとき） */
        planFeedback?: PlanFeedback[];
      } = {},
    ) => {
      const text = goal.trim();
      if (!text) return null;
      const first = titleFrom(text, 1000);
      const now = Date.now();
      const project: Project = {
        id: opts.id ?? newId(),
        scheduleId: opts.scheduleId,
        relay: opts.relay?.length ? opts.relay : undefined,
        relayFrom: opts.relayFrom,
        planFor: opts.planFor,
        planFeedback: opts.planFeedback,
        title: opts.title ?? (first.length > 40 ? first.slice(0, 40) + "…" : first),
        goal: text,
        managerId,
        status: "planning",
        autoApprove,
        plan: [],
        createdAt: now,
        updatedAt: now,
      };
      // git を使うなら、プロジェクト専用の作業フォルダ（worktree）とブランチを作る
      const repo = opts.repoId && !opts.folder ? ref.current.data.repositories.find((r) => r.id === opts.repoId) : undefined;
      if (repo) {
        const branch = branchName(project.id, now);
        const worktree = projectDir(await workspaceRoot(ref.current.data.settings.workspaceRoot), project);
        project.git = { repoId: repo.id, branch, baseBranch: repo.baseBranch, worktree, autoCommit: opts.autoCommit ?? true, status: "creating" };
        try {
          await createWorktree(gitRun, repo.path, repo.baseBranch, branch, worktree);
          project.git = { ...project.git, status: "ready" };
        } catch (e) {
          const msg = String(e instanceof Error ? e.message : e);
          dispatch({ type: "upsertProject", project: { ...project, status: "failed", git: { ...project.git, status: "error", error: msg }, error: `作業フォルダを作れませんでした: ${msg}` } });
          return project.id;
        }
      }
      // git を使わないときは、プロジェクトの共有フォルダを作る（メンバー全員がここで作業して、ファイルを引き継ぐ）
      if (!repo) {
        const folder = opts.folder ?? projectDir(await workspaceRoot(ref.current.data.settings.workspaceRoot), project);
        try {
          await backend.ensureDir(folder);
          project.folder = folder;
        } catch (e) {
          dispatch({ type: "upsertProject", project: { ...project, status: "failed", error: `作業フォルダを作れませんでした: ${e instanceof Error ? e.message : e}` } });
          return project.id;
        }
      }
      // 決まった計画があれば、計画を立て直さずにそのままタスクを作って始める
      if (opts.plan) {
        dispatch({ type: "upsertProject", project: { ...project, plan: opts.plan.items, planSummary: opts.plan.summary, status: "review", autoApprove: true } });
        dispatch({ type: "approvePlan", id: project.id });
        return project.id;
      }
      // 人事に足りない社員を雇ってもらってから、計画を立てる
      const manager = ref.current.data.employees.find((e) => e.id === managerId);
      const hr = opts.autoHire && manager ? pickHR(ref.current.data.employees, manager.departmentId) : undefined;
      if (opts.autoHire && manager && hr) {
        const req: HireRequest = {
          id: newId(), hrId: hr.id, status: "thinking", candidates: [], createdAt: now, auto: true, maxHires: 2, allowNone: true,
          departmentId: manager.departmentId, projectId: project.id,
          request: `プロジェクト「${project.title}」のための採用\n目標: ${text}\n担当のマネージャー: ${manager.name}${manager.departmentId ? `（${ref.current.data.departments.find((d) => d.id === manager.departmentId)?.name ?? ""}）` : ""}\nこの目標を進めるのに、今のチームで足りない役割があれば、その人を採用したい。`,
        };
        dispatch({ type: "upsertProject", project: { ...project, status: "staffing", autoHire: true, hireRequestId: req.id } });
        await requestHire(hr, req);
        return project.id;
      }
      dispatch({ type: "upsertProject", project: { ...project, autoHire: opts.autoHire, error: opts.autoHire ? "人事がいないため、自動の採用はせずに計画します" : undefined } });
      // マネージャーが別の仕事中なら、手が空いたら計画を始める（下の自動の仕組みが拾う）
      const busy = fullEmployees(ref.current.data).has(managerId);
      if (!busy) await planProject(project, !!opts.scheduleId);
      return project.id;
    },
    [planProject, requestHire],
  );

  const replan = useCallback(
    async (projectId: string, feedback?: string) => {
      const { data } = ref.current;
      const p = data.projects.find((x) => x.id === projectId);
      if (!p) return;
      // 立て直しを頼むときは、そのときの計画と意見（なぜダメか・何をしてほしいか）を残して、マネージャーに伝える
      if (feedback !== undefined) {
        const fb: PlanFeedback = { text: feedback.trim(), previousPlan: planLines(p.plan, data), at: Date.now() };
        const next = { ...p, planFeedback: [...(p.planFeedback ?? []), fb], updatedAt: Date.now() };
        dispatch({ type: "upsertProject", project: next });
        await planProject(next, false);
        return;
      }
      await planProject(p, false);
    },
    [planProject],
  );

  const cancelRun = useCallback(async (runId: string) => {
    try {
      const ok = await backend.cancelRun(runId);
      // バックエンドに残っていない（もう終わっている）ときは、画面の表示だけ止める
      if (!ok) dispatch({ type: "runExit", runId, code: null, cancelled: true });
    } catch (e) {
      void notify(`止められませんでした: ${e}`);
    }
  }, []);

  const continueProject = useCallback(async (projectId: string, text: string) => {
    const p = ref.current.data.projects.find((x) => x.id === projectId);
    if (!p || !text.trim()) return;
    if (p.git && p.git.status !== "ready")
      return void notify("このプロジェクトの作業フォルダは片付けてあるため、続きを頼めません。新しいプロジェクトとして頼んでください。");
    // マネージャーの手が空いていれば、すぐに計画を始める（下の自動の仕組みが拾う）
    dispatch({ type: "continueProject", id: projectId, text });
  }, []);

  /** 進めている途中のプロジェクトに変更を伝える（マネージャーが残りの作業を計画し直す） */
  const changeProject = useCallback(
    async (projectId: string, text: string, stopRunning: boolean) => {
      const { data } = ref.current;
      const p = data.projects.find((x) => x.id === projectId);
      if (!p || p.status !== "running" || !text.trim()) return;
      const running = data.runs.filter((r) => r.kind === "task" && r.projectId === projectId && r.status === "running");
      dispatch({ type: "changeProject", id: projectId, text, stopRunning });
      if (stopRunning) for (const r of running) await cancelRun(r.id);
    },
    [cancelRun],
  );

  /** 定期タスクの計画を、マネージャーに立ててもらう（プロジェクトの画面で確認して OK すると、定期タスクに保存する） */
  const planSchedule = useCallback(
    async (sc: Schedule, feedback?: string) => {
      const { data } = ref.current;
      const manager = data.employees.find((e) => e.id === sc.employeeId && e.kind === "manager");
      if (!manager) return null;
      // 立て直しなら、OK していた計画とそれへの意見をマネージャーに伝える
      const planFeedback: PlanFeedback[] | undefined =
        feedback !== undefined ? [{ text: feedback.trim(), previousPlan: planLines(sc.approvedPlan?.items ?? [], data), at: Date.now() }] : undefined;
      const id = await startProject(manager.id, sc.prompt, false, { scheduleId: sc.id, title: `計画の確認: ${sc.title}（定期タスク）`, autoHire: sc.autoHire, planFor: sc.id, planFeedback });
      if (id) dispatch({ type: "upsertSchedule", schedule: { ...(ref.current.data.schedules.find((x) => x.id === sc.id) ?? sc), planProjectId: id } });
      return id;
    },
    [startProject],
  );

  /**
   * 定期タスクに変更を伝える: 次からの回の内容に足す（計画を確認して決める定期タスクなら、計画を立て直してもらう）。
   * applyNow なら、いま動いている回にも伝える
   */
  const changeSchedule = useCallback(
    async (scheduleId: string, text: string, applyNow: boolean) => {
      const { data } = ref.current;
      const sc = data.schedules.find((x) => x.id === scheduleId);
      const t = text.trim();
      if (!sc || !t) return null;
      const d = new Date();
      const next: Schedule = { ...sc, prompt: `${sc.prompt.trim()}\n\n# 変更（${d.getMonth() + 1}/${d.getDate()}）\n${t}`, lastError: undefined };
      dispatch({ type: "upsertSchedule", schedule: next });
      if (applyNow) {
        for (const p of data.projects.filter((x) => x.scheduleId === sc.id && !x.planFor && x.status === "running")) await changeProject(p.id, t, false);
        for (const task of data.tasks.filter((x) => x.scheduleId === sc.id && !x.superseded)) {
          if (task.status === "running") dispatch({ type: "queueFollowUp", taskId: task.id, text: `途中で変更の指示がありました。これに合わせて進めてください。\n${t}` });
          else if (task.status === "todo") dispatch({ type: "upsertTask", task: { ...task, prompt: `${task.prompt}\n\n# 変更\n${t}`, updatedAt: Date.now() } });
        }
      }
      // 決まった計画で動く定期タスクは、変更に合わせて計画を立て直してもらう（OK するまでは前の計画で動く）
      if (sc.target === "project" && sc.planMode === "fixed" && sc.approvedPlan) return planSchedule(next, t);
      return null;
    },
    [changeProject, planSchedule],
  );

  // ---------- 定期タスク ----------
  const fireSchedule = useCallback(
    async (sc: Schedule) => {
      const { data } = ref.current;
      const emp = data.employees.find((e) => e.id === sc.employeeId);
      const now = Date.now();
      const title = `${sc.title}（${dateLabel(now)}）`;
      if (!emp) {
        // 担当がいないとき: 人事に担当を雇ってもらう（オンのときだけ）
        if (sc.target !== "task" || !sc.autoHire) return;
        const hr = pickHR(data.employees, undefined);
        if (!hr) {
          dispatch({ type: "upsertSchedule", schedule: { ...sc, lastError: "担当がいません。人事もいないため、担当を雇えませんでした" } });
          return;
        }
        await requestHire(hr, {
          id: newId(), hrId: hr.id, status: "thinking", candidates: [], createdAt: now, auto: true, maxHires: 1, allowNone: false,
          scheduleId: sc.id,
          request: `担当の採用: ${title}\nこの定期タスクを毎回担当する社員を 1 人採用したい。\n仕事の内容: ${sc.prompt}`,
        });
        return;
      }
      if (sc.target === "project") {
        const base = { scheduleId: sc.id, title, repoId: sc.repoId, relay: sc.relay };
        if (sc.planMode === "fixed") {
          const plan = sc.approvedPlan;
          // まだ計画を OK していないなら、この回は実行しない（計画を立てていなければ立ててもらう）
          if (!plan) {
            dispatch({ type: "upsertSchedule", schedule: { ...sc, lastError: "計画の確認がまだのため、この回は実行しませんでした。プロジェクトの画面で計画を確認して OK してください" } });
            if (!sc.planProjectId || !data.projects.some((p) => p.id === sc.planProjectId && p.status !== "done" && p.status !== "cancelled" && p.status !== "failed"))
              await planSchedule(sc);
            return;
          }
          // 計画の担当がいなくなっていたら、マネージャーに計画を立て直してもらう（確認してから始める）
          const members = new Set(data.employees.filter((e) => e.kind === "member").map((e) => e.id));
          const gone = plan.items.filter((i) => !i.assigneeId || !members.has(i.assigneeId));
          if (gone.length) {
            dispatch({ type: "upsertSchedule", schedule: { ...sc, lastError: `計画の担当がいないタスク（${gone.map((i) => i.title).join("、")}）があるため、この回はマネージャーが計画を立て直します。確認して OK すると、次からはその計画で動きます` } });
            const id = await startProject(emp.id, sc.prompt, false, { ...base, autoHire: sc.autoHire, planFor: sc.id });
            if (id) dispatch({ type: "upsertSchedule", schedule: { ...(ref.current.data.schedules.find((x) => x.id === sc.id) ?? sc), planProjectId: id } });
            return;
          }
          await startProject(emp.id, sc.prompt, true, { ...base, plan });
          return;
        }
        await startProject(emp.id, sc.prompt, sc.autoApprove, { ...base, autoHire: sc.autoHire });
        return;
      }
      // タスクを作る（担当の手が空いていれば、自動で始まる）
      dispatch({
        type: "upsertTask",
        task: {
          id: newId(), title, prompt: sc.prompt, assigneeId: emp.id, status: "todo", createdAt: now, updatedAt: now,
          dependsOn: [], autoStart: true, scheduleId: sc.id,
        },
      });
    },
    [startProject, requestHire, planSchedule],
  );

  const runScheduleNow = useCallback(
    async (scheduleId: string) => {
      const sc = ref.current.data.schedules.find((x) => x.id === scheduleId);
      if (!sc) return;
      dispatch({ type: "scheduleRan", id: sc.id, fired: true, next: sc.nextRunAt });
      await fireSchedule(sc);
    },
    [fireSchedule],
  );

  // 時刻が来た定期タスクを実行する（30 秒ごとに確かめる）
  const firedRef = useRef(new Set<string>());
  useEffect(() => {
    if (!state.loaded) return;
    const check = () => {
      const now = Date.now();
      for (const due of dueSchedules(ref.current.data, now)) {
        const key = `${due.schedule.id}:${due.schedule.nextRunAt}`;
        if (firedRef.current.has(key)) continue;
        firedRef.current.add(key);
        dispatch({ type: "scheduleRan", id: due.schedule.id, fired: due.fire, next: due.next });
        if (due.fire) void fireSchedule(due.schedule);
      }
    };
    check();
    const t = window.setInterval(check, 30_000);
    return () => window.clearInterval(t);
  }, [state.loaded, fireSchedule]);

  // ---------- 人事 ----------
  const askHR = useCallback(
    async (hrId: string, request: string) => {
      const { data } = ref.current;
      const hr = data.employees.find((e) => e.id === hrId);
      if (!hr || !request.trim()) return null;
      const req: HireRequest = { id: newId(), hrId, request: request.trim(), status: "thinking", candidates: [], createdAt: Date.now() };
      await requestHire(hr, req);
      return req.id;
    },
    [requestHire],
  );

  const hireCandidate = useCallback((requestId: string, index: number, workdir: string, departmentId?: string) => {
    const { data } = ref.current;
    const req = data.hireRequests.find((h) => h.id === requestId);
    const c = req?.candidates[index];
    if (!req || !c || c.hiredId) return;
    // 候補を出したあとに同じ名前・顔の人が入っていたら、名前に番号を付け、空いている顔にする
    const want = presetIndex(c.avatar);
    const used = usedFaces(data.employees);
    const face = want === null ? null : freeFace(used, want);
    const employee: Employee = {
      id: newId(),
      kind: "member",
      name: uniqueName(c.name, data.employees.map((e) => e.name)),
      role: c.role,
      instructions: c.instructions,
      agent: c.agent,
      model: c.model,
      workdir,
      permissionMode: c.permissionMode,
      allowedTools: "",
      avatar: face === null ? c.avatar : `preset:${face}`,
      color: c.color,
      departmentId,
      createdAt: Date.now(),
    };
    dispatch({ type: "upsertEmployee", employee });
    dispatch({ type: "markHired", requestId, index, employeeId: employee.id });
  }, []);

  const cancelProject = useCallback(
    async (projectId: string) => {
      const { data } = ref.current;
      dispatch({ type: "cancelProject", id: projectId });
      for (const r of data.runs.filter((x) => x.projectId === projectId && x.status === "running")) await cancelRun(r.id);
    },
    [cancelRun],
  );

  // 順番が来たタスク（前のタスクが終わり、担当の手が空いた）と、最終報告を自動で始める
  const started = useRef(new Map<string, number>());
  useEffect(() => {
    if (!state.loaded) return;
    const now = Date.now();
    const fresh = (id: string) => {
      const t = started.current.get(id);
      if (t && now - t < 5000) return false;
      started.current.set(id, now);
      return true;
    };
    // 「同時に進められる数」まで仕事が入っている人には、これ以上始めない
    const max = maxConcurrent(state.data);
    const counts = runningCounts(state.data);
    for (const t of readyTasks(state.data, fullEmployees(state.data))) {
      if (!fresh(t.id)) continue;
      void runTaskInner(t.id, undefined, true);
      counts.set(t.assigneeId!, (counts.get(t.assigneeId!) ?? 0) + 1);
    }
    // 会話の続きを待っているタスク（質問の答え・許可して続ける・中断からの再開）。担当の手が空いたら送る
    for (const t of state.data.tasks) {
      if (!t.queuedFollowUp || t.status === "running" || t.superseded || !t.assigneeId) continue;
      if ((counts.get(t.assigneeId) ?? 0) >= max || !fresh(`fu-${t.id}`)) continue;
      void runTaskInner(t.id, t.queuedFollowUp.text, true, t.queuedFollowUp.mode);
      counts.set(t.assigneeId, (counts.get(t.assigneeId) ?? 0) + 1);
    }
    // いま始めた分も数えて、計画・人事の相談・最終報告を、決めた数より多く重ねない
    const busy = new Set([...counts].filter(([, n]) => n >= max).map(([id]) => id));
    // 順番待ちの採用の相談（人事の手が空くのを待っていた）
    for (const h of state.data.hireRequests) {
      if (h.status !== "thinking" || h.runId || busy.has(h.hrId) || launching.has(`hire:${h.id}`)) continue;
      const hr = state.data.employees.find((e) => e.id === h.hrId);
      if (hr && fresh(`hire-${h.id}`)) {
        busy.add(hr.id);
        void launchHire(hr, h);
      }
    }
    // 計画待ちのプロジェクト（マネージャーの手が空くのを待っていた）
    for (const p of state.data.projects) {
      if (p.status !== "planning" || p.planRunId || busy.has(p.managerId) || (p.git && p.git.status !== "ready") || launching.has(`plan:${p.id}`)) continue;
      if (fresh(`plan-${p.id}`)) {
        busy.add(p.managerId);
        void planProject(p, true);
      }
    }
    for (const p of projectsToReport(state.data, busy)) {
      const manager = state.data.employees.find((e) => e.id === p.managerId);
      if (manager && fresh(`report-${p.id}`))
        void launch(manager, { kind: "report", title: `最終報告: ${p.title}`, prompt: buildReportPrompt(p, state.data), projectId: p.id, mode: "plan", auto: true, workdir: projectWorkdir(p) });
    }
  }, [state.data, state.loaded, runTaskInner, launch, planProject, launchHire]);

  // タスクが終わったら、git のプロジェクトの変更をコミットする
  const prevRunStatus = useRef<Map<string, string> | null>(null);
  useEffect(() => {
    if (!state.loaded) return;
    const prev = prevRunStatus.current;
    prevRunStatus.current = new Map(state.data.runs.map((r) => [r.id, r.status]));
    if (!prev) return;
    for (const r of state.data.runs) {
      if (r.kind !== "task" || r.status !== "success" || prev.get(r.id) !== "running") continue;
      const p = state.data.projects.find((x) => x.id === r.projectId);
      if (!p?.git || p.git.status !== "ready" || !p.git.autoCommit) continue;
      const who = state.data.employees.find((e) => e.id === r.employeeId)?.name ?? "";
      const message = `${r.taskTitle}${who ? `（${who}）` : ""}`;
      commitAll(gitRun, p.git.worktree, message).catch((e) => {
        const cur = ref.current.data.projects.find((x) => x.id === p.id);
        if (cur?.git) dispatch({ type: "upsertProject", project: { ...cur, git: { ...cur.git, error: `自動コミットに失敗: ${e instanceof Error ? e.message : e}` } } });
      });
    }
  }, [state.data.runs, state.loaded]);

  // 部署間の連携: 終わったプロジェクトを、次の部署のマネージャーへ引き継ぐ（新しいプロジェクトを作る）
  const relayed = useRef(new Set<string>());
  useEffect(() => {
    if (!state.loaded) return;
    for (const prev of projectsToRelay(state.data)) {
      if (relayed.current.has(prev.id)) continue;
      relayed.current.add(prev.id);
      const [step, ...rest] = prev.relay!;
      const manager = state.data.employees.find((e) => e.id === step.managerId);
      const id = newId();
      // 先に「引き継ぎ済み」にしてから作る（二重に作らないように）
      dispatch({ type: "upsertProject", project: { ...prev, relayedTo: manager ? id : undefined, relay: manager ? prev.relay : undefined, error: manager ? prev.error : "引き継ぎ先のマネージャーがいないため、引き継げませんでした", updatedAt: Date.now() } });
      if (!manager) continue;
      const folder = step.shareFolder ? projectWorkdir(prev) : undefined;
      const goal = buildRelayGoal(prev, step, state.data, folder);
      const title = `${titleFrom(step.goal, 30)}（${deptNameOf(state.data, prev.managerId)}から）`;
      void startProject(step.managerId, goal, step.autoApprove, { id, title, folder, relay: rest, relayFrom: prev.id });
    }
  }, [state.data.projects, state.loaded, startProject]);

  const value = useMemo(
    () => ({ state, dispatch, runTask, cancelRun, startProject, replan, cancelProject, continueProject, runScheduleNow, planSchedule, changeProject, changeSchedule, askHR, hireCandidate, busyEmployeeIds, fullEmployeeIds, autoResumed, clearAutoResumed: () => setAutoResumed([]) }),
    [autoResumed, state, runTask, cancelRun, startProject, replan, cancelProject, continueProject, runScheduleNow, planSchedule, changeProject, changeSchedule, askHR, hireCandidate, busyEmployeeIds, fullEmployeeIds],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore() {
  const s = useContext(Ctx);
  if (!s) throw new Error("StoreProvider の外です");
  return s;
}
