import { useEffect, useMemo, useRef, useState } from "react";
import { attentionByEmployee, attentionForPerson } from "../attention";
import { AttentionList } from "./RunAttention";
import ExpandableTextarea from "./ExpandableTextarea";
import { Building, CornerDownRight, Crown, Ic, MessageCircleQuestionMark, ShieldCheck, Minus, Play, Plus, Send, Square, Tag, UserCog, X } from "../icons";
import type { Script } from "../officeLife";
import { buildScript } from "../officeScripts";
import type { Page } from "../App";
import { useStore } from "../store";
import { activityOf } from "../streamParse";
import { dayKey, fmtNum, fmtTime, totalTokens } from "../stats";
import type { Employee, OfficeSettings, OfficeThemeId, Run } from "../types";
import { OFFICE_THEMES, THEME_IDS } from "../officeThemes";
import Avatar, { type AvatarMood } from "./Avatar";
import OfficeFloor from "./OfficeFloor";
import OfficeProjects from "./OfficeProjects";
import { AGENTS } from "../agents";
import EmployeeForm, { blankEmployee } from "./EmployeeForm";
import { blankTask } from "./TaskForm";
import { titleFrom } from "../titles";
import RunLog from "./RunLog";
import { STATUS_LABEL } from "./LogsView";
import { PROJECT_STATUS } from "./ProjectsView";

