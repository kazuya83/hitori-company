import { useEffect, useRef, useState } from "react";
import PersonFilter from "./PersonFilter";
import { withoutQuestions } from "../questions";
import { pendingAttention } from "../attention";
import { AttentionList } from "./RunAttention";
import ExpandableTextarea from "./ExpandableTextarea";
import { backend } from "../backend";
import Markdown from "./Markdown";
import GitPanel from "./GitPanel";
import RepoSelect from "./RepoSelect";
import PersonPicker, { DeptLabel } from "./PersonPicker";
import { deptNameOf, membersFor } from "../workflow";
import { titleFrom } from "../titles";
import { ArrowRightLeft, PenLine, CornerDownRight, Folder, FolderOpen, GitBranch, Hourglass, Ic, MessageCircleQuestionMark, UserRoundSearch, WandSparkles, Play, Plus, Send, Square, Trash, Warning } from "../icons";
import { useStore } from "../store";
import { fmtTime } from "../stats";
import type { Employee, PlanItem, Project, ProjectStatus, RelayStep, Task } from "../types";
import { confirmAsk } from "../ui";
import { blockedOf } from "../workflow";
import Avatar from "./Avatar";
import Modal from "./Modal";
import RelayEditor, { relayValid } from "./RelayEditor";
import ReplanBox from "./ReplanBox";
import RunLog from "./RunLog";

export const PROJECT_STATUS: Record<ProjectStatus, string> = {
  staffing: "人事が採用中",
  planning: "計画中",
  review: "計画の確認待ち",
  running: "進行中",
  reporting: "最終報告を作成中",
  done: "完了",
  failed: "失敗・要確認",
  cancelled: "中止",
};
const STATUS_TAG: Record<ProjectStatus, string> = {
  staffing: "running",
  planning: "running", review: "review", running: "running", reporting: "running", done: "success", failed: "error", cancelled: "cancelled",
};

export function RequestForm({ managerId, onClose, onCreated }: { managerId?: string; onClose: () => void; onCreated?: (id: string) => void }) {
  const { state, startProject } = useStore();
  const managers = state.data.employees.filter((e) => e.kind === "manager");
  const [mid, setMid] = useState(managerId ?? managers[0]?.id ?? "");
  const [goal, setGoal] = useState("");
  const [auto, setAuto] = useState(false);
  const [autoHire, setAutoHire] = useState(false);
  // 部署間の連携（終わったら次の部署へ引き継ぐ）
  const [relay, setRelay] = useState<RelayStep[]>([]);
  // 使うリポジトリ（マネージャーの部署のリポジトリを最初に選んでおく。手で選んだらそれを使う）
  const deptRepo = (id: string) => state.data.departments.find((d) => d.id === state.data.employees.find((e) => e.id === id)?.departmentId)?.repoId ?? "";
  const [repoId, setRepoId] = useState<string | null>(null);
  const repo = repoId ?? deptRepo(mid);
  const [autoCommit, setAutoCommit] = useState(true);
  const hasHR = state.data.employees.some((e) => e.kind === "hr");
  const members = state.data.employees.filter((e) => e.kind === "member");
  const submit = async () => {
    const id = await startProject(mid, goal, auto, { autoHire, repoId: repo || undefined, autoCommit, relay });
    if (id) {
      onCreated?.(id);
      onClose();
    }
  };
  return (
    <Modal title="マネージャーに頼む" onClose={onClose} wide>
      <div className="form-fields">
        <div className="field">
          <span className="field-label">マネージャー</span>
          <PersonPicker people={managers} value={mid} onChange={setMid} showReach />
        </div>
        <label>
          <span>目標 <span className="req">必須</span></span>
          <ExpandableTextarea
            minRows={7}
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            autoFocus
            placeholder={"例: ログイン画面にパスワードの再設定を付けたい。画面・API・テストまで作って、最後にレビューもしてほしい。\n（1 行目がプロジェクト名になります）"}
          />
        </label>
        <div className="hint">
          {(() => {
            const reach = membersFor(managers.find((m) => m.id === mid), state.data);
            return `マネージャーが、社員 ${reach.length} 人（${reach.map((m) => m.name).join("、") || "まだいません"}）の役割を見て、タスクに分けて割り振ります。`;
          })()}
          前のタスクが終わると、結果を引き継いで次の社員が自動で始めます。
        </div>
        <label className="switch">
          <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
          <span>計画ができたら、確認せずにすぐ始める</span>
        </label>
        <div className="field">
          <span className="field-label">Git</span>
          <RepoSelect value={repo} onChange={setRepoId} />
          {repo && (
            <>
              <span className="muted small">このプロジェクト専用の作業フォルダとブランチを作り、計画も作業もそこで行います。ほかのプロジェクトとぶつかりません。</span>
              <label className="switch">
                <input type="checkbox" checked={autoCommit} onChange={(e) => setAutoCommit(e.target.checked)} />
                <span>タスクが終わるたびに、変更を自動でコミットする</span>
              </label>
            </>
          )}
        </div>
        <label className="switch">
          <input type="checkbox" checked={autoHire} onChange={(e) => setAutoHire(e.target.checked)} disabled={!hasHR} />
          <span>
            人事に、足りない社員を自動で雇ってもらう（計画の前に、最大 2 人。マネージャーと同じ部署に入ります）
            {!hasHR && <span className="muted small">　— 人事がいないため使えません</span>}
          </span>
        </label>
        <div className="field">
          <span className="field-label">部署間の連携</span>
          <RelayEditor steps={relay} onChange={setRelay} fromManagerId={mid} />
        </div>
      </div>
      <div className="modal-actions">
        <button className="btn" onClick={onClose}>やめる</button>
        <button className="btn primary" onClick={submit} disabled={!mid || !goal.trim() || members.length === 0 || !relayValid(relay)}>計画を立ててもらう <Ic icon={Send} size={13} /></button>
      </div>
    </Modal>
  );
}

