import { Ic, LayoutTemplate, WandSparkles, type IconType } from "../icons";

export interface TemplateItem {
  key: string;
  label: string;
  icon?: IconType;
  /** マウスを重ねたときの説明 */
  title?: string;
  onPick: () => void;
}

/** ひな形（サンプル）を選ぶ欄。押すと下の欄に入る */
export default function TemplatePicker({ items, hint }: { items: TemplateItem[]; hint: string }) {
  return (
    <div className="template-box">
      <div className="template-head">
        <Ic icon={LayoutTemplate} size={14} />
        <b>ひな形から選ぶ</b>
        <span className="template-hint">{hint}</span>
      </div>
      <div className="template-list">
        {items.map((t) => (
          <button key={t.key} type="button" className="template-chip" onClick={t.onPick} title={t.title ?? `「${t.label}」のひな形を入れる`}>
            <Ic icon={t.icon ?? WandSparkles} size={13} />
            {t.label}
          </button>
        ))}
      </div>
    </div>
  );
}
