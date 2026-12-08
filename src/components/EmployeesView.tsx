import { useState } from "react";
import { useWorkspaceRoot } from "../useWorkspaceRoot";
import { employeeDir, MEMBERS_DIR, safeName } from "../workspace";
import { Bot, ChevronDown, GripVertical, ChevronUp, Crown, deptIcon, Folder, Ic, Plus, Tag, Trash, UserCog } from "../icons";
import { useStore } from "../store";
import { byEmployee, fmtNum, totalTokens } from "../stats";
import { AGENTS } from "../agents";
import type { Department, Employee } from "../types";
import { confirmAsk } from "../ui";
import Avatar from "./Avatar";
import EmployeeForm, { blankEmployee } from "./EmployeeForm";
import DepartmentForm, { blankDepartment } from "./DepartmentForm";

export default function EmployeesView() {
  const { state, dispatch, busyEmployeeIds } = useStore();
  const [editing, setEditing] = useState<Employee | null>(null);
  const { employees, tasks, runs } = state.data;
  const [editingDept, setEditingDept] = useState<Department | null>(null);
  const departments = [...state.data.departments].sort((a, b) => a.order - b.order);
  const groups = [
    ...departments.map((d) => ({ dept: d as Department | null, list: employees.filter((e) => e.departmentId === d.id) })),
    { dept: null, list: employees.filter((e) => !e.departmentId || !departments.some((d) => d.id === e.departmentId)) },
  ];
  const removeDept = async (d: Department) => {
    if (await confirmAsk(`「${d.name}」を削除しますか？（所属していた社員は未所属になります）`)) dispatch({ type: "deleteDepartment", id: d.id });
  };
  const stats = byEmployee(runs);
  const root = useWorkspaceRoot();

  // ドラッグ＆ドロップで部署を移す。
  // ブラウザ標準のドラッグはアプリの中（WebKit・WebView2）で効かないことがあるので、ポインタの動きを自分で追う
  const [dragId, setDragId] = useState<string | null>(null);
  const [overKey, setOverKey] = useState<string | null>(null);
  const [ghost, setGhost] = useState<{ x: number; y: number } | null>(null);
  const moveTo = (employeeId: string, deptId: string | null) => {
    const e = employees.find((x) => x.id === employeeId);
    if (!e || (e.departmentId ?? null) === deptId) return;
    dispatch({ type: "upsertEmployee", employee: { ...e, departmentId: deptId ?? undefined } });
  };
  const groupAt = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y)?.closest("[data-dept-key]") as HTMLElement | null;
    return el?.dataset.deptKey ?? null;
  };
  const startDrag = (ev: React.PointerEvent, employeeId: string) => {
    // ボタンなどを押したときは、ドラッグにしない
    if (ev.button !== 0 || (ev.target as HTMLElement).closest("button, a, input, select, textarea")) return;
    // 文字が選択されないように
    ev.preventDefault();
    const sx = ev.clientX;
    const sy = ev.clientY;
    let dragging = false;
    let over: string | null = null;
    const move = (e: PointerEvent) => {
      if (!dragging && Math.hypot(e.clientX - sx, e.clientY - sy) < 6) return;
      if (!dragging) {
        dragging = true;
        setDragId(employeeId);
        document.body.classList.add("is-dragging");
      }
      over = groupAt(e.clientX, e.clientY);
      setOverKey(over);
      setGhost({ x: e.clientX, y: e.clientY });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      document.body.classList.remove("is-dragging");
      if (dragging && over) moveTo(employeeId, over === "none" ? null : over);
      // 動かさずに離したら（クリック）、編集を開く
      if (!dragging) {
        const e = employees.find((x) => x.id === employeeId);
        if (e) setEditing(e);
      }
      setDragId(null);
      setOverKey(null);
      setGhost(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };
  const dragged = employees.find((e) => e.id === dragId);

  const remove = async (e: Employee) => {
    if (busyEmployeeIds.has(e.id)) return;
    if (await confirmAsk(`${e.name} さんを削除しますか？（担当していたタスクは「担当なし」になります。費用の履歴は残ります）`))
      dispatch({ type: "deleteEmployee", id: e.id });
  };

  return (
    <div className="page">
      <header className="page-head">
        <h1>社員</h1>
        <div className="head-tools">
          <button className="btn" onClick={() => setEditingDept(blankDepartment(departments.length))}><Ic icon={Tag} /> 部署を作る</button>
          <button className="btn primary" onClick={() => setEditing(blankEmployee(employees.length, "claude", "member", employees))}><Ic icon={Plus} /> 社員を採用する</button>
        </div>
      </header>
      {employees.length === 0 && departments.length === 0 ? (
        <div className="empty">まだ社員がいません。「社員を採用する」から、Claude Code で働く社員を登録しましょう。</div>
      ) : (
        <div className="dept-groups">
          {groups.map(({ dept, list }) => (dept || list.length || dragId ? (
          <section
            key={dept?.id ?? "none"}
            className={`dept-group ${dragId ? "droppable" : ""} ${overKey === (dept?.id ?? "none") ? "drag-over" : ""}`}
            style={{ ["--dc" as string]: dept?.color ?? "#9aa4b2" }}
            data-dept-key={dept?.id ?? "none"}
          >
            <div className="dept-head">
              <span className="dept-name">{dept && <Ic icon={deptIcon(dept.icon)} size={17} />}{dept ? dept.name : "未所属"}</span>
              <span className="muted small">{list.length} 人</span>
              {dept && (
                <div className="row">
                  <button className="btn small ghost" onClick={() => dispatch({ type: "moveDepartment", id: dept.id, delta: -1 })} disabled={dept.order === 0 || departments[0]?.id === dept.id} title="オフィスで前に並べる"><Ic icon={ChevronUp} /></button>
                  <button className="btn small ghost" onClick={() => dispatch({ type: "moveDepartment", id: dept.id, delta: 1 })} disabled={departments[departments.length - 1]?.id === dept.id} title="オフィスで後ろに並べる"><Ic icon={ChevronDown} /></button>
                  <button className="btn small" onClick={() => setEditingDept(dept)}>編集</button>
                  <button className="btn small ghost" onClick={() => removeDept(dept)} aria-label="部署を削除"><Ic icon={Trash} /></button>
                </div>
              )}
            </div>
            {list.length === 0 && (
              <div className="muted small dept-empty">{dragId ? "ここに落とすと、この部署に移ります" : "まだ誰もいません。社員のカードをここにドラッグすると、この部署に入ります。"}</div>
            )}
        <div className="emp-list">
          {list.map((e) => {
            const s = stats.get(e.id);
            const open = tasks.filter((t) => t.assigneeId === e.id && t.status !== "done").length;
            return (
              <div
                key={e.id}
                className={`emp-card ${dragId === e.id ? "dragging" : ""}`}
                onPointerDown={(ev) => startDrag(ev, e.id)}
                title="クリックで編集。ドラッグで別の部署に移せます"
              >
                <span className="drag-handle" aria-hidden><Ic icon={GripVertical} size={16} /></span>
                <Avatar employee={e} mood={busyEmployeeIds.has(e.id) ? "working" : "idle"} size={56} />
                <div className="emp-info">
                  <div className="emp-name">
                    {e.name}
                    {e.kind === "manager" && <span className="tag mono"><Ic icon={Crown} size={12} /> マネージャー</span>}
                    {e.kind === "hr" && <span className="tag mono"><Ic icon={UserCog} size={12} /> 人事</span>}
                    {busyEmployeeIds.has(e.id) && <span className="tag working">作業中</span>}
                  </div>
                  <div className="emp-role">{e.role || "役割なし"}</div>
                  <div className="emp-meta">
                    <span title={employeeDir(root, e)}><Ic icon={Folder} size={13} /> {e.workdir || `自動（${MEMBERS_DIR}/${safeName(e.name, e.id.slice(0, 8))}）`}</span>
                    <span><Ic icon={Bot} size={13} /> {AGENTS[e.agent].label}{e.model ? `（${e.model}）` : ""}</span>
                  </div>
                </div>
                <div className="emp-stats">
                  <div><b>{open}</b> 件の担当</div>
                  <div><b>{s?.runs ?? 0}</b> 回実行</div>
                  <div>{fmtNum(s ? totalTokens(s.usage) : 0)} トークン</div>

                </div>
                <div className="emp-actions">
                  <button className="btn" onClick={() => setEditing(e)}>編集</button>
                  <button className="btn danger" onClick={() => remove(e)} disabled={busyEmployeeIds.has(e.id)}>削除</button>
                </div>
              </div>
            );
          })}
        </div>
          </section>
          ) : null))}
        </div>
      )}
      {editing && <EmployeeForm initial={editing} onClose={() => setEditing(null)} />}
      {editingDept && <DepartmentForm initial={editingDept} onClose={() => setEditingDept(null)} />}
      {dragged && ghost && (
        <div className="drag-ghost" style={{ left: ghost.x, top: ghost.y }}>
          <Avatar employee={dragged} size={32} />
          <span>{dragged.name}</span>
        </div>
      )}
    </div>
  );
}
