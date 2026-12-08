import { useEffect, useRef, useState } from "react";
import { ChevronDown, deptIcon, Ic, Users } from "../icons";
import { useStore } from "../store";
import type { Employee } from "../types";
import Avatar from "./Avatar";
import { DeptLabel } from "./PersonPicker";

/** 人で絞り込む（顔写真・名前・部署を見ながら選ぶ） */
export default function PersonFilter({
  people,
  value,
  onChange,
  counts,
  noneLabel = "全員",
  warnWhenNone,
}: {
  people: Employee[];
  value: string;
  onChange: (id: string) => void;
  /** 人ごとの件数（出すとき） */
  counts?: Map<string, number>;
  /** 誰も選んでいないときの表示（絞り込みなら「全員」、担当を選ぶなら「担当なし」など） */
  noneLabel?: string;
  /** 誰も選んでいないときに、注意の色で出す */
  warnWhenNone?: boolean;
}) {
  const { state } = useStore();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const sel = people.find((p) => p.id === value);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const departments = [...state.data.departments].sort((a, b) => a.order - b.order);
  const groups = [
    ...departments.map((d) => ({ key: d.id, label: d.name, icon: deptIcon(d.icon), color: d.color, list: people.filter((p) => p.departmentId === d.id) })),
    { key: "none", label: "未所属", icon: Users, color: "#9aa4b2", list: people.filter((p) => !departments.some((d) => d.id === p.departmentId)) },
  ].filter((g) => g.list.length);
  const pick = (id: string) => {
    onChange(id);
    setOpen(false);
  };

  return (
    <div className="person-filter" ref={box}>
      <button type="button" className={`person-filter-btn ${warnWhenNone && !sel ? "warn" : ""}`} onClick={() => setOpen(!open)} aria-haspopup="listbox" aria-expanded={open}>
        {sel ? (
          <>
            <Avatar employee={sel} size={24} />
            <span className="pf-name">{sel.name}</span>
            <DeptLabel employee={sel} />
          </>
        ) : (
          <>
            <span className="pf-all"><Ic icon={Users} size={14} /></span>
            <span className="pf-name">{noneLabel}</span>
          </>
        )}
        <Ic icon={ChevronDown} size={14} className="pf-chevron" />
      </button>
      {open && (
        <div className="person-filter-pop" role="listbox">
          <button type="button" role="option" aria-selected={!value} className={`pf-row ${!value ? "selected" : ""}`} onClick={() => pick("")}>
            <span className="pf-all"><Ic icon={Users} size={16} /></span>
            <span className="pf-text"><b>{noneLabel}</b></span>
          </button>
          {groups.map((g) => (
            <div key={g.key} className="pf-group">
              <div className="pf-group-head" style={{ ["--dc" as string]: g.color }}>
                <Ic icon={g.icon} size={12} /> {g.label}
              </div>
              {g.list.map((p) => (
                <button key={p.id} type="button" role="option" aria-selected={value === p.id} className={`pf-row ${value === p.id ? "selected" : ""}`} onClick={() => pick(p.id)}>
                  <Avatar employee={p} size={32} />
                  <span className="pf-text">
                    <b>{p.name}</b>
                    <span className="muted small">{p.role || "役割なし"}</span>
                  </span>
                  {counts && <span className="pf-count">{counts.get(p.id) ?? 0}</span>}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
