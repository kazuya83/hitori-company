import { useState } from "react";
import ExpandableTextarea from "./ExpandableTextarea";
import { useWorkspaceRoot } from "../useWorkspaceRoot";
import { employeeDir } from "../workspace";
import { Bot, Check, ChevronDown, ChevronRight, Ic, Lightbulb, Send, Trash, UserCog, Warning } from "../icons";
import { AGENTS } from "../agents";
import { backend } from "../backend";
import { useStore } from "../store";
import { fmtTime } from "../stats";
import type { Candidate, HireRequest } from "../types";
import { confirmAsk } from "../ui";
import Avatar from "./Avatar";
import EmployeeForm, { blankEmployee } from "./EmployeeForm";
import RunLog from "./RunLog";
import PersonPicker from "./PersonPicker";

const MODE_LABEL: Record<string, string> = {
  acceptEdits: "ファイルの編集は自動で許可",
  plan: "計画だけ",
  default: "毎回確認",
  bypassPermissions: "すべて許可",
};

function CandidateCard({ req, c, index, defaultDir }: { req: HireRequest; c: Candidate; index: number; defaultDir: string }) {
  const { state, hireCandidate } = useStore();
  const [dir, setDir] = useState(defaultDir);
  const root = useWorkspaceRoot();
  const [dept, setDept] = useState("");
  const departments = [...state.data.departments].sort((a, b) => a.order - b.order);
  const [open, setOpen] = useState(false);
  const hired = c.hiredId ? state.data.employees.find((e) => e.id === c.hiredId) : undefined;
  return (
    <div className={`candidate ${c.hiredId ? "hired" : ""}`}>
      <div className="candidate-head">
        <Avatar employee={c} size={56} />
        <div>
          <div className="candidate-name">{c.name}</div>
          <div className="candidate-role">{c.role}</div>
          <div className="muted small"><Ic icon={Bot} size={12} /> {AGENTS[c.agent].label}{c.model ? `（${c.model}）` : ""} ・ {MODE_LABEL[c.permissionMode]}</div>
        </div>
      </div>
      {c.reason && <div className="candidate-reason"><Ic icon={Lightbulb} size={13} /> {c.reason}</div>}
      <button className="link-btn" onClick={() => setOpen(!open)}><Ic icon={open ? ChevronDown : ChevronRight} size={13} /> いつも守ること</button>
      {open && <div className="candidate-inst">{c.instructions || "（なし）"}</div>}
      {c.hiredId ? (
        <div className="ok-box"><Ic icon={Check} size={13} /> 採用しました{hired ? "" : "（その後、退職）"}</div>
      ) : (
        <>
          <div className="input-row">
            <input value={dir} onChange={(e) => setDir(e.target.value)} placeholder={`作業フォルダ（空なら自動: ${employeeDir(root, { id: "", name: c.name, workdir: "" })}）`} />
            <button className="btn" onClick={async () => { const p = await backend.pickFolder(); if (p) setDir(p); }}>選ぶ…</button>
          </div>
          {departments.length > 0 && (
            <select value={dept} onChange={(e) => setDept(e.target.value)} aria-label="部署">
              <option value="">部署: 未所属</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>部署: {d.name}</option>
              ))}
            </select>
          )}
          <button className="btn primary" onClick={() => hireCandidate(req.id, index, dir.trim(), dept || undefined)}>
            採用する
          </button>
        </>
      )}
    </div>
  );
}

