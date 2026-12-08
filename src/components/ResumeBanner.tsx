// 前回アプリが途中で閉じて中断した作業を知らせて、再開できるようにする
import { useStore } from "../store";
import { interruptedRuns } from "../resume";
import Avatar from "./Avatar";
import { Ic, Play, RefreshCw, X } from "../icons";
import type { Run } from "../types";

const KIND_LABEL: Record<Run["kind"], string> = { task: "タスク", plan: "計画", report: "最終報告", hire: "採用の相談" };

export function ResumeBanner() {
  const { state, dispatch, autoResumed, clearAutoResumed } = useStore();
  const runs = interruptedRuns(state.data);
  if (!runs.length) return autoResumed.length ? <AutoResumedNotice runs={autoResumed} onClose={clearAutoResumed} /> : null;
  const resume = (ids: string[]) => dispatch({ type: "resumeInterrupted", runIds: ids });
  const dismiss = (ids: string[]) => dispatch({ type: "dismissInterrupted", runIds: ids });
  return (
    <div className="resume-banner">
      <div className="resume-head">
        <Ic icon={RefreshCw} size={15} />
        <b>前回アプリが途中で閉じたため、{runs.length} 件の作業が中断しています</b>
        <span className="spacer" />
        <button className="btn primary small" onClick={() => resume(runs.map((r) => r.id))}>
          <Ic icon={Play} size={13} /> すべて再開
        </button>
        <button className="btn small" onClick={() => dismiss(runs.map((r) => r.id))} title="再開せずに、失敗のままにします（あとからタスクの画面でやり直せます）">
          このままにする
        </button>
      </div>
      <ul className="resume-list">
        {runs.map((r) => {
          const who = state.data.employees.find((e) => e.id === r.employeeId);
          const project = r.projectId ? state.data.projects.find((p) => p.id === r.projectId) : undefined;
          const cont = r.kind === "task" && !!r.sessionId && who?.agent === r.agent;
          return (
            <li key={r.id}>
              {who && <Avatar employee={who} size={20} />}
              <span className="resume-who">{who?.name ?? "（いない社員）"}</span>
              <span className="tag">{KIND_LABEL[r.kind]}</span>
              <span className="resume-title">{r.taskTitle}{project && r.kind === "task" ? <span className="muted small">（{project.title}）</span> : null}</span>
              <span className="muted small">{cont ? "続きから" : "最初から"}</span>
              <span className="spacer" />
              <button className="btn small" onClick={() => resume([r.id])}><Ic icon={Play} size={12} /> 再開</button>
              <button className="icon-btn" title="このままにする" onClick={() => dismiss([r.id])}><Ic icon={X} size={13} /></button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** 起動したときに自動で再開したことを知らせる */
function AutoResumedNotice({ runs, onClose }: { runs: Run[]; onClose: () => void }) {
  const { state } = useStore();
  return (
    <div className="resume-banner">
      <div className="resume-head">
        <Ic icon={RefreshCw} size={15} />
        <b>前回アプリが終了したときに中断していた {runs.length} 件の作業を、自動で再開しました</b>
        <span className="spacer" />
        <button className="icon-btn" title="閉じる" onClick={onClose}><Ic icon={X} size={14} /></button>
      </div>
      <ul className="resume-list">
        {runs.map((r) => {
          const who = state.data.employees.find((e) => e.id === r.employeeId);
          return (
            <li key={r.id}>
              {who && <Avatar employee={who} size={20} />}
              <span className="resume-who">{who?.name ?? ""}</span>
              <span className="tag">{KIND_LABEL[r.kind]}</span>
              <span className="resume-title">{r.taskTitle}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
