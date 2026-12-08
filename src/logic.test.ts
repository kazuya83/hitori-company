import { describe, expect, it } from "vitest";
import { activityOf, appendItems, parseLine, type LogItem } from "./streamParse";
import { buildInvocation } from "./agents";
import { initialData, migrate } from "./data";
import { reducer, recoverStale, type State } from "./reducer";
import { byDay, byEmployee, dayKey } from "./stats";
import { buildPrompt, splitTools } from "./prompt";
import { emptyUsage, type Employee, type Run, type Task } from "./types";

const emp: Employee = {
  id: "e1", name: "佐藤", role: "エンジニア", instructions: "テストを通す", model: "", workdir: "/tmp",
  permissionMode: "acceptEdits", allowedTools: "", color: "#000", createdAt: 0, agent: "claude", avatar: "preset:0", kind: "member",
};
const task: Task = { id: "t1", title: "バグを直す", prompt: "ログイン画面のバグ", assigneeId: "e1", status: "todo", createdAt: 0, updatedAt: 0, dependsOn: [], autoStart: false };
const run = (over: Partial<Run> = {}): Run => ({
  id: "r1", kind: "task", taskId: "t1", taskTitle: "バグを直す", employeeId: "e1", agent: "claude", followUp: false, prompt: "p",
  startedAt: 1, status: "running", costUsd: 0, usage: emptyUsage(), ...over,
});
const base = (): State => ({ loaded: true, data: { ...initialData(), employees: [emp], tasks: [task] }, live: {} });

const RESULT = JSON.stringify({
  type: "result", subtype: "success", is_error: false, num_turns: 2, result: "直しました", session_id: "s-1",
  total_cost_usd: 0.12, usage: { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 300, cache_creation_input_tokens: 40 },
});

describe("parseLine", () => {
  it("init からセッション ID を取る", () => {
    const p = parseLine(JSON.stringify({ type: "system", subtype: "init", session_id: "s-1", model: "claude-sonnet-5-5" }));
    expect(p.init).toEqual({ sessionId: "s-1", model: "claude-sonnet-5-5" });
  });
  it("assistant の文章とツールを分ける", () => {
    const p = parseLine(JSON.stringify({
      type: "assistant",
      message: { content: [{ type: "text", text: "見ます" }, { type: "tool_use", name: "Edit", input: { file_path: "src/a.ts" } }] },
    }));
    expect(p.items.map((i) => i.kind)).toEqual(["text", "tool"]);
    expect(p.items[1].text).toBe("Edit: src/a.ts");
    expect(activityOf(p.items)).toBe("Edit: src/a.ts");
  });
  it("result から費用とトークンを取る", () => {
    const p = parseLine(RESULT);
    expect(p.result?.costUsd).toBe(0.12);
    expect(p.result?.usage).toEqual({ input: 10, output: 20, cacheRead: 300, cacheWrite: 40 });
    expect(p.result?.isError).toBe(false);
  });
  it("JSON でない行はそのまま出す", () => {
    expect(parseLine("hello").items).toEqual([{ kind: "raw", text: "hello" }]);
  });
});

