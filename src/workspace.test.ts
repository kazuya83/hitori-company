import { describe, expect, it } from "vitest";
import { employeeDir, projectDir, safeName } from "./workspace";

describe("作業フォルダの整理", () => {
  it("フォルダ名に使えない文字を取り除く", () => {
    expect(safeName('a/b\\c:d*e?f"g<h>i|j')).toBe("abcdefghij");
    expect(safeName("  .隠し. ")).toBe("隠し");
    expect(safeName("///", "代わり")).toBe("代わり");
    expect(safeName("あ".repeat(60))).toHaveLength(40);
  });
  it("社員は、指定がなければ 置き場所/社員/名前", () => {
    expect(employeeDir("/Users/me/AgentOffice/", { id: "e1", name: "佐藤", workdir: "" })).toBe("/Users/me/AgentOffice/社員/佐藤");
    expect(employeeDir("/root", { id: "e1", name: "佐藤", workdir: " /my/repo " })).toBe("/my/repo");
  });
  it("プロジェクトは 置き場所/プロジェクト/名前-ID", () => {
    expect(projectDir("/root", { id: "ab12-cd34-ef", title: "ログイン画面を作る" })).toBe("/root/プロジェクト/ログイン画面を作る-ab12cd");
    expect(projectDir("C:\\Users\\me\\AgentOffice", { id: "x9", title: "a/b" })).toBe("C:\\Users\\me\\AgentOffice/プロジェクト/ab-x9");
  });
});