export default function OfficeView({ onOpenLog, onGo, onOpenProject }: { onOpenLog: (runId: string) => void; onGo: (p: Page) => void; onOpenProject: (id: string) => void }) {
  const { state, dispatch, busyEmployeeIds } = useStore();
  const office = state.data.settings.office;
  const setOffice = (patch: Partial<OfficeSettings>) => dispatch({ type: "settings", settings: { office: { ...office, ...patch } } });
  const { employees, tasks, runs } = state.data;
  const [selected, setSelected] = useState<string | null>(null);
  const [hiring, setHiring] = useState<Employee | null>(null);

  const today = dayKey(Date.now());
  const todayTokens = runs.filter((r) => dayKey(r.startedAt) === today).reduce((s, r) => s + totalTokens(r.usage), 0);
  const todo = tasks.filter((t) => t.status === "todo").length;

  const lastRunOf = useMemo(() => {
    const m = new Map<string, Run>();
    for (const r of runs) {
      const p = m.get(r.employeeId);
      if (!p || p.startedAt < r.startedAt) m.set(r.employeeId, r);
    }
    return m;
  }, [runs]);

  const selEmp = employees.find((e) => e.id === selected);

  // タスクが完了したら、報告・引き継ぎの台本を作る（オフィスを開いた後に終わったものだけ）
  const [scripts, setScripts] = useState<Script[]>([]);
  const prevStatus = useRef<Map<string, string> | null>(null);
  useEffect(() => {
    const prev = prevStatus.current;
    prevStatus.current = new Map(runs.map((r) => [r.id, r.status]));
    if (!prev) return;
    const fresh = runs.filter((r) => r.kind === "task" && r.status === "success" && prev.get(r.id) === "running");
    const made = fresh.map((r) => buildScript(r, state.data)).filter((x): x is Script => !!x);
    if (made.length) setScripts((s) => [...s, ...made].slice(-50));
  }, [runs, state.data]);

  // 仕事がなくなった時刻（しばらくすると休憩スペースへ行く）
  const openedAt = useRef(Date.now());
  const idleSinceOf = (e: Employee) => {
    if (busyEmployeeIds.has(e.id)) return null;
    const ends = runs.filter((r) => r.employeeId === e.id && r.endedAt).map((r) => r.endedAt!);
    return Math.max(openedAt.current, e.createdAt, ...ends);
  };

  const attention = attentionByEmployee(state.data);
  const pinOf = (e: Employee) => {
    const run = lastRunOf.get(e.id);
    const working = busyEmployeeIds.has(e.id);
    const mood: AvatarMood = working ? "working" : run?.status === "error" ? "error" : "idle";
    const live = working && run ? activityOf(state.live[run.id] ?? []) : undefined;
    const activity = working && run
      ? run.kind === "plan" ? "計画を立てています…" : run.kind === "report" ? "最終報告を書いています…" : run.kind === "hire" ? "候補を探しています…" : live ?? "準備中…"
      : undefined;
    const attn = attention.get(e.id) ?? [];
    // 本人が出した質問・許可（マネージャーがまとめて聞いているものも）。顔に印を付けて、顔のクリックでも対応できるようにする
    const mine = attentionForPerson(state.data, e.id);
    const review =
      (e.kind === "manager" && state.data.projects.some((p) => p.managerId === e.id && p.status === "review")) ||
      (e.kind === "hr" && state.data.hireRequests.some((h) => h.hrId === e.id && h.status === "ready" && h.candidates.some((c) => !c.hiredId)));
    return {
      id: e.id,
      active: working,
      color: e.color,
      mood,
      busy: working,
      idleSince: idleSinceOf(e),
      // 質問・許可の答えを待っている人（本人・まとめて聞いているマネージャー）は、休憩に行かずに席で待つ
      stay: attn.length > 0 || mine.length > 0,
      node: (facing: "front" | "back") => (
        <button className={`pin ${mood} ${facing} ${e.kind !== "member" ? "manager" : ""} ${selected === e.id ? "selected" : ""}`} onClick={() => setSelected(e.id)}>
          {/* 対応が必要なこと（質問・許可）は、作業中の表示より先に出す。クリックするとパネルで対応できる */}
          {attn.some((a) => a.kind === "question") ? (
            <span className="pin-bubble ask"><Ic icon={MessageCircleQuestionMark} size={11} /> 質問があります{attn.length > 1 ? `（${attn.length}）` : ""}</span>
          ) : attn.length ? (
            <span className="pin-bubble ask"><Ic icon={ShieldCheck} size={11} /> 許可のお願い{attn.length > 1 ? `（${attn.length}）` : ""}</span>
          ) : activity ? (
            <span className="pin-bubble" title={activity}><span className="bubble-text">{activity}</span></span>
          ) : review ? (
            <span className="pin-bubble review">{e.kind === "hr" ? "候補がそろいました" : "計画を確認してください"}</span>
          ) : mood === "error" ? (
            <span className="pin-bubble error">困っています…</span>
          ) : null}
          <span className="pin-label">
            <span className="pin-name">{e.kind === "manager" ? <Ic icon={Crown} size={10} /> : e.kind === "hr" ? <Ic icon={UserCog} size={10} /> : null}{e.name}</span>
            <span className="pin-agent">{AGENTS[e.agent].label.replace(/ (CLI|Code)$/, "")}</span>
          </span>
          <span className="pin-head">
            {/* 奥を向いて座る人も、頭に顔写真を貼る */}
            <Avatar employee={e} mood={mood} size={30} />
            {mine.length > 0 && (
              <span className="pin-attn-dot" title={`対応が必要なことがあります（${mine.length}）。クリックすると対応できます`}>
                <Ic icon={mine.some((a) => a.kind === "question") ? MessageCircleQuestionMark : ShieldCheck} size={10} />
              </span>
            )}
          </span>
        </button>
      ),
    };
  };

  return (
    <div className="page office-page">
      <header className="page-head">
        <h1>オフィス</h1>
        <div className="office-stats">
          <div className="stat"><span>在籍</span><b>{employees.length}</b>人</div>
          <div className="stat"><span>作業中</span><b>{busyEmployeeIds.size}</b>人</div>
          <div className="stat clickable" onClick={() => onGo("tasks")}><span>未着手のタスク</span><b>{todo}</b>件</div>
          <div className="stat clickable" onClick={() => onGo("cost")}><span>今日のトークン</span><b>{fmtNum(todayTokens)}</b></div>
        </div>
      </header>
      <div className="office-tools">
        <label className="office-theme">
          <Ic icon={Building} /> 見た目
          <select value={office.theme} onChange={(ev) => setOffice({ theme: ev.target.value as OfficeThemeId })}>
            {THEME_IDS.map((id) => (
              <option key={id} value={id}>{OFFICE_THEMES[id].label} — {OFFICE_THEMES[id].description}</option>
            ))}
          </select>
        </label>
        <div className="seg" title="机の島（4 席）を足す・減らす。席が足りないときは自動で足します">
          <button onClick={() => setOffice({ extraIslands: Math.max(0, office.extraIslands - 1) })} disabled={office.extraIslands === 0}><Ic icon={Minus} size={13} /> 島を減らす</button>
          <button className="active" onClick={() => setOffice({ extraIslands: office.extraIslands + 1 })}><Ic icon={Plus} size={13} /> 島を増やす（オフィスを広げる）</button>
        </div>
        {office.extraIslands > 0 && <span className="muted small">島を {office.extraIslands} つ追加中</span>}
        <button className="btn" onClick={() => onGo("employees")}><Ic icon={Tag} size={13} /> 部署を管理</button>
      </div>

      <OfficeProjects onOpenProject={onOpenProject} />

      <div className="office-wrap">
        <OfficeFloor
          people={[...employees]
            // 専用の机（2 つ）は、マネージャーを先に
            .sort((a, b) => Number(b.kind === "manager") - Number(a.kind === "manager"))
            .map((e) => ({ ...pinOf(e), departmentId: e.departmentId, exec: e.kind !== "member" && !e.departmentId }))}
          zones={[...state.data.departments].sort((a, b) => a.order - b.order).map((d) => ({ key: d.id, label: d.name, icon: d.icon, color: d.color }))}
          office={state.data.settings.office}
          scripts={scripts}
          extra={
            <button className="pin pin-empty" onClick={() => setHiring(blankEmployee(employees.length, "claude", "member", employees))} title="社員を採用する">
              <span className="pin-plus"><Ic icon={Plus} size={16} /></span>
              <span className="pin-name">空席</span>
            </button>
          }
        />

        {selEmp && (
          <EmployeePanel employee={selEmp} onClose={() => setSelected(null)} onOpenLog={onOpenLog} onOpenProject={onOpenProject} onOpenHiring={() => onGo("hiring")} />
        )}
      </div>
      {hiring && <EmployeeForm initial={hiring} onClose={() => setHiring(null)} />}
    </div>
  );
}

