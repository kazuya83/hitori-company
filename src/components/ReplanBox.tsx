// 計画を立て直してもらうときに、なぜこの計画がダメで、何をしてほしいかを書いてもらう
import { useState } from "react";
import { Ic, RefreshCw, Send } from "../icons";
import ExpandableTextarea from "./ExpandableTextarea";

export default function ReplanBox({
  label = "計画を立て直してもらう",
  primary,
  disabled,
  disabledReason,
  onSubmit,
}: {
  label?: string;
  primary?: boolean;
  disabled?: boolean;
  /** 押せない理由（マネージャーが別の仕事中など） */
  disabledReason?: string;
  onSubmit: (feedback: string) => void | Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  if (!open)
    return (
      <button className={`btn ${primary ? "primary" : ""}`} onClick={() => setOpen(true)} disabled={disabled} title={disabled ? disabledReason : undefined}>
        <Ic icon={RefreshCw} size={12} /> {label}
      </button>
    );
  const send = async () => {
    setSending(true);
    try {
      await onSubmit(text);
      setOpen(false);
      setText("");
    } finally {
      setSending(false);
    }
  };
  return (
    <div className="replan-box">
      <b>どこがよくないか・どうしてほしいか</b>
      <ExpandableTextarea
        minRows={3}
        value={text}
        autoFocus
        onChange={(e) => setText(e.target.value)}
        placeholder={"例: テストを書くのは実装と別の人にしてほしい。レビューは最後に 1 回でいい。\n例: デザインの作業が抜けている。画面のデザインを先に決めてから実装してほしい。"}
      />
      <span className="muted small">今の計画といっしょにマネージャーに伝えます。空のままでも頼めます。</span>
      <div className="row">
        <button className="btn primary" onClick={send} disabled={sending || disabled} title={disabled ? disabledReason : undefined}>
          この内容で立て直してもらう <Ic icon={Send} size={12} />
        </button>
        <button className="btn" onClick={() => setOpen(false)}>やめる</button>
        {disabled && disabledReason && <span className="muted small">{disabledReason}</span>}
      </div>
    </div>
  );
}
