import { useRef, useState } from "react";
import { useWorkspaceRoot } from "../useWorkspaceRoot";
import { employeeDir } from "../workspace";
import TemplatePicker from "./TemplatePicker";
import { Crown, Ic, UserCog } from "../icons";
import { AGENT_IDS, AGENTS } from "../agents";
import { PRESET_AVATARS, imageFileToAvatar } from "../avatars";
import { backend } from "../backend";
import { AVATAR_PRESET_COUNT } from "../data";
import { freeFace, sameNameEmployee, usedFaces } from "../faces";
import { newId, useStore } from "../store";
import type { AgentId, Employee, EmployeeKind, PermissionMode } from "../types";
import { notify } from "../ui";
import Avatar, { AVATAR_COLORS } from "./Avatar";
import Modal from "./Modal";

import { PERMISSION_LABELS } from "../permissions";

const ROLE_PRESETS: { role: string; instructions: string }[] = [
  { role: "エンジニア", instructions: "コードを読み、必要な変更をして、テストやビルドで確かめてから報告する。" },
  { role: "レビュアー", instructions: "変更点を読み、バグ・読みにくい所・足りないテストを指摘する。ファイルは変えない。" },
  { role: "ライター", instructions: "読み手に合わせて、短く分かりやすい文章を書く。" },
  { role: "リサーチャー", instructions: "調べた内容を、出典つきで要点だけまとめる。" },
];

/** 新しい社員の下書き。顔写真は、まだだれも使っていないものにする */
export function blankEmployee(count: number, agent: AgentId = "claude", kind: EmployeeKind = "member", employees: Employee[] = []): Employee {
  const face = freeFace(usedFaces(employees), count % AVATAR_PRESET_COUNT) ?? count % AVATAR_PRESET_COUNT;
  return {
    id: newId(),
    kind,
    name: "",
    role: kind === "hr" ? "人事" : kind === "manager" ? "マネージャー" : "",
    instructions: kind === "hr" ? "チームに足りない役割を見極め、仕事に合う人を具体的に提案する。" : "",
    agent,
    model: "",
    workdir: "",
    permissionMode: "acceptEdits",
    allowedTools: "",
    avatar: `preset:${face}`,
    color: AVATAR_COLORS[count % AVATAR_COLORS.length],
    createdAt: Date.now(),
  };
}

