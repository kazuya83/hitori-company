import { useState } from "react";
import RepoSelect from "./RepoSelect";
import TemplatePicker from "./TemplatePicker";
import { newId, useStore } from "../store";
import type { Department } from "../types";
import { AVATAR_COLORS } from "./Avatar";
import Modal from "./Modal";
import { DEPT_ICONS, deptIcon, Ic } from "../icons";

/** 部署のひな形 */
const TEMPLATES = [
  { name: "システム開発部", icon: "code", color: "#3e6ae1" },
  { name: "Note投稿部", icon: "pen", color: "#22a06b" },
];

export function blankDepartment(order: number): Department {
  return { id: newId(), name: "", icon: "tag", color: AVATAR_COLORS[order % AVATAR_COLORS.length], order, createdAt: Date.now() };
}

export default function DepartmentForm({ initial, onClose }: { initial: Department; onClose: () => void }) {
  const { state, dispatch } = useStore();
  const [d, setD] = useState(initial);
  const isNew = !state.data.departments.some((x) => x.id === initial.id);
  const save = () => {
    if (!d.name.trim()) return;
    dispatch({ type: "upsertDepartment", department: { ...d, name: d.name.trim() } });
    onClose();
  };
  return (
    <Modal title={isNew ? "部署を作る" : "部署を編集"} onClose={onClose}>
      <div className="form-fields">
        {isNew && (
          <TemplatePicker
            hint="押すと、名前・アイコン・色が入ります（あとで直せます）"
            items={TEMPLATES.map((t) => ({ key: t.name, label: t.name, icon: deptIcon(t.icon), onPick: () => setD({ ...d, ...t }) }))}
          />
        )}
        <label>
          <span>部署の名前 <span className="req">必須</span></span>
          <input value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder="例: システム開発部" autoFocus />
        </label>
        <label>
          アイコン
          <div className="icon-row">
            {Object.entries(DEPT_ICONS).map(([key, v]) => (
              <button key={key} className={`icon-pick ${d.icon === key ? "active" : ""}`} onClick={() => setD({ ...d, icon: key })} title={v.label} aria-label={v.label}>
                <Ic icon={v.icon} size={17} />
              </button>
            ))}
          </div>
        </label>
        <label>
          色（オフィスの床の区画の色）
          <div className="color-row left">
            {AVATAR_COLORS.map((c) => (
              <button key={c} className={`color-dot ${d.color === c ? "selected" : ""}`} style={{ background: c }} onClick={() => setD({ ...d, color: c })} aria-label={`色 ${c}`} />
            ))}
          </div>
        </label>
        <label>
          いつも使うリポジトリ（任意）
          <RepoSelect value={d.repoId ?? ""} onChange={(id) => setD({ ...d, repoId: id || undefined })} noneLabel="決めない" />
          <span className="muted small">この部署のマネージャーに頼むとき、最初からこのリポジトリが選ばれます。</span>
        </label>
        <p className="hint">同じ部署の人は、オフィスで同じ机の島にまとまって座ります。部署に入ったマネージャーは、その部署の社員にタスクを割り振ります。</p>
      </div>
      <div className="modal-actions">
        <button className="btn" onClick={onClose}>やめる</button>
        <button className="btn primary" onClick={save} disabled={!d.name.trim()}>{isNew ? "作る" : "保存する"}</button>
      </div>
    </Modal>
  );
}
