// オフィスの上に出す「動いているプロジェクト」と、その進み具合
import { pendingAttention } from "../attention";
import { ArrowRightLeft, FolderKanban, Ic, MessageCircleQuestionMark } from "../icons";
import { useStore } from "../store";
import { ACTIVE_PROJECT_STATUSES, deptNameOf, projectProgress } from "../workflow";
import type { Project } from "../types";
import Avatar from "./Avatar";
import { PROJECT_STATUS } from "./ProjectsView";

/** タスクがまだないときの、今どの段階か（採用 → 計画 → 確認 → 実行 → 報告） */
const STEPS: { key: Project["status"]; label: string }[] = [
  { key: "staffing", label: "採用" },
  { key: "planning", label: "計画" },
  { key: "review", label: "確認" },
  { key: "running", label: "実行" },
  { key: "reporting", label: "報告" },
];

export default function OfficeProjects({ onOpenProject }: { onOpenProject: (id: string) => void }) {
  const { state } = useStore();
  const { data } = state;
  const projects = data.projects.filter((p) => ACTIVE_PROJECT_STATUSES.includes(p.status)).sort((a, b) => b.updatedAt - a.updatedAt);
  if (!projects.length) return null;
  const attention = pendingAttention(data);
  return (
    <section className="office-projects" aria-label="動いているプロジェクト">
      <div className="office-projects-head">
        <Ic icon={FolderKanban} size={14} /> 動いているプロジェクト <span className="muted small">{projects.length} 件</span>
      </div>
      <div className="office-projects-list">
        {projects.map((p) => {
          const manager = data.employees.find((e) => e.id === p.managerId);
          const pr = projectProgress(p, data);
          const asks = attention.filter((a) => a.run.projectId === p.id).length;
          const pct = (n: number) => (pr.total ? `${(n / pr.total) * 100}%` : "0%");
          // 「採用」は、人事に採用を頼むプロジェクトのときだけ出す
          const steps = STEPS.filter((s) => s.key !== "staffing" || p.autoHire || p.status === "staffing");
          const stepIdx = steps.findIndex((s) => s.key === p.status);
          return (
            <button key={p.id} className={`oproj ${p.status}`} onClick={() => onOpenProject(p.id)} title="プロジェクトを開く">
              <div className="oproj-top">
                {manager && <Avatar employee={manager} size={22} />}
                <span className="oproj-title">{p.title}</span>
                {asks > 0 && (
                  <span className="tag mono oproj-ask"><Ic icon={MessageCircleQuestionMark} size={11} /> 要対応 {asks}</span>
                )}
              </div>
              <div className="oproj-status">
                <span className={`tag ${p.status === "failed" ? "error" : p.status === "review" ? "review" : "running"}`}>{PROJECT_STATUS[p.status]}</span>
                {pr.total > 0 ? (
                  <span className="muted small">
                    {pr.done} / {pr.total} 件完了{pr.failed ? `・失敗 ${pr.failed}` : ""}
                  </span>
                ) : null}
              </div>
              {pr.total > 0 ? (
                <div className="oproj-bar" role="progressbar" aria-valuemin={0} aria-valuemax={pr.total} aria-valuenow={pr.done}>
                  <span className="seg done" style={{ width: pct(pr.done) }} />
                  <span className="seg running" style={{ width: pct(pr.running) }} />
                  <span className="seg failed" style={{ width: pct(pr.failed) }} />
                </div>
              ) : (
                // タスクができる前は、どの段階かを点で見せる
                <div className="oproj-steps">
                  {steps.map((s, i) => (
                    <span key={s.key} className={`step ${i < stepIdx ? "past" : i === stepIdx ? "now" : ""}`}>{s.label}</span>
                  ))}
                </div>
              )}
              {/* 部署間の連携（どこから来て、どこへ渡すか） */}
              {(p.relayFrom || (p.relay?.length && !p.relayedTo)) && (
                <div className="oproj-relay">
                  <Ic icon={ArrowRightLeft} size={11} />
                  {p.relayFrom && <span>{deptNameOf(data, data.projects.find((x) => x.id === p.relayFrom)?.managerId ?? "")}から</span>}
                  {p.relayFrom && p.relay?.length ? <span>・</span> : null}
                  {p.relay?.length && !p.relayedTo ? <span>終わったら {p.relay.map((r) => deptNameOf(data, r.managerId)).join(" → ")} へ</span> : null}
                </div>
              )}
              {pr.current.length > 0 && (
                <div className="oproj-current">
                  {pr.current.slice(0, 3).map((c, i) => {
                    const who = data.employees.find((e) => e.id === c.employeeId);
                    return (
                      <span key={i} className="oproj-task" title={`${who?.name ?? ""}: ${c.title}`}>
                        {who && <Avatar employee={who} size={16} mood="working" />}
                        <span>{c.title}</span>
                      </span>
                    );
                  })}
                  {pr.current.length > 3 && <span className="muted small">ほか {pr.current.length - 3} 件</span>}
                </div>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
}