function EmployeePanel({
  employee: e,
  onClose,
  onOpenLog,
  onOpenProject,
  onOpenHiring,
}: {
  employee: Employee;
  onClose: () => void;
  onOpenLog: (id: string) => void;
  onOpenProject: (id: string) => void;
  onOpenHiring: () => void;
}) {
  const { state, dispatch, runTask, cancelRun, startProject, askHR, busyEmployeeIds, fullEmployeeIds } = useStore();
  const [ask, setAsk] = useState("");
  const [autoApprove, setAutoApprove] = useState(false);
  const isManager = e.kind === "manager";
  const isHR = e.kind === "hr";
  const myProjects = state.data.projects.filter((p) => p.managerId === e.id).sort((a, b) => b.createdAt - a.createdAt);
  const memberCount = state.data.employees.filter((x) => x.kind === "member").length;
  const [editing, setEditing] = useState(false);
  const busy = busyEmployeeIds.has(e.id);
  const myRuns = state.data.runs.filter((r) => r.employeeId === e.id).sort((a, b) => b.startedAt - a.startedAt);
  const myAttention = attentionForPerson(state.data, e.id);
  // マネージャーがまとめて聞いているもの（本人の顔からも対応できる）
  const viaManager = [...new Set(myAttention.filter((a) => a.run.employeeId === e.id && !(attentionByEmployee(state.data).get(e.id) ?? []).includes(a)).map((a) => {
    const p = state.data.projects.find((x) => x.id === a.run.projectId);
    return state.data.employees.find((x) => x.id === p?.managerId)?.name ?? "";
  }))].filter(Boolean);
  const currentRuns = myRuns.filter((r) => r.status === "running");
  const current = currentRuns[0];
  const full = fullEmployeeIds.has(e.id);
  const waiting = state.data.tasks.filter((t) => t.assigneeId === e.id && t.status === "todo");

  // その場で頼む: タスクを作って、すぐ実行する（マネージャーには目標として渡す）
  const request = async () => {
    const text = ask.trim();
    if (!text) return;
    if (isHR) {
      const id = await askHR(e.id, text);
      if (id) {
        setAsk("");
        onOpenHiring();
      }
      return;
    }
    if (isManager) {
      const id = await startProject(e.id, text, autoApprove);
      if (id) {
        setAsk("");
        onOpenProject(id);
      }
      return;
    }
    const task = { ...blankTask(e.id), title: titleFrom(text) || "タスク", prompt: text };
    dispatch({ type: "upsertTask", task });
    setAsk("");
    setTimeout(() => void runTask(task.id), 0);
  };

  return (
    <aside className="emp-panel">
      <div className="emp-panel-head">
        <Avatar employee={e} size={56} mood={busy ? "working" : "idle"} />
        <div>
          <h2>{e.name}</h2>
          <div className="muted">{e.role || "役割なし"}</div>
          <div className="muted small">{AGENTS[e.agent].label}{e.model ? `（${e.model}）` : ""}</div>
        </div>
        <button className="icon-btn" onClick={onClose} aria-label="閉じる"><Ic icon={X} size={18} /></button>
      </div>
      <div className="emp-panel-actions">
        <button className="btn small" onClick={() => setEditing(true)}>編集</button>
      </div>

      {myAttention.length > 0 && (
        <div className="panel-section attention-section">
          <h3><Ic icon={MessageCircleQuestionMark} size={14} /> 対応が必要なこと（{myAttention.length}）</h3>
          {viaManager.length > 0 && (
            <p className="hint">マネージャーの {viaManager.join("・")} さんがまとめて聞いています。ここからも対応できます。</p>
          )}
          <AttentionList items={myAttention} onOpenLog={onOpenLog} />
        </div>
      )}

      {current && (
        <div className="panel-section">
          <h3>いま取り組んでいること{currentRuns.length > 1 ? `（${currentRuns.length} 件）` : ""}</h3>
          {currentRuns.map((c) => (
            <div key={c.id} className="current-task">
              <b>{c.taskTitle}</b>
              <div className="row">
                <button className="btn small" onClick={() => onOpenLog(c.id)}>ログを全部見る</button>
                <button className="btn small danger" onClick={() => cancelRun(c.id)}><Ic icon={Square} size={12} /> 止める</button>
              </div>
            </div>
          ))}
          <RunLog runId={current.id} compact />
        </div>
      )}
      {full ? (
        <div className="hint">同時に進められる数（{state.data.settings.maxConcurrentPerEmployee} 件）まで仕事が入っています。終わったら、次の仕事を頼めます。</div>
      ) : (
        <div className="panel-section">
          <h3>{isHR ? "採用の相談（どんな人がほしい？）" : isManager ? "目標を伝える（社員に割り振ってもらう）" : "仕事を頼む"}</h3>
          <ExpandableTextarea
            minRows={5}
            value={ask}
            onChange={(ev) => setAsk(ev.target.value)}
            placeholder={
              isHR
                ? `${e.name} さんに相談すること（例: note の記事を毎日書いてくれるライターと、それをチェックする編集者がほしい）`
                : isManager
                ? `${e.name} さんに伝える目標（例: パスワード再設定の機能を、画面・API・テストまで作ってレビューもしてほしい）`
                : `${e.name} さんに頼むこと（1 行目がタスク名になります）`
            }
            onKeyDown={(ev) => {
              if (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey)) void request();
            }}
          />
          {isManager && (
            <label className="switch small">
              <input type="checkbox" checked={autoApprove} onChange={(ev) => setAutoApprove(ev.target.checked)} />
              <span>計画ができたら、確認せずにすぐ始める</span>
            </label>
          )}
          <button className="btn primary" onClick={() => void request()} disabled={!ask.trim() || (isManager && memberCount === 0)}>
            {isHR ? "候補を出してもらう" : isManager ? "計画を立ててもらう" : "頼む"} <Ic icon={Send} size={13} />
          </button>
          {isManager && memberCount === 0 && <div className="hint">割り振る社員がいません。先に社員を採用してください。</div>}
          {waiting.length > 0 && (
            <>
              <h3>担当している未着手のタスク</h3>
              <ul className="mini-list">
                {waiting.map((t) => (
                  <li key={t.id}>
                    <span>{t.title}</span>
                    <button className="btn small primary" onClick={() => runTask(t.id)} aria-label="実行"><Ic icon={Play} size={12} /></button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}

      {isManager && myProjects.length > 0 && (
        <div className="panel-section">
          <h3>担当しているプロジェクト</h3>
          <ul className="mini-list">
            {myProjects.slice(0, 6).map((p) => (
              <li key={p.id} className="clickable" onClick={() => onOpenProject(p.id)}>
                <span>{p.title}</span>
                <span className={`tag ${p.status === "done" ? "success" : p.status === "failed" ? "error" : p.status === "review" ? "review" : "running"}`}>
                  {PROJECT_STATUS[p.status]}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="panel-section">
        <h3>最近の仕事</h3>
        {myRuns.length === 0 && <div className="muted">まだありません</div>}
        <ul className="mini-list">
          {myRuns.slice(0, 8).map((r) => (
            <li key={r.id} className="clickable" onClick={() => onOpenLog(r.id)}>
              <span>{r.followUp && <Ic icon={CornerDownRight} size={12} />}{r.taskTitle}</span>
              <span className="muted small">{fmtTime(r.startedAt)}</span>
              <span className={`tag ${r.status}`}>{STATUS_LABEL[r.status]}</span>
            </li>
          ))}
        </ul>
      </div>
      {editing && <EmployeeForm initial={e} onClose={() => setEditing(false)} />}
    </aside>
  );
}
