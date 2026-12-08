import { useState } from "react";
import RunAttention from "./RunAttention";
import ExpandableTextarea from "./ExpandableTextarea";
import { Bot, CornerDownRight, Ic, Send, Square, Trash, Warning } from "../icons";
import { useStore } from "../store";
import { fmtDuration, fmtNum, fmtTime, fmtUsd, totalTokens } from "../stats";
import type { Run } from "../types";
import { backend } from "../backend";
import { confirmAsk } from "../ui";
import { AGENTS } from "../agents";
import Avatar from "./Avatar";
import RunLog from "./RunLog";

export const STATUS_LABEL: Record<Run["status"], string> = {
  running: "実行中",
  success: "完了",
  error: "失敗",
  cancelled: "中止",
};

export default function LogsView({ focusRunId, onFocus }: { focusRunId: string | null; onFocus: (id: string | null) => void }) {
  const { state, dispatch, runTask, cancelRun, fullEmployeeIds: busyEmployeeIds } = useStore();
  const { runs, employees, tasks } = state.data;
  const [empFilter, setEmpFilter] = useState("");
  const [followUp, setFollowUp] = useState("");
  const list = [...runs].filter((r) => !empFilter || r.employeeId === empFilter).sort((a, b) => b.startedAt - a.startedAt);
  const sel = runs.find((r) => r.id === focusRunId) ?? list[0];
  const selEmp = sel && employees.find((e) => e.id === sel.employeeId);
  const selTask = sel && tasks.find((t) => t.id === sel.taskId);
  const canFollowUp =
    !!sel && !!selTask && selTask.lastRunId === sel.id && sel.status !== "running" && !!sel.sessionId && !!selEmp && !busyEmployeeIds.has(selEmp.id);

  const sendFollowUp = async () => {
    if (!sel || !followUp.trim()) return;
    await runTask(sel.taskId, followUp.trim());
    setFollowUp("");
    onFocus(null);
  };

  const remove = async (r: Run) => {
    if (r.status === "running") return;
    if (!(await confirmAsk("この実行の履歴とログを削除しますか？（費用の集計からも消えます）"))) return;
    await backend.deleteRunLogs([r.id]).catch(() => undefined);
    dispatch({ type: "deleteRuns", ids: [r.id] });
    onFocus(null);
  };

  return (
    <div className="page logs-page">
      <header className="page-head">
        <h1>ログ・履歴</h1>
        <select value={empFilter} onChange={(e) => setEmpFilter(e.target.value)} aria-label="社員で絞り込む">
          <option value="">全員</option>
          {employees.map((e) => (
            <option key={e.id} value={e.id}>{e.name}</option>
          ))}
        </select>
      </header>
      {list.length === 0 ? (
        <div className="empty">まだ実行の履歴がありません。タスクを実行すると、ここに残ります。</div>
      ) : (
        <div className="logs-layout">
          <ul className="run-list">
            {list.map((r) => {
              const emp = employees.find((e) => e.id === r.employeeId);
              return (
                <li key={r.id} className={`run-row ${sel?.id === r.id ? "selected" : ""}`} onClick={() => onFocus(r.id)}>
                  {emp ? <Avatar employee={emp} size={28} /> : <span className="avatar-gone">?</span>}
                  <div className="run-row-main">
                    <div className="run-row-title">{r.followUp && <Ic icon={CornerDownRight} size={12} />}{r.taskTitle}</div>
                    <div className="muted small">{emp?.name ?? "（退職した社員）"} ・ {fmtTime(r.startedAt)}</div>
                  </div>
                  <span className={`tag ${r.status}`}>{STATUS_LABEL[r.status]}</span>
                </li>
              );
            })}
          </ul>
          {sel && (
            <section className="run-detail">
              <div className="run-detail-head">
                <div>
                  <h2>{sel.taskTitle}</h2>
                  <div className="run-facts">
                    <span className={`tag ${sel.status}`}>{STATUS_LABEL[sel.status]}</span>
                    <span>{selEmp?.name ?? "（退職した社員）"}</span>
                    <span>{fmtTime(sel.startedAt)}</span>
                    {sel.endedAt && <span>{fmtDuration(sel.endedAt - sel.startedAt)}</span>}
                    <span><Ic icon={Bot} size={13} /> {AGENTS[sel.agent].label}{sel.model ? `（${sel.model}）` : ""}</span>
                    <span>{fmtNum(totalTokens(sel.usage))} トークン（出力 {fmtNum(sel.usage.output)}）</span>
                    {sel.costUsd > 0 && <span title="API の定価で計算した参考値。サブスクリプションでは請求されません">参考 {fmtUsd(sel.costUsd)}</span>}
                    {sel.numTurns !== undefined && <span>{sel.numTurns} ターン</span>}
                  </div>
                </div>
                <div className="run-detail-actions">
                  {sel.status === "running" ? (
                    <button className="btn danger" onClick={() => cancelRun(sel.id)}><Ic icon={Square} size={12} /> 止める</button>
                  ) : (
                    <button className="btn ghost" onClick={() => remove(sel)}><Ic icon={Trash} size={13} /> 削除</button>
                  )}
                </div>
              </div>
              {sel.errorMessage && sel.status !== "running" && <div className="task-error"><Ic icon={Warning} size={13} /> {sel.errorMessage}</div>}
              <RunAttention run={sel} />
              <RunLog runId={sel.id} />
              {canFollowUp && (
                <div className="followup">
                  <ExpandableTextarea
                    minRows={3}
                    value={followUp}
                    onChange={(e) => setFollowUp(e.target.value)}
                    placeholder={`${selEmp?.name} さんに、この続きで追加の指示を出す（同じ会話の続きで実行します）`}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void sendFollowUp();
                    }}
                  />
                  <button className="btn primary" onClick={sendFollowUp} disabled={!followUp.trim()}>送る <Ic icon={Send} size={13} /></button>
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
