import { useState } from "react";
import { CornerDownRight, FolderKanban, Hourglass, Ic, MessageCircleQuestionMark, ShieldCheck, Play, Plus, Square, Trash, Warning } from "../icons";
import { useStore } from "../store";
import { fmtNum, fmtTime, totalTokens } from "../stats";
import type { Task, TaskStatus } from "../types";
import { confirmAsk } from "../ui";
import { blockedOf } from "../workflow";
import Avatar from "./Avatar";
import TaskForm, { blankTask } from "./TaskForm";
import PersonFilter from "./PersonFilter";
import { PROJECT_STATUS } from "./ProjectsView";

const COLUMNS: { key: TaskStatus; label: string }[] = [
  { key: "todo", label: "未着手" },
  { key: "running", label: "実行中" },
  { key: "done", label: "完了" },
  { key: "failed", label: "失敗・要確認" },
];

export default function TasksView({ onOpenLog }: { onOpenLog: (runId: string) => void }) {
  const { state, dispatch, runTask, cancelRun, busyEmployeeIds, fullEmployeeIds } = useStore();
  const [editing, setEditing] = useState<Task | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [filter, setFilter] = useState<string>("");
  const { tasks, employees, runs } = state.data;
  // プロジェクトで絞り込む（"" = すべて / "none" = プロジェクト以外 / プロジェクトの ID）
  const [projectFilter, setProjectFilter] = useState<string>("");
  const inProject = (t: (typeof tasks)[number]) =>
    !projectFilter || (projectFilter === "none" ? !t.projectId : t.projectId === projectFilter);
  const shown = tasks.filter((t) => (!filter || t.assigneeId === filter) && inProject(t));
  const counts = new Map<string, number>();
  for (const t of tasks.filter(inProject)) if (t.assigneeId) counts.set(t.assigneeId, (counts.get(t.assigneeId) ?? 0) + 1);
  const projects = [...state.data.projects].sort((a, b) => b.createdAt - a.createdAt);

  const drop = (status: TaskStatus) => {
    const t = tasks.find((x) => x.id === dragId);
    setDragId(null);
    // 実行中の列へは手で動かせない（実行して入る）
    if (!t || t.status === "running" || status === "running" || t.status === status) return;
    dispatch({ type: "moveTask", id: t.id, status });
  };

  const remove = async (t: Task) => {
    if (await confirmAsk(`「${t.title}」を削除しますか？（実行の履歴と費用は残ります）`)) dispatch({ type: "deleteTask", id: t.id });
  };

  return (
    <div className="page tasks-page">
      <header className="page-head">
        <h1>タスク</h1>
        <div className="head-tools">
          <select value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)} aria-label="プロジェクトで絞り込む" className="project-filter">
            <option value="">すべてのプロジェクト</option>
            <option value="none">プロジェクト以外のタスク</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>{p.title}（{PROJECT_STATUS[p.status]}）</option>
            ))}
          </select>
          <PersonFilter people={employees.filter((e) => e.kind === "member")} value={filter} onChange={setFilter} counts={counts} />
          <button className="btn primary" onClick={() => setEditing(blankTask(filter || null))}><Ic icon={Plus} /> 新しいタスク</button>
        </div>
      </header>
      <div className="kanban">
        {COLUMNS.map((col) => {
          const list = shown.filter((t) => t.status === col.key).sort((a, b) => b.updatedAt - a.updatedAt);
          return (
            <section
              key={col.key}
              className={`kanban-col col-${col.key}`}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => drop(col.key)}
            >
              <h3>{col.label} <span className="count">{list.length}</span></h3>
              {list.map((t) => {
                const emp = employees.find((e) => e.id === t.assigneeId);
                const last = runs.find((r) => r.id === t.lastRunId);
                const taskTokens = runs.filter((r) => r.taskId === t.id).reduce((s, r) => s + totalTokens(r.usage), 0);
                const busy = emp ? fullEmployeeIds.has(emp.id) : false;
                const working = emp ? busyEmployeeIds.has(emp.id) : false;
                return (
                  <article
                    key={t.id}
                    className="task-card"
                    draggable={t.status !== "running"}
                    onDragStart={() => setDragId(t.id)}
                    onDoubleClick={() => setEditing(t)}
                  >
                    <div className="task-title">{t.title}</div>
                    {t.prompt && <div className="task-prompt">{t.prompt}</div>}
                    {t.dependsOn.length > 0 && (
                      <div className="task-deps">
                        <Ic icon={CornerDownRight} size={12} /> {t.dependsOn.map((id) => tasks.find((x) => x.id === id)?.title).filter(Boolean).join("、")} から引き継ぎ
                      </div>
                    )}
                    {t.status === "todo" && (() => {
                      const b = blockedOf(t, state.data, fullEmployeeIds);
                      if (b.kind === "waitingDeps") return <div className="task-wait"><Ic icon={Hourglass} size={12} /> 前のタスク待ち{t.autoStart ? "（終わったら自動で始めます）" : ""}</div>;
                      if (b.kind === "depFailed") return <div className="task-error"><Ic icon={Warning} size={13} /> 前のタスクが失敗しています</div>;
                      if (t.autoStart && b.kind === "busy") return <div className="task-wait"><Ic icon={Hourglass} size={12} /> 担当の手が空いたら自動で始めます</div>;
                      return null;
                    })()}
                    {t.projectId && <div className="task-project"><Ic icon={FolderKanban} size={12} /> {state.data.projects.find((p) => p.id === t.projectId)?.title ?? "プロジェクト"}</div>}
                    {last && t.lastRunId === last.id && last.questions?.length && !last.answered ? (
                      <div className="task-q"><Ic icon={MessageCircleQuestionMark} size={12} /> 質問があります（ログ・プロジェクトから答えられます）</div>
                    ) : null}
                    {last && last.denials?.length && !last.denialsHandled ? (
                      <div className="task-wait"><Ic icon={ShieldCheck} size={12} /> 許可されずにできなかった操作があります</div>
                    ) : null}
                    {last?.status === "error" && last.errorMessage && <div className="task-error"><Ic icon={Warning} size={13} /> {last.errorMessage}</div>}
                    <div className="task-foot">
                      {emp ? (
                        <span className="task-assignee"><Avatar employee={emp} size={22} mood={working ? "working" : "idle"} />{emp.name}</span>
                      ) : (
                        <span className="muted">担当なし</span>
                      )}
                      <span className="muted">{fmtTime(t.updatedAt)}{taskTokens > 0 && ` ・ ${fmtNum(taskTokens)} tok`}</span>
                    </div>
                    <div className="task-actions">
                      {t.status === "running" && last ? (
                        <button className="btn small danger" onClick={() => cancelRun(last.id)}><Ic icon={Square} size={11} /> 止める</button>
                      ) : (
                        <button
                          className="btn small primary"
                          disabled={!emp || busy}
                          title={!emp ? "担当を決めてください" : busy ? "担当が作業中です" : undefined}
                          onClick={() => runTask(t.id)}
                        >
                          <Ic icon={Play} size={11} /> {t.lastRunId ? "もう一度実行" : "実行"}
                        </button>
                      )}
                      {last && <button className="btn small" onClick={() => onOpenLog(last.id)}>ログ</button>}
                      {t.status !== "running" && <button className="btn small" onClick={() => setEditing(t)}>編集</button>}
                      {t.status !== "running" && <button className="btn small ghost" onClick={() => remove(t)} aria-label="削除"><Ic icon={Trash} size={13} /></button>}
                    </div>
                  </article>
                );
              })}
            </section>
          );
        })}
      </div>
      {editing && <TaskForm initial={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
