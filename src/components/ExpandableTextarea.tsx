import { useLayoutEffect, useRef, useState, type TextareaHTMLAttributes } from "react";
import { Ic, Maximize2, Minimize2 } from "../icons";

/**
 * 長い指示を書くための入力欄。
 * 書いた量に合わせて高さが伸び、右上のボタンで大きく広げられる。右下の角をつかんで高さも変えられる
 */
export default function ExpandableTextarea({
  value,
  minRows = 6,
  className,
  ...rest
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { value: string; minRows?: number }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [expanded, setExpanded] = useState(false);

  // 書いた量に合わせて伸ばす（広げているときは大きいまま）
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || expanded) return;
    el.style.height = "auto";
    const max = Math.round(window.innerHeight * 0.6);
    el.style.height = `${Math.min(max, el.scrollHeight + 2)}px`;
  }, [value, expanded]);

  return (
    <div className={`expandable ${expanded ? "expanded" : ""}`}>
      <textarea ref={ref} value={value} rows={minRows} className={className} {...rest} />
      <button
        type="button"
        className="expand-btn"
        onClick={() => {
          setExpanded(!expanded);
          requestAnimationFrame(() => ref.current?.focus());
        }}
        title={expanded ? "元の大きさに戻す" : "大きく広げる"}
        aria-label={expanded ? "元の大きさに戻す" : "大きく広げる"}
      >
        <Ic icon={expanded ? Minimize2 : Maximize2} size={13} />
      </button>
    </div>
  );
}