describe("reducer", () => {
  it("実行の開始から成功まで", () => {
    let s = reducer(base(), { type: "runStarted", run: run() });
    expect(s.data.tasks[0].status).toBe("running");
    expect(s.data.tasks[0].lastRunId).toBe("r1");
    s = reducer(s, { type: "runLine", runId: "r1", line: JSON.stringify({ type: "system", subtype: "init", session_id: "s-1" }) });
    s = reducer(s, { type: "runLine", runId: "r1", line: RESULT });
    expect(s.live.r1.length).toBe(2);
    s = reducer(s, { type: "runExit", runId: "r1", code: 0, cancelled: false });
    const r = s.data.runs[0];
    expect(r.status).toBe("success");
    expect(r.sessionId).toBe("s-1");
    expect(r.costUsd).toBe(0.12);
    expect(s.data.tasks[0].status).toBe("done");
    expect(s.live.r1).toBeUndefined();
  });
  it("result が無いまま終わったら失敗", () => {
    let s = reducer(base(), { type: "runStarted", run: run() });
    s = reducer(s, { type: "runExit", runId: "r1", code: 1, cancelled: false });
    expect(s.data.runs[0].status).toBe("error");
    expect(s.data.tasks[0].status).toBe("failed");
  });
  it("止めたらタスクは未着手に戻る", () => {
    let s = reducer(base(), { type: "runStarted", run: run() });
    s = reducer(s, { type: "runExit", runId: "r1", code: null, cancelled: true });
    expect(s.data.runs[0].status).toBe("cancelled");
    expect(s.data.tasks[0].status).toBe("todo");
  });
  it("社員を消すとタスクは担当なしになる", () => {
    const s = reducer(base(), { type: "deleteEmployee", id: "e1" });
    expect(s.data.employees).toHaveLength(0);
    expect(s.data.tasks[0].assigneeId).toBeNull();
  });
  it("前回の実行中のまま残ったものを片付ける", () => {
    const d = recoverStale({ ...initialData(), tasks: [{ ...task, status: "running" }], runs: [run()] }, 5);
    expect(d.runs[0].status).toBe("error");
    expect(d.runs[0].endedAt).toBe(5);
    expect(d.tasks[0].status).toBe("failed");
  });
});

describe("stats", () => {
  it("社員ごと・日ごとに集計する", () => {
    const now = new Date(2026, 11, 6, 15).getTime();
    const yesterday = now - 24 * 3600 * 1000;
    const runs = [
      run({ id: "a", costUsd: 1, startedAt: now, usage: { input: 1, output: 2, cacheRead: 3, cacheWrite: 4 } }),
      run({ id: "b", costUsd: 2, startedAt: yesterday }),
      run({ id: "c", costUsd: 4, startedAt: now, employeeId: "e2" }),
    ];
    const m = byEmployee(runs);
    expect(m.get("e1")?.costUsd).toBe(3);
    expect(m.get("e1")?.runs).toBe(2);
    const days = byDay(runs, 3, now);
    expect(days.map((d) => d.key)).toEqual([dayKey(now - 2 * 864e5), dayKey(yesterday), dayKey(now)]);
    expect(days.map((d) => d.costUsd)).toEqual([0, 2, 5]);
  });
});

describe("prompt", () => {
  it("役割と指示とタスクをまとめる", () => {
    const p = buildPrompt(emp, task);
    expect(p).toContain("佐藤");
    expect(p).toContain("テストを通す");
    expect(p).toContain("ログイン画面のバグ");
  });
  it("ツールを分ける", () => {
    expect(splitTools("Read, Edit,\nBash(git:*)")).toEqual(["Read", "Edit", "Bash(git:*)"]);
  });
});