export default function EmployeeForm({ initial, onClose }: { initial: Employee; onClose: () => void }) {
  const { state, dispatch } = useStore();
  const agents = state.data.settings.agents;
  const [e, setE] = useState<Employee>(() => {
    // エージェントが使えなくなっていたら、使える最初のエージェントにしておく
    const agent = agents[initial.agent]?.enabled ? initial.agent : AGENT_IDS.find((id) => agents[id].enabled) ?? initial.agent;
    if (state.data.employees.some((x) => x.id === initial.id)) return { ...initial, agent };
    // 新しい社員は、設定で決めた権限にしておく
    return { ...initial, agent, permissionMode: state.data.settings.defaultPermissionMode ?? initial.permissionMode };
  });
  const file = useRef<HTMLInputElement>(null);
  const isNew = !state.data.employees.some((x) => x.id === initial.id);
  const root = useWorkspaceRoot();
  const set = <K extends keyof Employee>(k: K, v: Employee[K]) => setE((p) => ({ ...p, [k]: v }));
  const agentDefaultModel = agents[e.agent]?.model;

  // 名前と顔写真は、ほかの社員と重ならないようにする
  const others = state.data.employees.filter((x) => x.id !== e.id);
  const dupName = sameNameEmployee(others, e.name);
  const usedByOthers = usedFaces(others);
  const faceIdx = /^preset:(\d+)$/.exec(e.avatar)?.[1];
  const faceOwner = faceIdx !== undefined ? usedByOthers.get(Number(faceIdx)) : undefined;
  const allFacesUsed = PRESET_AVATARS.every((_, i) => usedByOthers.has(i));
  const problem = !e.name.trim() ? "名前を入れてください" : dupName ? `「${dupName.name}」さんがすでにいます。別の名前にしてください` : faceOwner ? `この顔写真は ${faceOwner} さんが使っています。別の顔写真を選んでください` : "";

  const save = () => {
    if (problem) return;
    dispatch({ type: "upsertEmployee", employee: { ...e, name: e.name.trim() } });
    onClose();
  };

  const upload = async (f: File | undefined) => {
    if (!f) return;
    try {
      set("avatar", await imageFileToAvatar(f));
    } catch (err) {
      void notify(String(err instanceof Error ? err.message : err));
    }
  };

  return (
    <Modal title={isNew ? (e.kind === "manager" ? "マネージャーを採用する" : e.kind === "hr" ? "人事を採用する" : "社員を採用する") : `${initial.name} さんを編集`} onClose={onClose} wide>
      <div className="form-grid">
        <div className="form-avatar">
          <Avatar employee={e} size={112} />
          <button className="btn small" onClick={() => file.current?.click()}>画像を変える…</button>
          <input ref={file} type="file" accept="image/*" hidden onChange={(ev) => { void upload(ev.target.files?.[0]); ev.target.value = ""; }} />
          <div className="preset-faces">
            {PRESET_AVATARS.map((_, i) => {
              const v = `preset:${i}`;
              const owner = usedByOthers.get(i);
              return (
                <button
                  key={v}
                  className={`face-btn ${e.avatar === v ? "selected" : ""} ${owner ? "used" : ""}`}
                  onClick={() => set("avatar", v)}
                  disabled={!!owner}
                  title={owner ? `${owner} さんが使っています` : undefined}
                  aria-label={owner ? `顔写真 ${i + 1}（${owner} さんが使用中）` : `顔写真 ${i + 1}`}
                >
                  <Avatar employee={{ ...e, avatar: v }} size={34} />
                </button>
              );
            })}
          </div>
          {allFacesUsed && <p className="hint">用意した顔写真はすべて使われています。「画像を変える…」から自分の画像を選んでください。</p>}
          <div className="color-row" title="アイコンの枠の色">
            {AVATAR_COLORS.map((c) => (
              <button key={c} className={`color-dot ${e.color === c ? "selected" : ""}`} style={{ background: c }} onClick={() => set("color", c)} aria-label={`色 ${c}`} />
            ))}
          </div>
        </div>
        <div className="form-fields">
          <div className="kind-row">
            <button className={`kind-btn ${e.kind === "member" ? "active" : ""}`} onClick={() => set("kind", "member")}>
              <b>社員</b>
              <span>タスクを受けて作業する</span>
            </button>
            <button className={`kind-btn ${e.kind === "manager" ? "active" : ""}`} onClick={() => setE((x) => ({ ...x, kind: "manager", role: x.role || "マネージャー" }))}>
              <b><Ic icon={Crown} /> マネージャー</b>
              <span>目標をタスクに分けて社員に割り振る</span>
            </button>
            <button
              className={`kind-btn ${e.kind === "hr" ? "active" : ""}`}
              onClick={() => setE((x) => ({ ...x, kind: "hr", role: x.role || "人事", instructions: x.instructions || "チームに足りない役割を見極め、仕事に合う人を具体的に提案する。" }))}
            >
              <b><Ic icon={UserCog} /> 人事</b>
              <span>ほしい人を伝えると、合う社員の候補を出す</span>
            </button>
          </div>
          <label>
            <span>名前 <span className="req">必須</span></span>
            <input value={e.name} onChange={(ev) => set("name", ev.target.value)} placeholder="例: 佐藤" autoFocus aria-invalid={!!dupName} className={dupName ? "invalid" : ""} />
            {dupName && <span className="field-error">「{dupName.name}」さんがすでにいます。同じ名前の社員は登録できません</span>}
          </label>
          <label>
            部署
            <select value={e.departmentId ?? ""} onChange={(ev) => set("departmentId", ev.target.value || undefined)}>
              <option value="">未所属</option>
              {[...state.data.departments].sort((a, b) => a.order - b.order).map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
            {e.kind !== "member" && e.departmentId && <span className="muted small">部署に入ったマネージャー・人事は、専用の机ではなく部署の島に座ります。</span>}
          </label>
          <label>
            役割
            <input value={e.role} onChange={(ev) => set("role", ev.target.value)} placeholder="例: フロントエンドエンジニア" />
          </label>
          <TemplatePicker
            hint="押すと「役割」と「いつも守ること」に入ります（あとで直せます）"
            items={ROLE_PRESETS.map((p) => ({
              key: p.role,
              label: p.role,
              title: `役割: ${p.role}\nいつも守ること: ${p.instructions}`,
              onPick: () => setE((x) => ({ ...x, role: p.role, instructions: p.instructions })),
            }))}
          />
          <label>
            いつも守ること（指示）
            <textarea rows={3} value={e.instructions} onChange={(ev) => set("instructions", ev.target.value)} placeholder="毎回のタスクの前に渡す指示" />
          </label>
          <label>
            <span>作業フォルダ <span className="muted small" style={{ fontWeight: 400 }}>（空なら自動）</span></span>
            <div className="input-row">
              <input
                value={e.workdir}
                onChange={(ev) => set("workdir", ev.target.value)}
                placeholder={`自動: ${employeeDir(root, { ...e, workdir: "" })}`}
                title="空なら、設定の「作業フォルダの置き場所」の下に自動で作ります。特定のフォルダで働かせたいときだけ指定します"
              />
              <button className="btn" onClick={async () => { const p = await backend.pickFolder(); if (p) set("workdir", p); }}>
                選ぶ…
              </button>
            </div>
          </label>
          <div className="two-col">
            <label>
              使うエージェント
              <select value={e.agent} onChange={(ev) => set("agent", ev.target.value as AgentId)}>
                {AGENT_IDS.map((id) => (
                  <option key={id} value={id} disabled={!agents[id].enabled}>
                    {AGENTS[id].label}（{AGENTS[id].vendor}）{agents[id].enabled ? "" : " — 設定で使うにすると選べます"}
                  </option>
                ))}
              </select>
            </label>
            <label>
              モデル（変えたいときだけ）
              <input
                list="model-options"
                value={e.model}
                onChange={(ev) => set("model", ev.target.value)}
                placeholder={agentDefaultModel ? `空なら設定のモデル（${agentDefaultModel}）` : "空なら設定のモデル"}
              />
              <datalist id="model-options">
                {AGENTS[e.agent].modelHints.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </label>
          </div>
          <div className="two-col">
            <label>
              権限
              <select value={e.permissionMode} onChange={(ev) => set("permissionMode", ev.target.value as PermissionMode)}>
                {(Object.keys(PERMISSION_LABELS) as PermissionMode[]).map((k) => (
                  <option key={k} value={k}>{PERMISSION_LABELS[k]}</option>
                ))}
              </select>
            </label>
            {e.agent === "claude" && (
              <label>
                許可するツール（任意）
                <input value={e.allowedTools} onChange={(ev) => set("allowedTools", ev.target.value)} placeholder="例: Read, Edit, Bash(npm test:*)" />
              </label>
            )}
          </div>
          <p className="hint">
            {e.kind === "hr"
              ? "人事は、採用の相談のときは権限に関係なく「計画だけ（ファイルを変えない）」で動きます。作業フォルダは、採用の相談のときに読むフォルダです。"
              : e.kind === "manager"
              ? "マネージャーは、計画と最終報告のときは権限に関係なく「計画だけ（ファイルを変えない）」で動きます。プロジェクトでは、プロジェクトのフォルダで計画を立てます。"
              : "画面からは途中で許可を出せないため、「毎回確認」だと確認が要る操作で止まります。ふだんは「ファイルの編集は自動で許可」がおすすめです。"}
          </p>
        </div>
      </div>
      <div className="modal-actions">
        {problem && e.name.trim() && <span className="field-error modal-problem">{problem}</span>}
        <button className="btn" onClick={onClose}>やめる</button>
        <button className="btn primary" onClick={save} disabled={!!problem} title={problem || undefined}>
          {isNew ? "採用する" : "保存する"}
        </button>
      </div>
    </Modal>
  );
}