function PlanEditor({ project, members }: { project: Project; members: Employee[] }) {
  const { dispatch } = useStore();
  const setPlan = (plan: PlanItem[]) => dispatch({ type: "upsertProject", project: { ...project, plan, updatedAt: Date.now() } });
  const titleOf = (k: string) => project.plan.find((p) => p.key === k)?.title ?? k;
  return (
    <ol className="plan-list">
      {project.plan.map((it, i) => (
        <li key={it.key} className="plan-item">
          <div className="plan-num">{i + 1}</div>
          <div className="plan-main">
            <input
              className="plan-title"
              value={it.title}
              onChange={(e) => setPlan(project.plan.map((p) => (p.key === it.key ? { ...p, title: e.target.value } : p)))}
            />
            <textarea
              rows={2}
              value={it.prompt}
              onChange={(e) => setPlan(project.plan.map((p) => (p.key === it.key ? { ...p, prompt: e.target.value } : p)))}
            />
            {it.after.length > 0 && <div className="muted small"><Ic icon={CornerDownRight} size={12} /> 引き継ぎ元: {it.after.map(titleOf).join("、")}</div>}
          </div>
          <div className="plan-side">
            <PersonFilter
              people={members}
              value={it.assigneeId ?? ""}
              onChange={(id) => setPlan(project.plan.map((p) => (p.key === it.key ? { ...p, assigneeId: id || null } : p)))}
              noneLabel="担当なし（選んでください）"
              warnWhenNone
            />
            <button
              className="btn small ghost"
              onClick={() => setPlan(project.plan.filter((p) => p.key !== it.key).map((p) => ({ ...p, after: p.after.filter((k) => k !== it.key) })))}
            >
              <Ic icon={Trash} size={12} /> 外す
            </button>
          </div>
        </li>
      ))}
    </ol>
  );
}