describe("ほかのエージェントの出力", () => {
  it("Codex: スレッド ID・発言・コマンド・使用量", () => {
    let s = reducer(base(), { type: "runStarted", run: run({ agent: "codex" }) });
    const lines = [
      { type: "thread.started", thread_id: "th-1" },
      { type: "item.started", item: { id: "1", type: "command_execution", command: "npm test" } },
      { type: "item.completed", item: { id: "1", type: "command_execution", command: "npm test", aggregated_output: "ok", exit_code: 0 } },
      { type: "item.completed", item: { id: "2", type: "agent_message", text: "直しました" } },
      { type: "turn.completed", usage: { input_tokens: 100, cached_input_tokens: 60, output_tokens: 20 } },
    ];
    for (const l of lines) s = reducer(s, { type: "runLine", runId: "r1", line: JSON.stringify(l) });
    s = reducer(s, { type: "runExit", runId: "r1", code: 0, cancelled: false });
    const r = s.data.runs[0];
    expect(r.sessionId).toBe("th-1");
    expect(r.status).toBe("success");
    expect(r.resultText).toBe("直しました");
    expect(r.usage).toEqual({ input: 40, output: 20, cacheRead: 60, cacheWrite: 0 });
  });
  it("Gemini: 少しずつ届く発言をつなげる", () => {
    const items = [
      { type: "message", role: "assistant", content: "こん", delta: true },
      { type: "message", role: "assistant", content: "にちは", delta: true },
    ].reduce<LogItem[]>((acc, l) => appendItems(acc, parseLine(JSON.stringify(l), "gemini").items), []);
    expect(items).toHaveLength(1);
    expect(items[0].text).toBe("こんにちは");
    const res = parseLine(JSON.stringify({ type: "result", status: "success", stats: { input_tokens: 50, output_tokens: 5, cached: 10 } }), "gemini");
    expect(res.result?.usage).toEqual({ input: 40, output: 5, cacheRead: 10, cacheWrite: 0 });
  });
  it("Cursor: ツールと結果と使用量", () => {
    const t = parseLine(JSON.stringify({ type: "tool_call", subtype: "started", tool_call: { shellToolCall: { args: { command: "ls" } } } }), "cursor");
    expect(t.items[0].text).toBe("Bash: ls");
    const r = parseLine(JSON.stringify({
      type: "result", subtype: "success", is_error: false, result: "2", session_id: "c-1",
      usage: { inputTokens: 9525, outputTokens: 88, cacheReadTokens: 6400, cacheWriteTokens: 0 },
    }), "cursor");
    expect(r.result?.text).toBe("2");
    expect(r.result?.usage.input).toBe(9525);
  });
});

describe("起動の引数", () => {
  const o = { prompt: "直して", mode: "acceptEdits" as const };
  it("Claude は標準入力で、権限とツールを渡す", () => {
    const i = buildInvocation("claude", { ...o, model: "sonnet", allowedTools: ["Read", "Edit"], sessionId: "s-1" });
    expect(i.stdin).toBe("直して");
    expect(i.args).toEqual(["-p", "--output-format", "stream-json", "--verbose", "--model", "sonnet", "--permission-mode", "acceptEdits", "--allowedTools", "Read,Edit", "--resume", "s-1"]);
  });
  it("Codex は exec と sandbox", () => {
    expect(buildInvocation("codex", { ...o, mode: "plan" }).args).toEqual(["exec", "--json", "--skip-git-repo-check", "-c", "sandbox_mode=read-only", "-"]);
    expect(buildInvocation("codex", { ...o, sessionId: "th-1" }).args).toEqual(["exec", "resume", "--json", "--skip-git-repo-check", "-c", "sandbox_mode=workspace-write", "th-1", "-"]);
  });
  it("Gemini は承認モード", () => {
    expect(buildInvocation("gemini", o).args).toEqual(["--output-format", "stream-json", "--skip-trust", "--approval-mode", "auto_edit"]);
  });
  it("Cursor は指示を引数で渡す", () => {
    const i = buildInvocation("cursor", { ...o, prompt: "-x を直す" });
    expect(i.stdin).toBeUndefined();
    expect(i.args).toEqual(["-p", "--output-format", "stream-json", "--trust", "--force", " -x を直す"]);
  });
  it("おかしな会話 ID は断る", () => {
    expect(() => buildInvocation("claude", { ...o, sessionId: "a b; rm" })).toThrow();
  });
});

describe("前の版のデータ", () => {
  it("claudePath と社員を新しい形にする", () => {
    const d = migrate({ version: 1, employees: [{ id: "e", name: "a", color: "#000" }], tasks: [], runs: [{ id: "r" }], settings: { claudePath: "/opt/claude" } });
    expect(d.version).toBe(7);
    expect(d.settings.agents.claude.command).toBe("/opt/claude");
    expect(d.settings.subscriptionOnly).toBe(false);
    expect(d.employees[0].agent).toBe("claude");
    expect(d.employees[0].avatar).toBe("preset:0");
    expect(d.runs[0].agent).toBe("claude");
  });
});
