import { useState } from "react";
import { useStore } from "../store";
import { byDay, byEmployee, fmtNum, fmtUsd, totalTokens, type Bucket } from "../stats";
import Avatar from "./Avatar";
import { AGENT_IDS, AGENTS } from "../agents";

const RANGES = [7, 14, 30] as const;

export default function CostView() {
  const { state } = useStore();
  const { runs, employees } = state.data;
  const [days, setDays] = useState<(typeof RANGES)[number]>(14);
  const [metric, setMetric] = useState<"cost" | "tokens">("tokens");

  const since = new Date();
  since.setHours(0, 0, 0, 0);
  since.setDate(since.getDate() - (days - 1));
  const inRange = runs.filter((r) => r.startedAt >= since.getTime());
  const daily = byDay(inRange, days);
  const perEmp = byEmployee(inRange);
  const total = inRange.reduce((s, r) => s + r.costUsd, 0);
  const tokens = inRange.reduce((s, r) => s + totalTokens(r.usage), 0);
  const output = inRange.reduce((s, r) => s + r.usage.output, 0);
  const perAgent = new Map<string, number>();
  for (const r of inRange) perAgent.set(r.agent, (perAgent.get(r.agent) ?? 0) + totalTokens(r.usage));

  const val = (b: Bucket) => (metric === "cost" ? b.costUsd : totalTokens(b.usage));
  const fmt = (n: number) => (metric === "cost" ? fmtUsd(n) : fmtNum(n));
  const maxDay = Math.max(...daily.map(val), 0);
  const empRows = employees
    .map((e) => ({ e, b: perEmp.get(e.id) }))
    .concat(
      // 削除した社員の分も、合計が合うように残す
      [...perEmp.values()].filter((b) => !employees.some((e) => e.id === b.key)).map((b) => ({
        e: { id: b.key, name: "（退職した社員）", color: "#9aa4b2", avatar: "" } as unknown as (typeof employees)[number],
        b,
      })),
    )
    .sort((x, y) => (y.b ? val(y.b) : 0) - (x.b ? val(x.b) : 0));
  const maxEmp = Math.max(...empRows.map((r) => (r.b ? val(r.b) : 0)), 0);

  return (
    <div className="page">
      <header className="page-head">
        <h1>トークン・使用量</h1>
        <div className="head-tools">
          <div className="seg">
            {RANGES.map((d) => (
              <button key={d} className={days === d ? "active" : ""} onClick={() => setDays(d)}>{d}日</button>
            ))}
          </div>
          <div className="seg">
            <button className={metric === "tokens" ? "active" : ""} onClick={() => setMetric("tokens")}>トークン</button>
            <button className={metric === "cost" ? "active" : ""} onClick={() => setMetric("cost")}>参考費用</button>
          </div>
        </div>
      </header>

      <div className="tiles">
        <div className="tile"><span>トークン（{days}日）</span><b>{fmtNum(tokens)}</b><small>うち出力 {fmtNum(output)}</small></div>
        <div className="tile"><span>実行回数</span><b>{inRange.length}</b><small>成功 {inRange.filter((r) => r.status === "success").length}</small></div>
        <div className="tile"><span>1 回あたりのトークン</span><b>{fmtNum(inRange.length ? Math.round(tokens / inRange.length) : 0)}</b></div>
        <div className="tile"><span>参考費用（API 換算）</span><b>{fmtUsd(total)}</b><small>サブスク内なので請求はなし</small></div>
      </div>
      <div className="agent-usage">
        {AGENT_IDS.filter((id) => perAgent.has(id)).map((id) => (
          <span key={id} className="tag">{AGENTS[id].label}: {fmtNum(perAgent.get(id)!)} トークン</span>
        ))}
      </div>
      <p className="hint">
        エージェントは、ログインしているサブスクリプションの範囲で動きます。参考費用は Claude Code が出す「API の定価で計算した場合」の目安で、実際の請求ではありません（ほかのエージェントは出さないため 0 です）。
        トークンにはキャッシュの読み込みも含みます。
      </p>

      <section className="card">
        <h3>日ごとの{metric === "cost" ? "参考費用" : "トークン"}</h3>
        <div className="bars" role="img" aria-label={`日ごとの${metric === "cost" ? "参考費用" : "トークン"}`}>
          {daily.map((b) => {
            const v = val(b);
            const h = maxDay > 0 ? (v / maxDay) * 100 : 0;
            return (
              <div key={b.key} className="bar-col">
                <div className="bar-track">
                  <div className="bar" style={{ height: `${h}%` }} />
                  <div className="bar-tip">
                    <b>{b.key}</b>
                    <div>{fmt(v)}</div>
                    <div>{b.runs} 回</div>
                  </div>
                </div>
                <div className="bar-label">{b.key.slice(5).replace("-", "/")}</div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="card">
        <h3>社員ごと</h3>
        {empRows.length === 0 && <div className="muted">まだ社員がいません</div>}
        <table className="table">
          <thead>
            <tr>
              <th>社員</th>
              <th>エージェント</th>
              <th className="bar-th">{metric === "cost" ? "参考費用" : "トークン"}</th>
              <th className="num">実行</th>
              <th className="num">入力</th>
              <th className="num">出力</th>
              <th className="num">キャッシュ読込</th>
              <th className="num">キャッシュ作成</th>
              <th className="num">参考費用</th>
            </tr>
          </thead>
          <tbody>
            {empRows.map(({ e, b }) => {
              const v = b ? val(b) : 0;
              return (
                <tr key={e.id}>
                  <td><span className="task-assignee"><Avatar employee={e} size={22} />{e.name}</span></td>
                  <td className="muted small">{"agent" in e && e.agent ? AGENTS[e.agent].label : "—"}</td>
                  <td className="bar-td">
                    <div className="hbar-track" title={fmt(v)}>
                      <div className="hbar" style={{ width: `${maxEmp > 0 ? (v / maxEmp) * 100 : 0}%` }} />
                    </div>
                  </td>
                  <td className="num">{b?.runs ?? 0}</td>
                  <td className="num">{fmtNum(b?.usage.input ?? 0)}</td>
                  <td className="num">{fmtNum(b?.usage.output ?? 0)}</td>
                  <td className="num">{fmtNum(b?.usage.cacheRead ?? 0)}</td>
                  <td className="num">{fmtNum(b?.usage.cacheWrite ?? 0)}</td>
                  <td className="num">{fmtUsd(b?.costUsd ?? 0)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </div>
  );
}
