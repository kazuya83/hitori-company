import { AGENTS } from "../agents";
import { deptIcon, Ic, UserRoundSearch } from "../icons";
import { useStore } from "../store";
import type { Employee } from "../types";
import { membersFor } from "../workflow";
import Avatar from "./Avatar";

/** 部署のラベル（アイコン＋名前）。部署がなければ「全社（部署なし）」 */
export function DeptLabel({ employee }: { employee: Pick<Employee, "departmentId"> }) {
  const { state } = useStore();
  const d = state.data.departments.find((x) => x.id === employee.departmentId);
  return (
    <span className="dept-label" style={{ ["--dc" as string]: d?.color ?? "#9aa4b2" }}>
      {d ? <Ic icon={deptIcon(d.icon)} size={12} /> : null}
      {d ? d.name : "全社（部署なし）"}
    </span>
  );
}

/** 顔写真つきのカードで人を選ぶ */
export default function PersonPicker({
  people,
  value,
  onChange,
  showReach,
  extra,
}: {
  people: Employee[];
  value: string;
  onChange: (id: string) => void;
  /** マネージャーのとき、割り振る相手の人数を出す */
  showReach?: boolean;
  /** 人の代わりに選べる特別なカード（例: 人事に雇ってもらう）。value が "" のとき選ばれている */
  extra?: { label: string; sub: string };
}) {
  const { state, busyEmployeeIds } = useStore();
  if (!people.length && !extra) return null;
  return (
    <div className="person-picker" role="radiogroup">
      {extra && (
        <button type="button" role="radio" aria-checked={value === ""} className={`person-option extra ${value === "" ? "selected" : ""}`} onClick={() => onChange("")}>
          <span className="person-extra-icon"><Ic icon={UserRoundSearch} size={20} /></span>
          <span className="person-text">
            <span className="person-name">{extra.label}</span>
            <span className="muted small">{extra.sub}</span>
          </span>
        </button>
      )}
      {people.map((p) => {
        const reach = showReach ? membersFor(p, state.data) : [];
        const dept = state.data.departments.find((d) => d.id === p.departmentId);
        const sameDept = !!dept && reach.every((m) => m.departmentId === dept.id) && reach.length > 0;
        return (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={value === p.id}
            className={`person-option ${value === p.id ? "selected" : ""}`}
            onClick={() => onChange(p.id)}
          >
            <Avatar employee={p} size={44} mood={busyEmployeeIds.has(p.id) ? "working" : undefined} />
            <span className="person-text">
              <span className="person-name">
                {p.name}
                {busyEmployeeIds.has(p.id) && <span className="tag running">作業中</span>}
              </span>
              <DeptLabel employee={p} />
              <span className="muted small">
                {AGENTS[p.agent].label}
                {showReach && ` ・ ${sameDept ? `${dept!.name}の社員` : "全社員"} ${reach.length} 人に割り振ります`}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