function ProjectDetail({ project: p, onOpenLog, onOpenProject }: { project: Project; onOpenLog: (runId: string) => void; onOpenProject: (id: string) => void }) {
  const { state, dispatch, runTask, replan, cancelProject, fullEmployeeIds: busyEmployeeIds } = useStore();
  const { employees, tasks, runs } = state.data;
  const manager = employees.find((e) => e.id === p.managerId);
  const members = employees.filter((e) => e.kind === "member");
  const myTasks = tasks.filter((t) => t.projectId === p.id).sort((a, b) => a.createdAt - b.createdAt || 0);
  // 回ごとに分ける（追加の指示を出すたびに、次の回になる）。上から古い順、いちばん下が今の回
  const ups = p.followUps ?? [];
  // 途中で変更を伝えたときに作業中のまま続けているタスクは、今の回に出す（進み具合が見えるように）
  const carried = (t: Task) => !t.superseded && t.status !== "done" && ups.length > 0 && !!ups[ups.length - 1].change;
  const roundOf = (t: Task) => (carried(t) ? ups.length : ups.filter((f) => f.at <= t.createdAt).length);
  const pastRounds = ups.map((f, k) => ({ k, followUp: f, tasks: myTasks.filter((t) => roundOf(t) === k), report: p.history?.[k]?.report ?? "" }));
  const roundTasks = myTasks.filter((t) => roundOf(t) === ups.length);
  // 見送ったタスクは、件数と進み具合に数えない
  const current = roundTasks.filter((t) => !t.superseded);
  const currentDone = current.filter((t) => t.status === "done").length;
  const active = p.status === "staffing" || p.status === "planning" || p.status === "running" || p.status === "reporting";
  const unassigned = p.plan.filter((x) => !x.assigneeId).length;
  const busy = busyEmployeeIds;

  // タスクの流れ（回ごとに使う）。中の質問の欄の状態が消えないよう、部品ではなく関数として呼ぶ
  const renderFlow = (list: Task[]) => (
          <ol className="flow-list">
            {list.map((t) => {
              const emp = employees.find((e) => e.id === t.assigneeId);
              const last = runs.find((r) => r.id === t.lastRunId);
              const b = blockedOf(t, state.data, busy);
              const from = t.dependsOn.map((id) => tasks.find((x) => x.id === id)).filter(Boolean);
              const state_ =
                t.superseded ? "見送り（途中で止まったため）"
                : t.status === "running" ? "実行中"
                : t.status === "done" ? "完了"
                : t.status === "failed" ? "失敗"
                : b.kind === "waitingDeps" ? "前のタスク待ち"
                : b.kind === "depFailed" ? "前のタスクが失敗"
                : b.kind === "busy" ? "担当の手が空くのを待っています"
                : b.kind === "noAssignee" ? "担当なし"
                : t.autoStart ? "まもなく開始" : "未着手（自動では始めません）";
              return (
                <li key={t.id} className={`flow-item flow-${t.status} ${t.superseded ? "flow-superseded" : ""}`}>
                  <div className="flow-dot" />
                  <div className="flow-main">
                    <div className="flow-title">{t.title}</div>
                    <div className="muted small">
                      {emp ? <span className="task-assignee"><Avatar employee={emp} size={18} />{emp.name}</span> : "担当なし"}
                      {from.length > 0 && <> ・ <Ic icon={CornerDownRight} size={12} /> {from.map((x) => x!.title).join("、")} から引き継ぎ</>}
                    </div>
                    {t.status === "done" && last?.resultText && <Markdown text={withoutQuestions(last.resultText)} className="flow-result" />}
                    {(() => {
                      const mine = projectAttention.filter((a) => a.run.taskId === t.id);
                      return mine.length ? (
                        <button className="attention-jump" onClick={() => jumpTo(mine[0].run.id)}>
                          <Ic icon={MessageCircleQuestionMark} size={13} />
                          {mine.map((a) => (a.kind === "question" ? "質問があります" : "許可のお願い")).join("・")}（いちばん下で対応できます）
                        </button>
                      ) : null;
                    })()}
                    {t.status === "failed" && !t.superseded && last?.errorMessage && <div className="task-error"><Ic icon={Warning} size={13} /> {last.errorMessage}</div>}
                  </div>
                  <div className="flow-side">
                    <span className={`tag ${t.superseded ? "cancelled" : t.status === "done" ? "success" : t.status === "failed" ? "error" : t.status === "running" ? "running" : ""}`}>{state_}</span>
                    <div className="row">
                      {last && <button className="btn small" onClick={() => onOpenLog(last.id)}>ログ</button>}
                      {t.status === "failed" && emp && (
                        <button className="btn small primary" disabled={busy.has(emp.id) || b.kind === "depFailed" || b.kind === "waitingDeps"} onClick={() => runTask(t.id)}>
                          やり直す
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
  );

  const projectAttention = pendingAttention(state.data).filter((a) => a.run.projectId === p.id);
  const jumpTo = (runId: string) => document.getElementById(`attention-${runId}`)?.scrollIntoView({ behavior: "smooth", block: "center" });

  const remove = async () => {
    if (await confirmAsk("このプロジェクトを削除しますか？（作ったタスクと履歴は残ります）")) dispatch({ type: "deleteProject", id: p.id });
  };

  // 新しいもの（計画の確認・タスク・最終報告など）が出たら、いちばん下まで見せる
  const box = useRef<HTMLElement>(null);
  const latestKey = `${p.id}|${p.status}|${ups.length}|${roundTasks.length}|${p.report ? 1 : 0}|${projectAttention.map((a) => a.run.id + a.kind).join(",")}`;
  useEffect(() => {
    const el = box.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [latestKey]);

  return (
    <section className="run-detail project-detail" ref={box}>
      <div className="run-detail-head">
        <div>
          <h2>{p.title}</h2>
          <div className="run-facts">
            <span className={`tag ${STATUS_TAG[p.status]}`}>{PROJECT_STATUS[p.status]}</span>
            {manager && (
              <span className="task-assignee"><Avatar employee={manager} size={20} />{manager.name}（マネージャー）<DeptLabel employee={manager} /></span>
            )}
            <span>{fmtTime(p.createdAt)}</span>
            {current.length > 0 && <span>{currentDone} / {current.length} 件 完了</span>}
          </div>
        </div>
        <div className="run-detail-actions">
          {active && <button className="btn danger" onClick={() => cancelProject(p.id)}><Ic icon={Square} size={12} /> 止める</button>}
          {!active && <button className="btn ghost" onClick={remove}><Ic icon={Trash} size={13} /> 削除</button>}
        </div>
      </div>
      {projectAttention.length > 0 && (
        <div className="attention-banner">
          <Ic icon={MessageCircleQuestionMark} size={15} />
          <b>対応が必要なこと（{projectAttention.length}）</b>
          <div className="attention-links">
            {projectAttention.map((a) => {
              const who = employees.find((e) => e.id === a.run.employeeId);
              return (
                <button
                  key={`${a.run.id}-${a.kind}`}
                  className="template-chip"
                  onClick={() => jumpTo(a.run.id)}
                >
                  {who && <Avatar employee={who} size={16} />}
                  {who?.name ?? ""}・{a.kind === "question" ? "質問" : "許可"}（{a.run.kind === "report" ? "最終報告" : a.run.taskTitle}）
                </button>
              );
            })}
          </div>
        </div>
      )}
      <div className="goal-box"><span className="muted small">目標</span><Markdown text={p.goal} /></div>
      <RelaySection project={p} onOpenProject={onOpenProject} />
      {current.length > 0 && (
        <div className="progress"><div style={{ width: `${(currentDone / current.length) * 100}%` }} /></div>
      )}
      {p.git && <GitPanel project={p} />}
      {!p.git && p.folder && (
        <div className="folder-row">
          <Ic icon={Folder} size={13} />
          <span className="muted small" title={p.folder}>作業フォルダ（メンバー全員で共有）: {p.folder}</span>
          <button className="btn small" onClick={() => void backend.revealFolder(p.folder!)}><Ic icon={FolderOpen} size={12} /> 開く</button>
        </div>
      )}
      {/* 前の回（古い順）。今の回より前は、たたんでおける */}
      {pastRounds.map((r) => (
        <details key={r.k} className="round-box">
          <summary>
            <b>{r.k + 1} 回目</b>
            <span className="muted small">
              タスク {r.tasks.filter((t) => !t.superseded).length} 件{r.report.trim() ? "・最終報告あり" : ""}・{fmtTime(r.followUp.at)} に{r.followUp.change ? "途中の変更" : "追加の指示"}
            </span>
          </summary>
          {r.tasks.length > 0 && renderFlow(r.tasks)}
          {r.report.trim() && (
            <>
              <div className="muted small">{r.k + 1} 回目の最終報告</div>
              <div className="report-box old"><Markdown text={withoutQuestions(r.report)} /></div>
            </>
          )}
        </details>
      ))}
      {ups.length > 0 && (
        <div className="panel-section">
          <h3><Ic icon={CornerDownRight} size={14} /> {ups[ups.length - 1].change ? "途中の変更" : "追加の指示"}（{ups.length + 1} 回目・{fmtTime(ups[ups.length - 1].at)}）</h3>
          <div className="followup-box"><Markdown text={ups[ups.length - 1].text} /></div>
        </div>
      )}

      {p.error && <div className="task-error"><Ic icon={Warning} size={13} /> {p.error}</div>}

      {(p.status === "staffing" || p.hireRequestId) && (() => {
        const h = state.data.hireRequests.find((x) => x.id === p.hireRequestId);
        if (!h) return null;
        const hr = employees.find((e) => e.id === h.hrId);
        const hired = h.candidates.filter((c) => c.hiredId);
        return (
          <div className="panel-section">
            <h3>
              <Ic icon={UserRoundSearch} size={14} /> 人事の採用
              {hr && <span className="task-assignee" style={{ fontWeight: 400 }}><Avatar employee={hr} size={18} />{hr.name}</span>}
            </h3>
            {h.status === "thinking" && !h.runId && <div className="hint"><Ic icon={Hourglass} size={13} /> {hr?.name} さんの手が空いたら、足りない社員を探し始めます。</div>}
            {h.status === "thinking" && h.runId && <RunLog runId={h.runId} compact />}
            {h.status === "ready" && hired.length === 0 && <div className="hint">今のチームで足りているため、誰も雇いませんでした。</div>}
            {hired.length > 0 && (
              <ul className="mini-list">
                {hired.map((c) => (
                  <li key={c.hiredId}>
                    <span className="task-assignee"><Avatar employee={c} size={20} />{c.name}（{c.role}）を採用しました</span>
                    <span className="muted small">{c.reason}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })()}
      {p.status === "planning" && !p.planRunId && (
        <div className="hint"><Ic icon={Hourglass} size={13} /> {manager?.name} さんの手が空いたら、計画を立て始めます。</div>
      )}
      {p.status === "planning" && p.planRunId && (
        <div className="panel-section">
          <h3>{manager?.name} さんが計画を立てています…</h3>
          <RunLog runId={p.planRunId} compact />
        </div>
      )}

      {p.status === "review" && (
        <div className="panel-section">
          <h3>計画の確認{p.planFor ? "（定期タスク）" : ""}</h3>
          {p.planFor && (
            <p className="hint">
              定期タスク「{state.data.schedules.find((x) => x.id === p.planFor)?.title ?? ""}」の計画です。OK すると、決まった時刻になるたびに、この計画（タスクと担当・順番）で実行します。いま実行はしません。
            </p>
          )}
          {p.planSummary && <Markdown text={p.planSummary} className="hint" />}
          <PlanEditor project={p} members={members} />
          {unassigned > 0 && <div className="task-error">担当が決まっていないタスクが {unassigned} 件あります。担当を選ぶか、外してください。</div>}
          <div className="row">
            <button className="btn primary" disabled={unassigned > 0 || p.plan.length === 0} onClick={() => dispatch({ type: "approvePlan", id: p.id })}>
              {p.planFor ? "この計画で定期タスクを始める" : "承認して始める"} <Ic icon={Play} size={12} />
            </button>
            <button className="btn ghost" onClick={() => cancelProject(p.id)}>やめる</button>
          </div>
          <ReplanBox
            disabled={!!manager && busy.has(manager.id)}
            disabledReason={`${manager?.name ?? "マネージャー"} さんは今、別の仕事中です`}
            onSubmit={(fb) => replan(p.id, fb)}
          />
        </div>
      )}

      {(p.status === "failed" || p.status === "cancelled") && myTasks.length === 0 && ups.length === 0 && (
        <div className="row">
          <ReplanBox
            label="もう一度計画を立ててもらう"
            primary
            disabled={!manager || busy.has(manager.id)}
            disabledReason={manager ? `${manager.name} さんは今、別の仕事中です` : "マネージャーがいません"}
            onSubmit={(fb) => replan(p.id, fb)}
          />
          {p.planRunId && <button className="btn" onClick={() => onOpenLog(p.planRunId!)}>計画のログ</button>}
        </div>
      )}

      {roundTasks.length > 0 && (
        <div className="panel-section">
          <h3>タスクの流れ{ups.length > 0 ? `（${ups.length + 1} 回目）` : ""}</h3>
          {renderFlow(roundTasks)}
        </div>
      )}

      {p.status === "reporting" && p.reportRunId && (
        <div className="panel-section">
          <h3>{manager?.name} さんが最終報告を書いています…</h3>
          <RunLog runId={p.reportRunId} compact />
        </div>
      )}
      {p.report && (
        <div className="panel-section">
          <h3>最終報告{(p.history?.length ?? 0) > 0 ? `（${(p.history?.length ?? 0) + 1} 回目）` : ""}</h3>
          <div className="report-box"><Markdown text={withoutQuestions(p.report)} /></div>
          {projectAttention.some((a) => a.run.id === p.reportRunId) && (
            <button className="attention-jump" onClick={() => jumpTo(p.reportRunId!)}>
              <Ic icon={MessageCircleQuestionMark} size={13} /> 質問があります（いちばん下で対応できます）
            </button>
          )}
        </div>
      )}
      {p.status === "running" && manager && <ChangeBox project={p} managerName={manager.name} />}
      {(p.status === "planning" || p.status === "reporting") && !p.planFor && (
        <p className="muted small">{p.status === "planning" ? "計画ができたら、計画の確認で直しを頼めます。" : "最終報告のあとに、続きや変更を頼めます。"}</p>
      )}
      {(p.status === "done" || p.status === "cancelled" || p.status === "failed") && manager && !p.planFor && (
        <ContinueBox project={p} managerName={manager.name} hasLeftover={current.some((t) => t.status !== "done")} />
      )}
      {projectAttention.length > 0 && (
        <div className="panel-section attention-bottom">
          <h3><Ic icon={MessageCircleQuestionMark} size={15} /> 対応が必要なこと（{projectAttention.length}）</h3>
          <AttentionList items={projectAttention} onOpenLog={onOpenLog} />
        </div>
      )}
    </section>
  );
}

/** 最終報告のあとに、同じプロジェクトで続きを頼む */
function ContinueBox({ project, managerName, hasLeftover }: { project: Project; managerName: string; hasLeftover: boolean }) {
  const { continueProject, dispatch, fullEmployeeIds: busyEmployeeIds } = useStore();
  const stopped = project.status === "cancelled" || project.status === "failed";
  const [text, setText] = useState("");
  const gitGone = !!project.git && project.git.status !== "ready";
  const busy = busyEmployeeIds.has(project.managerId);
  const submit = async () => {
    if (!text.trim()) return;
    await continueProject(project.id, text);
    setText("");
  };
  return (
    <div className="panel-section continue-box">
      <h3><Ic icon={Send} size={14} /> 続きを頼む</h3>
      {gitGone ? (
        <div className="hint">このプロジェクトの作業フォルダは片付けてあるため、続きは新しいプロジェクトとして頼んでください。</div>
      ) : (
        <>
          <div className="hint">
            {stopped
              ? `${managerName} さんが、終わったタスクと、途中で止まったタスク（見送りにします）を見て、追加の指示に合わせて続きを計画し直します（同じプロジェクト${project.git ? "・同じブランチ" : ""}のまま進めます）。`
              : `${managerName} さんが、これまでの最終報告と終わったタスクを見て、続きのタスクを計画します（同じプロジェクト${project.git ? "・同じブランチ" : ""}のまま進めます）。`}
          </div>
          {project.status === "cancelled" && (
            <div className="row">
              <button className="btn" onClick={() => dispatch({ type: "resumeProject", id: project.id })}>
                <Ic icon={Play} size={12} /> 中断したところから再開
              </button>
              <span className="hint">{hasLeftover ? "止めたときの計画の続きから、そのまま動かします。" : "計画から立て直します。"}</span>
            </div>
          )}
          <div className="row">
            {project.report && <button
              type="button"
              className="template-chip"
              onClick={() => setText("最終報告で提案された「次にやるとよいこと」を、そのまま進めてください。")}
              title="最終報告に書かれた次のアクションを進める指示を入れます"
            >
              <Ic icon={WandSparkles} size={13} /> 最終報告の提案をそのまま頼む
            </button>}
          </div>
          <ExpandableTextarea
            minRows={6}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={`${managerName} さんへの追加の指示（例: 提案のうち 1 と 2 だけ進めて / テストも足して）`}
            onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void submit(); }}
          />
          <div className="row">
            <button className="btn primary" onClick={submit} disabled={!text.trim()}>
              {managerName} さんに頼む <Ic icon={Send} size={13} />
            </button>
            {busy && <span className="hint">{managerName} さんは今、別の仕事中です。手が空いたら計画を始めます。</span>}
          </div>
        </>
      )}
    </div>
  );
}

export default function ProjectsView({ onOpenLog, focusId, onFocus }: { onOpenLog: (runId: string) => void; focusId: string | null; onFocus: (id: string | null) => void }) {
  const { state } = useStore();
  const [asking, setAsking] = useState(false);
  const { projects, employees, tasks } = state.data;
  const managers = employees.filter((e) => e.kind === "manager");
  const list = [...projects].sort((a, b) => b.createdAt - a.createdAt);
  const sel = list.find((p) => p.id === focusId) ?? list[0];
  const attnCount = new Map<string, number>();
  for (const a of pendingAttention(state.data)) if (a.run.projectId) attnCount.set(a.run.projectId, (attnCount.get(a.run.projectId) ?? 0) + 1);

  return (
    <div className="page logs-page">
      <header className="page-head">
        <h1>プロジェクト</h1>
        <button className="btn primary" onClick={() => setAsking(true)} disabled={managers.length === 0}><Ic icon={Plus} /> マネージャーに頼む</button>
      </header>
      {managers.length === 0 ? (
        <div className="empty">
          マネージャーがいません。社員の採用で種類を「マネージャー」にすると、目標を伝えるだけで、社員にタスクを割り振って進めてもらえます。
        </div>
      ) : list.length === 0 ? (
        <div className="empty">まだプロジェクトがありません。「マネージャーに頼む」から目標を伝えましょう。</div>
      ) : (
        <div className="logs-layout">
          <ul className="run-list">
            {list.map((p) => {
              const m = employees.find((e) => e.id === p.managerId);
              const ts = tasks.filter((t) => t.projectId === p.id && !t.superseded);
              return (
                <li key={p.id} className={`run-row ${sel?.id === p.id ? "selected" : ""}`} onClick={() => onFocus(p.id)}>
                  {m ? <Avatar employee={m} size={28} /> : <span className="avatar-gone">?</span>}
                  <div className="run-row-main">
                    <div className="run-row-title">{p.title}</div>
                    <div className="muted small">
                      {m?.name ?? "（退職）"}{m?.departmentId ? `（${state.data.departments.find((d) => d.id === m.departmentId)?.name ?? ""}）` : ""} ・ {ts.length ? `${ts.filter((t) => t.status === "done").length}/${ts.length} 件` : fmtTime(p.createdAt)}
                    </div>
                  </div>
                  {attnCount.get(p.id) ? <span className="tag mono" title="答えていない質問・許可されずに止まった操作">要対応 {attnCount.get(p.id)}</span> : null}
                  <span className={`tag ${STATUS_TAG[p.status]}`}>{PROJECT_STATUS[p.status]}</span>
                  {p.git && <span className="tag mono" title={p.git.branch}><Ic icon={GitBranch} size={11} /></span>}
                </li>
              );
            })}
          </ul>
          {sel && <ProjectDetail project={sel} onOpenLog={onOpenLog} onOpenProject={onFocus} />}
        </div>
      )}
      {asking && <RequestForm onClose={() => setAsking(false)} onCreated={onFocus} />}
    </div>
  );
}

/** 部署間の連携: 引き継ぎ元・引き継ぎ先と、まだ引き継いでいないなら引き継ぎ先の編集 */
function RelaySection({ project: p, onOpenProject }: { project: Project; onOpenProject: (id: string) => void }) {
  const { state, dispatch } = useStore();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<RelayStep[]>(p.relay ?? []);
  const { data } = state;
  const from = p.relayFrom ? data.projects.find((x) => x.id === p.relayFrom) : undefined;
  const to = p.relayedTo ? data.projects.find((x) => x.id === p.relayedTo) : undefined;
  const steps = p.relay ?? [];
  const canEdit = !p.relayedTo && p.status !== "cancelled";
  const person = (id: string) => {
    const e = data.employees.find((x) => x.id === id);
    return e ? <span className="task-assignee"><Avatar employee={e} size={18} />{e.name}（{deptNameOf(data, e.id)}）</span> : <span className="muted">いないマネージャー</span>;
  };
  // 定期タスクの計画の確認だけのプロジェクトは、引き継がない
  if (p.planFor) return null;
  if (!from && !to && !steps.length && !canEdit) return null;
  if (!from && !to && !steps.length && !editing)
    return (
      <div className="relay-chain">
        <button className="btn small" style={{ alignSelf: "flex-start" }} onClick={() => { setDraft([]); setEditing(true); }}>
          <Ic icon={ArrowRightLeft} size={12} /> 終わったら、ほかの部署に引き継ぐ（部署間の連携）
        </button>
      </div>
    );
  return (
    <div className="panel-section relay-chain">
      <h3><Ic icon={ArrowRightLeft} size={15} /> 部署間の連携</h3>
      {from && (
        <div className="relay-link">
          <span className="muted small">引き継ぎ元:</span> {person(from.managerId)}
          <button className="link-btn" onClick={() => onOpenProject(from.id)}>「{from.title}」</button>
        </div>
      )}
      {to && (
        <div className="relay-link">
          <span className="muted small">引き継ぎ先:</span> {person(to.managerId)}
          <button className="link-btn" onClick={() => onOpenProject(to.id)}>「{to.title}」</button>
          <span className={`tag ${to.status === "done" ? "success" : to.status === "failed" ? "error" : "running"}`}>{PROJECT_STATUS[to.status]}</span>
        </div>
      )}
      {!editing && !p.relayedTo && steps.map((st, i) => (
        <div key={i} className="relay-link">
          <span className="muted small">{i === 0 ? "終わったら" : `${i} 段目が終わったら`}:</span> {person(st.managerId)}
          <span className="muted small">に「{titleFrom(st.goal, 40)}」を頼む</span>
        </div>
      ))}
      {editing ? (
        <>
          <RelayEditor steps={draft} onChange={setDraft} fromManagerId={p.managerId} />
          <div className="row">
            <button className="btn small" onClick={() => setEditing(false)}>やめる</button>
            <button
              className="btn small primary"
              disabled={!relayValid(draft)}
              onClick={() => {
                dispatch({ type: "upsertProject", project: { ...p, relay: draft.length ? draft : undefined, updatedAt: Date.now() } });
                setEditing(false);
              }}
            >
              引き継ぎを保存
            </button>
          </div>
        </>
      ) : (
        canEdit && (
          <button className="btn small" style={{ alignSelf: "flex-start" }} onClick={() => { setDraft(steps); setEditing(true); }}>
            引き継ぎ先を{steps.length ? "変える" : "決める"}
          </button>
        )
      )}
      {p.status === "done" && !p.relayedTo && steps.length > 0 && <span className="muted small">まもなく引き継ぎます…</span>}
    </div>
  );
}

/** 進めている途中のプロジェクトに、変更を伝える */
function ChangeBox({ project: p, managerName }: { project: Project; managerName: string }) {
  const { state, changeProject } = useStore();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [stop, setStop] = useState(false);
  const tasks = state.data.tasks.filter((t) => t.projectId === p.id && !t.superseded);
  const running = tasks.filter((t) => t.status === "running");
  const waiting = tasks.filter((t) => t.status === "todo" || t.status === "failed");
  if (!open)
    return (
      <div className="change-box closed">
        <button className="btn" onClick={() => setOpen(true)}><Ic icon={PenLine} size={13} /> 途中で変更を伝える</button>
        <span className="muted small">進め方や中身を変えたいときに、{managerName} さんに伝えて残りの作業を計画し直してもらえます。</span>
      </div>
    );
  const send = async () => {
    await changeProject(p.id, text, stop);
    setOpen(false);
    setText("");
  };
  return (
    <div className="panel-section change-box">
      <h3><Ic icon={PenLine} size={15} /> 途中で変更を伝える</h3>
      <ExpandableTextarea
        minRows={4}
        value={text}
        autoFocus
        onChange={(e) => setText(e.target.value)}
        placeholder={"例: ログインは Google アカウントでもできるようにしてほしい。メールでのログインはいらない。\n例: デザインは白黒に変えて。テストは最後にまとめて 1 回でいい。"}
      />
      <ul className="change-effects">
        <li>終わったタスクはそのまま残し、{managerName} さんが、変更に合わせて残りの作業を計画し直します（計画は{p.autoApprove ? "確認せずにすぐ始めます" : "確認してから始めます"}）。</li>
        {waiting.length > 0 && <li>まだ始めていないタスク（{waiting.map((t) => t.title).join("、")}）は見送り、必要なら新しい計画に入れ直します。</li>}
      </ul>
      {running.length > 0 && (
        <label className="switch">
          <input type="checkbox" checked={stop} onChange={(e) => setStop(e.target.checked)} />
          <span>
            作業中のタスク（{running.map((t) => t.title).join("、")}）も止める
            <span className="muted small">　— オフなら、作業中のタスクは終わるまで続けます</span>
          </span>
        </label>
      )}
      <div className="row">
        <button className="btn primary" onClick={send} disabled={!text.trim()}>
          {managerName} さんに伝えて計画し直してもらう <Ic icon={Send} size={12} />
        </button>
        <button className="btn" onClick={() => setOpen(false)}>やめる</button>
      </div>
    </div>
  );
}
