import { useEffect, useRef, useState } from "react";
import { withoutQuestions } from "../questions";
import Markdown from "./Markdown";
import { Folder, Ic } from "../icons";
import { backend } from "../backend";
import { appendItems, parseLine, type LogItem } from "../streamParse";
import { useStore } from "../store";

const KIND_LABEL: Record<LogItem["kind"], string> = {
  prompt: "依頼",
  init: "開始",
  text: "社員",
  tool: "操作",
  toolResult: "結果",
  result: "報告",
  stderr: "エラー出力",
  raw: "出力",
};

/** 1 回の実行のログ。実行中は流れてくる出力を、終わったらログファイルを表示する */
export default function RunLog({ runId, compact }: { runId: string; compact?: boolean }) {
  const { state } = useStore();
  const live = state.live[runId];
  const run = state.data.runs.find((r) => r.id === runId);
  const [fileItems, setFileItems] = useState<LogItem[] | null>(null);
  const [showResults, setShowResults] = useState(!compact);
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (live) return;
    let alive = true;
    setFileItems(null);
    backend
      .readRunLog(runId)
      .then((text) => {
        if (!alive) return;
        const agent = run?.agent ?? "claude";
        const items = text.split("\n").filter(Boolean).reduce<LogItem[]>((acc, l) => appendItems(acc, parseLine(l, agent).items), []);
        setFileItems(items);
      })
      .catch((e) => alive && setFileItems([{ kind: "stderr", text: `ログを読めませんでした: ${e}` }]));
    return () => {
      alive = false;
    };
  }, [runId, !!live, run?.status]);

  const items = live ?? fileItems;
  useEffect(() => {
    if (live) bottom.current?.scrollIntoView({ block: "end" });
  }, [live?.length]);

  if (!items) return <div className="muted">読み込み中…</div>;
  const visible = items.filter((it) => showResults || it.kind !== "toolResult");
  return (
    <div className={`runlog ${compact ? "compact" : ""}`}>
      <label className="runlog-toggle">
        <input type="checkbox" checked={showResults} onChange={(e) => setShowResults(e.target.checked)} />
        ツールの結果も表示
      </label>
      {visible.length === 0 && <div className="muted">まだ出力がありません。</div>}
      {visible.map((it, i) => (
        <div key={i} className={`log-item log-${it.kind} ${it.isError ? "log-error" : ""}`}>
          <span className="log-kind">{KIND_LABEL[it.kind]}</span>
          <div className="log-text">
            {it.kind === "tool" && it.detail ? (
              <details>
                <summary>{it.text}</summary>
                <pre>{it.detail}</pre>
              </details>
            ) : (
              // 社員の発言と報告は Markdown として整えて出す（ツールの結果・依頼の文はそのまま）
              it.kind === "text" || it.kind === "result" ? <Markdown text={withoutQuestions(it.text)} /> : <pre>{it.text}</pre>
            )}
            {it.kind === "prompt" && it.detail && <div className="muted small"><Ic icon={Folder} size={12} /> {it.detail}</div>}
          </div>
        </div>
      ))}
      {live && <div className="log-typing">作業中<span className="dots" /></div>}
      <div ref={bottom} />
    </div>
  );
}
