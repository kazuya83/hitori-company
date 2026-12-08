import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import Markdown from "./components/Markdown";

const html = (text: string) => renderToStaticMarkup(<Markdown text={text} />);

describe("Markdown の表示", () => {
  it("見出し・箇条書き・太字・コード・表・チェックボックスを整える", () => {
    const out = html(
      [
        "## まとめ",
        "",
        "- **完了**: ログイン画面",
        "- [x] テスト",
        "- [ ] レビュー",
        "",
        "1. 一つ目",
        "2. 二つ目",
        "",
        "`npm test` を実行しました。",
        "",
        "```ts",
        "const a = 1;",
        "```",
        "",
        "| 項目 | 結果 |",
        "|---|---|",
        "| テスト | 34 件成功 |",
      ].join("\n"),
    );
    expect(out).toContain("<h2>まとめ</h2>");
    expect(out).toContain("<strong>完了</strong>");
    expect(out).toContain('type="checkbox"');
    expect(out).toContain("<ol>");
    expect(out).toContain("<code>npm test</code>");
    expect(out).toContain('<code class="language-ts">const a = 1;');
    expect(out).toContain('<div class="md-table"><table>');
    expect(out).toContain("<td>34 件成功</td>");
  });
  it("返事の中の HTML は動かさず、文字として出す", () => {
    const out = html('<script>alert(1)</script>\n\n<img src=x onerror="alert(1)">');
    expect(out).not.toContain("<script>");
    expect(out).not.toContain("<img");
  });
  it("リンクはアプリの中で開かない（押すと外のブラウザで開く）", () => {
    const out = html("[結果](https://example.com)");
    expect(out).toContain('href="https://example.com"');
  });
});

import { titleFrom } from "./titles";
describe("名前の作り方", () => {
  it("Markdown の記号を取り除く", () => {
    expect(titleFrom("## ログイン画面\n- 画面を作る")).toBe("ログイン画面");
    expect(titleFrom("- [ ] **テスト**を書く")).toBe("テストを書く");
    expect(titleFrom("```\ncode\n```")).toBe("code");
    expect(titleFrom("[README](https://x) を直す")).toBe("README を直す");
    expect(titleFrom("あ".repeat(50))).toBe("あ".repeat(40) + "…");
  });
});
