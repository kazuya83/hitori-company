import { useState } from "react";
import { Ic, Play } from "../icons";
import { newId, useStore } from "../store";
import type { Task } from "../types";
import Modal from "./Modal";

export function blankTask(assigneeId: string | null = null): Task {
  const now = Date.now();
  return { id: newId(), title: "", prompt: "", assigneeId, status: "todo", createdAt: now, updatedAt: now, dependsOn: [], autoStart: false };
}

export default function TaskForm({ initial, onClose }: { initial: Task; onClose: () => void }) {
  const { state, dispatch, runTask, busyEmployeeIds, fullEmployeeIds } = useStore();
  const [t, setT] = useState<Task>(initial);
  const isNew = !state.data.tasks.some((x) => x.id === initial.id);
  const running = initial.status === "running";
  // 自分に依存しているタスクは「前のタスク」に選べない（順番が回らないように）
  const dependents = new Set<string>();
  const walk = (id: string) => state.data.tasks.forEach((x) => { if (x.dependsOn.includes(id) && !dependents.has(x.id)) { dependents.add(x.id); walk(x.id); } });
  walk(initial.id);
  const others = state.data.tasks.filter((x) => x.id !== initial.id && !dependents.has(x.id));

  const save = (andRun: boolean) => {
    if (!t.title.trim()) return;
    const task = { ...t, title: t.title.trim(), updatedAt: Date.now() };
    dispatch({ type: "upsertTask", task });
    onClose();
    // dispatch の反映を待ってから実行する
    if (andRun) setTimeout(() => void runTask(task.id), 0);
  };

  return (
    <Modal title={isNew ? "新しいタスク" : "タスクを編集"} onClose={onClose} wide>
      <div className="form-fields">
        <label>
          <span>タイトル <span className="req">必須</span></span>
          <input value={t.title} onChange={(e) => setT({ ...t, title: e.target.value })} placeholder="例: ログイン画面のバリデーションを直す" autoFocus />
        </label>
        <label>
          頼む内容（Claude Code へのプロンプト）
          <textarea rows={8} value={t.prompt} onChange={(e) => setT({ ...t, prompt: e.target.value })} placeholder="何を、どうしてほしいか。終わったと判断する条件も書くと確実です。" />
        </label>
        <label>
          担当
          <select value={t.assigneeId ?? ""} onChange={(e) => setT({ ...t, assigneeId: e.target.value || null })} disabled={running}>
            <option value="">担当なし</option>
            {state.data.employees.filter((e) => e.kind === "member").map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}（{e.role || "役割なし"}）{busyEmployeeIds.has(e.id) ? " — 作業中" : ""}
              </option>
            ))}
          </select>
        </label>
        <div className="deps">
          <span className="deps-label">前のタスク（完了したら結果を引き継いで始める）</span>
          {others.length === 0 && <span className="muted small">ほかのタスクがありません</span>}
          <div className="deps-list">
            {others.map((o) => (
              <label key={o.id} className="dep-item">
                <input
                  type="checkbox"
                  checked={t.dependsOn.includes(o.id)}
                  onChange={(e) => setT({ ...t, dependsOn: e.target.checked ? [...t.dependsOn, o.id] : t.dependsOn.filter((x) => x !== o.id) })}
                />
                <span>{o.title}</span>
                <span className={`tag ${o.status === "done" ? "success" : o.status === "failed" ? "error" : o.status === "running" ? "running" : ""}`}>
                  {{ todo: "未着手", running: "実行中", done: "完了", failed: "失敗" }[o.status]}
                </span>
              </label>
            ))}
          </div>
          <label className="switch">
            <input type="checkbox" checked={t.autoStart} onChange={(e) => setT({ ...t, autoStart: e.target.checked })} />
            <span>前のタスクが終わり、担当の手が空いたら自動で始める</span>
          </label>
        </div>
      </div>
      <div className="modal-actions">
        <button className="btn" onClick={onClose}>やめる</button>
        <button className="btn" onClick={() => save(false)} disabled={!t.title.trim()}>保存する</button>
        <button
          className="btn primary"
          onClick={() => save(true)}
          disabled={!t.title.trim() || !t.assigneeId || running || fullEmployeeIds.has(t.assigneeId)}
          title={!t.assigneeId ? "担当を決めると実行できます" : undefined}
        >
          保存して実行 <Ic icon={Play} size={12} />
        </button>
      </div>
    </Modal>
  );
}
