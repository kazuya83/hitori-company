import { describe, expect, it } from "vitest";
import { formatAnswers, parseQuestions } from "./questions";

describe("エージェントからの質問", () => {
  it("質問のブロックを読み取り、表示用の文からは取り除く", () => {
    const text = "## 報告\nできました。\n\n```questions\n[{\"question\":\"次はどれ？\",\"options\":[\"A を進める\",\"B を進める\"]},{\"question\":\"締め切りは？\"}]\n```\n";
    const r = parseQuestions(text);
    expect(r.questions).toEqual([
      { question: "次はどれ？", options: ["A を進める", "B を進める"] },
      { question: "締め切りは？", options: [] },
    ]);
    expect(r.cleaned).toBe("## 報告\nできました。");
  });
  it("壊れたブロック・質問なしは空", () => {
    expect(parseQuestions("```questions\n{壊れ\n```").questions).toEqual([]);
    expect(parseQuestions("ふつうの報告").questions).toEqual([]);
  });
  it("答えをまとめる（答えなかった質問は入れない）", () => {
    const qs = [{ question: "次は？", options: [] }, { question: "色は？", options: [] }];
    expect(formatAnswers(qs, ["A を進める", ""])).toBe("質問への答えです。\n- Q: 次は？\n  A: A を進める");
    expect(formatAnswers(qs, ["", " "])).toBe("");
  });
});

import { reducer, type State } from "./reducer";
import { initialData } from "./data";
import { emptyUsage, type Run } from "./types";
import { buildPrompt } from "./prompt";

describe("実行の結果から質問と断られた操作を読み取る", () => {
  it("Claude の結果の質問と permission_denials を残す", () => {
    const run: Run = {
      id: "r", kind: "task", taskId: "t", taskTitle: "x", employeeId: "e", agent: "claude", followUp: false, prompt: "",
      startedAt: 0, status: "running", costUsd: 0, usage: emptyUsage(),
    };
    let s: State = { loaded: true, live: {}, data: { ...initialData(), runs: [run] } };
    s = reducer(s, { type: "runStarted", run });
    s = reducer(s, {
      type: "runLine",
      runId: "r",
      line: JSON.stringify({
        type: "result", subtype: "success", is_error: false, usage: {},
        result: "止まりました。\n```questions\n[{\"question\":\"xcodebuild を使ってよいですか？\",\"options\":[\"はい\",\"いいえ\"]}]\n```",
        permission_denials: [{ tool_name: "Bash", tool_input: { command: "xcodebuild -version" } }, { tool_name: "Read", tool_input: { file_path: "/Users/me/a.md" } }],
      }),
    });
    const r = s.data.runs.find((x) => x.id === "r")!;
    expect(r.questions).toEqual([{ question: "xcodebuild を使ってよいですか？", options: ["はい", "いいえ"] }]);
    expect(r.denials).toEqual(["Bash: xcodebuild -version", "Read: /Users/me/a.md"]);
    s = reducer(s, { type: "markAnswered", runId: "r" });
    s = reducer(s, { type: "markDenialsHandled", runId: "r" });
    expect(s.data.runs[0]).toMatchObject({ answered: true, denialsHandled: true });
  });
  it("タスクの指示に、質問の書き方のお願いが入る", () => {
    const p = buildPrompt(
      { id: "e", name: "佐藤", kind: "member", role: "", instructions: "", agent: "claude", model: "", workdir: "", permissionMode: "acceptEdits", allowedTools: "", avatar: "", color: "", createdAt: 0 },
      { id: "t", title: "直す", prompt: "", assigneeId: "e", status: "todo", createdAt: 0, updatedAt: 0, dependsOn: [], autoStart: false },
    );
    expect(p).toContain("```questions");
  });
  it("プロジェクトのタスクでは、質問はマネージャーがまとめて行うと伝える", () => {
    const p = buildPrompt(
      { id: "e", name: "佐藤", kind: "member", role: "", instructions: "", agent: "claude", model: "", workdir: "", permissionMode: "acceptEdits", allowedTools: "", avatar: "", color: "", createdAt: 0 },
      { id: "t", title: "直す", prompt: "", assigneeId: "e", status: "todo", createdAt: 0, updatedAt: 0, dependsOn: [], autoStart: false },
      { goal: "g", manager: "部長" },
    );
    expect(p).toContain("部長 さんがまとめて");
    expect(p).toContain("確認してほしいこと");
    expect(p).not.toContain("```questions");
  });
});
