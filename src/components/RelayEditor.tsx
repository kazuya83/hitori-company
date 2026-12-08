// 部署間の連携: 終わったら、次の部署のマネージャーへ引き継ぐ段を決める
import { ArrowRightLeft, Ic, Plus, X } from "../icons";
import { useStore } from "../store";
import type { RelayStep } from "../types";
import ExpandableTextarea from "./ExpandableTextarea";
import PersonPicker from "./PersonPicker";

export const blankRelayStep = (managerId: string): RelayStep => ({ managerId, goal: "", autoApprove: true, shareFolder: true });

/** 引き継ぎの段がそろっているか（マネージャーと頼むことがある） */
export const relayValid = (steps: RelayStep[]) => steps.every((s) => s.managerId && s.goal.trim());

export default function RelayEditor({
  steps,
  onChange,
  fromManagerId,
}: {
  steps: RelayStep[];
  onChange: (steps: RelayStep[]) => void;
  /** 最初に頼むマネージャー（引き継ぎ先の候補からは外す） */
  fromManagerId: string;
}) {
  const { state } = useStore();
  const managers = state.data.employees.filter((e) => e.kind === "manager");
  const set = (i: number, patch: Partial<RelayStep>) => onChange(steps.map((s, k) => (k === i ? { ...s, ...patch } : s)));
  // 前の段と別のマネージャーを最初に選んでおく
  const nextManager = () => {
    const prev = steps.length ? steps[steps.length - 1].managerId : fromManagerId;
    return managers.find((m) => m.id !== prev)?.id ?? "";
  };
  return (
    <div className="relay-editor">
      {steps.map((s, i) => (
        <div key={i} className="relay-step">
          <div className="relay-step-head">
            <Ic icon={ArrowRightLeft} size={14} />
            <b>{i + 1} 段目の引き継ぎ先</b>
            <span className="muted small">{i === 0 ? "このプロジェクトが終わったら" : `${i} 段目が終わったら`}</span>
            <button className="icon-btn" title="この引き継ぎをやめる" onClick={() => onChange(steps.filter((_, k) => k !== i))}>
              <Ic icon={X} size={14} />
            </button>
          </div>
          <PersonPicker people={managers.filter((m) => m.id !== (i === 0 ? fromManagerId : steps[i - 1].managerId))} value={s.managerId} onChange={(id) => set(i, { managerId: id })} showReach />
          <ExpandableTextarea
            minRows={3}
            value={s.goal}
            onChange={(e) => set(i, { goal: e.target.value })}
            placeholder="例: できたアプリを紹介する YouTube の動画を作って投稿してほしい（前の部署の最終報告と作ったものを、いっしょに渡します）"
          />
          <div className="relay-opts">
            <label className="switch small">
              <input type="checkbox" checked={s.shareFolder} onChange={(e) => set(i, { shareFolder: e.target.checked })} />
              <span>前の部署と同じ作業フォルダで作業する（作ったものをそのまま使えます）</span>
            </label>
            <label className="switch small">
              <input type="checkbox" checked={s.autoApprove} onChange={(e) => set(i, { autoApprove: e.target.checked })} />
              <span>計画ができたら、確認せずにすぐ始める</span>
            </label>
          </div>
        </div>
      ))}
      <button className="btn small" onClick={() => onChange([...steps, blankRelayStep(nextManager())])} disabled={managers.length < 2}>
        <Ic icon={Plus} size={12} /> {steps.length ? "さらに次の部署に引き継ぐ" : "終わったら、ほかの部署に引き継ぐ（部署間の連携）"}
      </button>
      {managers.length < 2 && <span className="muted small">引き継ぐには、ほかの部署のマネージャーが必要です。</span>}
    </div>
  );
}