export default function HiringView({ onOpenLog }: { onOpenLog: (id: string) => void }) {
  const { state, dispatch, askHR, fullEmployeeIds: busyEmployeeIds } = useStore();
  const hrs = state.data.employees.filter((e) => e.kind === "hr");
  const [hrId, setHrId] = useState(hrs[0]?.id ?? "");
  const [text, setText] = useState("");
  const [hiring, setHiring] = useState(false);
  const list = [...state.data.hireRequests].sort((a, b) => b.createdAt - a.createdAt);
  const hr = hrs.find((h) => h.id === hrId) ?? hrs[0];

  const submit = async () => {
    if (!hr || !text.trim()) return;
    if (await askHR(hr.id, text)) setText("");
  };

  return (
    <div className="page">
      <header className="page-head">
        <h1>人事・採用</h1>
      </header>
      {hrs.length === 0 ? (
        <div className="empty">
          人事がいません。人事を採用すると、「こんな仕事をしてくれる人がほしい」と相談するだけで、チームに合う社員の候補を出してもらえます。
          <div style={{ marginTop: 12 }}>
            <button className="btn primary" onClick={() => setHiring(true)}><Ic icon={UserCog} /> 人事を採用する</button>
          </div>
        </div>
      ) : (
        <section className="card form-fields hire-ask">
          <div className="field">
            <span className="field-label">相談する人事</span>
            <PersonPicker people={hrs} value={hr?.id ?? ""} onChange={setHrId} />
          </div>
          <ExpandableTextarea
            minRows={4}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={`${hr?.name ?? "人事"} さんに相談すること：どんな人がほしいですか？（例: note の記事を毎日書くライターと、記事をチェックする編集者がほしい）`}
            onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void submit(); }}
          />
          <div className="row">
            <button className="btn primary" onClick={submit} disabled={!text.trim() || !hr || busyEmployeeIds.has(hr.id)}>候補を出してもらう <Ic icon={Send} size={13} /></button>
            <span className="hint">
              {hr && busyEmployeeIds.has(hr.id)
                ? `${hr.name} さんは今、別の相談に対応中です。終わったら相談できます。`
                : `${hr?.name ?? "人事"} さんが、今のチームと使えるエージェントを見て、2〜3 人の候補を出します。`}
            </span>
          </div>
        </section>
      )}

      {list.map((req) => {
        const who = state.data.employees.find((e) => e.id === req.hrId);
        return (
          <section key={req.id} className="card hire-req">
            <div className="run-detail-head">
              <div>
                <div className="run-facts">
                  {who && <span className="task-assignee"><Avatar employee={who} size={20} />{who.name}</span>}
                  <span>{fmtTime(req.createdAt)}</span>
                  <span className={`tag ${req.status === "ready" ? "success" : req.status === "failed" ? "error" : "running"}`}>
                    {{ thinking: "候補を探しています…", ready: "候補がそろいました", failed: "失敗" }[req.status]}
                  </span>
                </div>
                <pre className="hire-text">{req.request}</pre>
              </div>
              <div className="row">
                {req.runId && <button className="btn small" onClick={() => onOpenLog(req.runId!)}>ログ</button>}
                {req.status !== "thinking" && (
                  <button className="btn small ghost" onClick={async () => { if (await confirmAsk("この相談を削除しますか？（採用した社員はそのままです）")) dispatch({ type: "deleteHireRequest", id: req.id }); }}>
                    <Ic icon={Trash} size={13} />
                  </button>
                )}
              </div>
            </div>
            {req.status === "thinking" && req.runId && <RunLog runId={req.runId} compact />}
            {req.status === "failed" && (
              <div className="row">
                <div className="task-error"><Ic icon={Warning} size={13} /> {req.error}</div>
                {who && <button className="btn small" disabled={busyEmployeeIds.has(who.id)} onClick={() => askHR(who.id, req.request)}>もう一度相談する</button>}
              </div>
            )}
            {req.status === "ready" && (
              <div className="candidates">
                {req.candidates.map((c, i) => (
                  <CandidateCard key={i} req={req} c={c} index={i} defaultDir="" />
                ))}
              </div>
            )}
          </section>
        );
      })}
      {hiring && <EmployeeForm initial={blankEmployee(state.data.employees.length, "claude", "hr", state.data.employees)} onClose={() => setHiring(false)} />}
    </div>
  );
}
