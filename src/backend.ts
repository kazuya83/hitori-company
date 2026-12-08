// Tauri のバックエンドとのやりとり。
// ブラウザだけで開いたとき（npm run dev）は、画面を確かめるための偽の実行で動く。
import type { AgentId } from "./types";

export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export interface StartRunOptions {
  runId: string;
  /** 確認用の偽の実行で、出力の形を合わせるためだけに使う */
  agent: AgentId;
  command: string;
  defaultCommand: string;
  workdir: string;
  args: string[];
  stdin: string | null;
  prompt: string;
  envRemove: string[];
}

export interface RunLineEvent {
  runId: string;
  line: string;
}
export interface RunExitEvent {
  runId: string;
  code: number | null;
  cancelled: boolean;
}

export interface GitOutput {
  code: number;
  stdout: string;
  stderr: string;
}

export interface Backend {
  loadState(): Promise<string | null>;
  saveState(json: string): Promise<void>;
  dataLocation(): Promise<string>;
  readRunLog(runId: string): Promise<string>;
  deleteRunLogs(runIds: string[]): Promise<void>;
  detectAgent(command: string, defaultCommand: string): Promise<string>;
  startRun(opts: StartRunOptions): Promise<void>;
  cancelRun(runId: string): Promise<boolean>;
  pickFolder(): Promise<string | null>;
  /** 作業フォルダの既定の置き場所（~/AgentOffice） */
  defaultWorkspace(): Promise<string>;
  /** フォルダを作る（なければ） */
  ensureDir(path: string): Promise<void>;
  /** フォルダを Finder / エクスプローラーで開く */
  revealFolder(path: string): Promise<void>;
  /** git / gh のコマンドを動かす */
  git(cwd: string, args: string[]): Promise<GitOutput>;
  gh(cwd: string, args: string[]): Promise<GitOutput>;
  onRunLine(cb: (e: RunLineEvent) => void): Promise<() => void>;
  onRunExit(cb: (e: RunExitEvent) => void): Promise<() => void>;
}

function tauriBackend(): Backend {
  const core = import("@tauri-apps/api/core");
  const event = import("@tauri-apps/api/event");
  const invoke = async <T>(cmd: string, args?: Record<string, unknown>) => (await core).invoke<T>(cmd, args);
  return {
    loadState: () => invoke<string | null>("load_state"),
    saveState: (json) => invoke("save_state", { json }),
    dataLocation: () => invoke<string>("data_location"),
    readRunLog: (runId) => invoke<string>("read_run_log", { runId }),
    deleteRunLogs: (runIds) => invoke("delete_run_logs", { runIds }),
    detectAgent: (command, defaultCommand) => invoke<string>("detect_agent", { command, defaultCommand }),
    startRun: (args) => invoke("start_run", { args }),
    cancelRun: (runId) => invoke<boolean>("cancel_run", { runId }),
    pickFolder: async () => {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const r = await open({ directory: true, multiple: false });
      return typeof r === "string" ? r : null;
    },
    defaultWorkspace: () => invoke<string>("default_workspace"),
    ensureDir: (path) => invoke("ensure_dir", { path }),
    revealFolder: async (path) => {
      const { revealItemInDir } = await import("@tauri-apps/plugin-opener");
      await revealItemInDir(path);
    },
    git: (cwd, args) => invoke<GitOutput>("git", { cwd, args }),
    gh: (cwd, args) => invoke<GitOutput>("gh", { cwd, args }),
    onRunLine: async (cb) => (await event).listen<RunLineEvent>("run-line", (e) => cb(e.payload)),
    onRunExit: async (cb) => (await event).listen<RunExitEvent>("run-exit", (e) => cb(e.payload)),
  };
}

/** ブラウザで画面を確かめるための偽物。localStorage に保存し、実行はそれらしい出力を流す */
function mockBackend(): Backend {
  const lineCbs = new Set<(e: RunLineEvent) => void>();
  const exitCbs = new Set<(e: RunExitEvent) => void>();
  const logs = new Map<string, string[]>();
  const timers = new Map<string, number[]>();
  const emit = (runId: string, obj: unknown) => {
    const line = JSON.stringify(obj);
    logs.set(runId, [...(logs.get(runId) ?? []), line]);
    lineCbs.forEach((cb) => cb({ runId, line }));
  };
  return {
    loadState: async () => localStorage.getItem("agent-office-state"),
    saveState: async (json) => localStorage.setItem("agent-office-state", json),
    dataLocation: async () => "（ブラウザの localStorage）",
    readRunLog: async (runId) => (logs.get(runId) ?? []).join("\n"),
    deleteRunLogs: async (ids) => ids.forEach((id) => logs.delete(id)),
    detectAgent: async (c, d) => `${c || d}（ブラウザでの確認用。実際には実行しません）`,
    pickFolder: async () => prompt("作業フォルダのパス") ?? null,
    startRun: async (o) => {
      const sid = crypto.randomUUID();
      emit(o.runId, { type: "agent_office_prompt", text: o.prompt, workdir: o.workdir });
      const steps = mockSteps(o.agent, sid, o.workdir, mockAnswer(o.prompt));
      // 「実装する」「テストを書く」タスク（最初の 1 回）は、コマンドが許可されずに止まったことにする
      const denied = o.prompt.includes("# 今回のタスク: 実装する") ? "xcodebuild -scheme App build" : o.prompt.includes("# 今回のタスク: テストを書く") ? "npm install -D vitest" : "";
      if (o.agent === "claude" && denied && !o.args.includes("bypassPermissions")) {
        const last = steps[steps.length - 1] as Record<string, unknown>;
        last.permission_denials = [{ tool_name: "Bash", tool_input: { command: denied } }];
      }
      const ts = steps.map((s, i) => window.setTimeout(() => emit(o.runId, s), 1200 * (i + 1)));
      ts.push(window.setTimeout(() => exitCbs.forEach((cb) => cb({ runId: o.runId, code: 0, cancelled: false })), 1200 * (steps.length + 1)));
      timers.set(o.runId, ts);
    },
    cancelRun: async (runId) => {
      const ts = timers.get(runId);
      if (!ts) return false;
      ts.forEach((t) => clearTimeout(t));
      timers.delete(runId);
      exitCbs.forEach((cb) => cb({ runId, code: null, cancelled: true }));
      return true;
    },
    defaultWorkspace: async () => "/Users/demo/AgentOffice",
    ensureDir: async () => undefined,
    revealFolder: async (path) => window.alert(`（ブラウザでの確認用）フォルダを開く: ${path}`),
    git: async (cwd, args) => mockGit(cwd, args),
    gh: async () => ({ code: 0, stdout: "https://github.com/example/repo/pull/1\n", stderr: "" }),
    onRunLine: async (cb) => (lineCbs.add(cb), () => lineCbs.delete(cb)),
    onRunExit: async (cb) => (exitCbs.add(cb), () => exitCbs.delete(cb)),
  };
}

export const backend: Backend = isTauri ? tauriBackend() : mockBackend();

/** 確認用の偽の出力（エージェントごとの形） */
function mockAnswer(prompt: string): string {
  // 定期タスクの時刻の見直しを頼まれたら、新しい時刻を返す（確認用）
  if (prompt.includes("# 実行する時刻の見直し") && !prompt.includes("# チームのメンバー"))
    return '作業しました（確認用の偽の実行）。夜に見られていることがわかりました。\n```schedule\n{"schedule": "平日の19時と、土日は10時", "reason": "夜と週末の朝に見られていることが多いため（確認用）"}\n```';
  // マネージャーの計画: メンバーに順番に割り振った計画を返す
  if (prompt.includes("# チームのメンバー")) {
    const names = [...prompt.matchAll(/^- 名前: (.+?) \//gm)].map((m) => m[1]);
    const steps = ["仕様を整理する", "実装する", "テストを書く", "レビューする"];
    const tasks = steps.map((title, i) => ({
      key: `t${i + 1}`,
      title,
      assignee: names[i % names.length],
      prompt: `${title}（確認用の偽の計画）`,
      after: i === 0 ? [] : i === 2 ? ["t1"] : [`t${i}`],
    }));
    return "計画を立てました。\n```json\n" + JSON.stringify({ summary: "仕様→実装→テスト→レビューの順で進めます（確認用の偽の計画）", tasks }) + "\n```";
  }
  // 人事の採用の相談: 候補を 2 人返す
  if (prompt.includes("# 使えるエージェント")) {
    const candidates = [
      { name: "小林", role: "ライター", instructions: "読み手に合わせて、具体例を入れた分かりやすい記事を書く。書いたら誤字と事実を見直してから報告する。", agent: "claude", model: "", permissionMode: "acceptEdits", avatar: 7, reason: "記事を毎日書く役割がチームにいないため（確認用の偽の候補）" },
      { name: "中村", role: "編集者", instructions: "記事の構成・表現・事実をチェックし、直す点を箇条書きで返す。ファイルは変えない。", agent: "claude", model: "", permissionMode: "plan", avatar: 6, reason: "品質をそろえるチェック役がいると安心なため（確認用の偽の候補）" },
    ];
    return "候補です。\n```json\n" + JSON.stringify({ candidates }) + "\n```";
  }
  if (prompt.includes("最終報告"))
    return [
      "## 最終報告（確認用の偽の実行）",
      "全員の作業が終わり、**目標は達成できています**。",
      "",
      "| タスク | 担当 | 結果 |",
      "|---|---|---|",
      "| 仕様を整理する | 佐藤 | 完了 |",
      "| 実装する | 鈴木 | 完了 |",
      "",
      "### 次にやるとよいこと",
      "1. 本番の環境で動作を確かめる",
      "2. ドキュメントを [README](https://example.com) に足す",
      "",
      "```questions",
      JSON.stringify([
        { question: "次にどれを進めますか？", options: ["本番の環境で動作を確かめる", "ドキュメントを README に足す", "両方進める"] },
        { question: "公開の予定日はいつですか？", options: [] },
      ]),
      "```",
    ].join("\n");
  return [
    "### 作業の報告（確認用の偽の実行）",
    "- **やったこと**: `src/index.ts` を直しました",
    "- [x] テストを実行（すべて成功）",
    "- [ ] レビューを受ける",
    "",
    "```ts",
    "export const ok = true;",
    "```",
  ].join("\n");
}

function mockSteps(agent: AgentId, sid: string, workdir: string, answer: string): unknown[] {
  const file = `${workdir}/src/index.ts`;
  switch (agent) {
    case "codex":
      return [
        { type: "thread.started", thread_id: sid },
        { type: "item.completed", item: { id: "1", type: "agent_message", text: "タスクを確認します。" } },
        { type: "item.started", item: { id: "2", type: "command_execution", command: "ls -la" } },
        { type: "item.completed", item: { id: "2", type: "command_execution", command: "ls -la", aggregated_output: "README.md\nsrc", exit_code: 0 } },
        { type: "item.completed", item: { id: "3", type: "file_change", changes: [{ kind: "update", path: file }] } },
        { type: "item.completed", item: { id: "4", type: "agent_message", text: answer } },
        { type: "turn.completed", usage: { input_tokens: 15000, cached_input_tokens: 9000, output_tokens: 900 } },
      ];
    case "gemini":
      return [
        { type: "init", session_id: sid, model: "gemini-pro" },
        { type: "message", role: "assistant", content: "タスクを", delta: true },
        { type: "message", role: "assistant", content: "確認します。", delta: true },
        { type: "tool_use", tool_name: "read_file", parameters: { file_path: `${workdir}/README.md` } },
        { type: "tool_result", status: "success", output: "# sample" },
        { type: "message", role: "assistant", content: answer, delta: true },
        { type: "result", status: "success", stats: { input_tokens: 12000, output_tokens: 700, cached: 4000 } },
      ];
    case "cursor":
      return [
        { type: "system", subtype: "init", session_id: sid, model: "Auto", cwd: workdir },
        { type: "assistant", message: { content: [{ type: "text", text: "タスクを確認します。" }] } },
        { type: "tool_call", subtype: "started", call_id: "c1", tool_call: { readToolCall: { args: { path: `${workdir}/README.md` } } } },
        { type: "tool_call", subtype: "completed", call_id: "c1", tool_call: { readToolCall: { args: { path: `${workdir}/README.md` }, result: { success: { content: "# sample" } } } } },
        { type: "result", subtype: "success", is_error: false, result: answer, session_id: sid, usage: { inputTokens: 9500, outputTokens: 600, cacheReadTokens: 6400, cacheWriteTokens: 0 } },
      ];
    default:
      return [
        { type: "system", subtype: "init", session_id: sid, model: "claude-sonnet-5-5", cwd: workdir },
        { type: "assistant", message: { content: [{ type: "text", text: "タスクを確認します。" }] } },
        { type: "assistant", message: { content: [{ type: "tool_use", name: "Read", input: { file_path: `${workdir}/README.md` } }] } },
        { type: "user", message: { content: [{ type: "tool_result", content: "# sample\n..." }] } },
        { type: "assistant", message: { content: [{ type: "tool_use", name: "Edit", input: { file_path: file } }] } },
        { type: "user", message: { content: [{ type: "tool_result", content: "ok" }] } },
        {
          type: "result", subtype: "success", is_error: false, num_turns: 3, session_id: sid,
          result: answer, total_cost_usd: 0.01 + Math.random() * 0.05,
          usage: { input_tokens: 1200, output_tokens: 800, cache_read_input_tokens: 20000, cache_creation_input_tokens: 3000 },
        },
      ];
  }
}

/** ブラウザで画面を確かめるための、それらしい git の返事 */
function mockGit(cwd: string, args: string[]): GitOutput {
  const ok = (stdout = "") => ({ code: 0, stdout, stderr: "" });
  const [cmd, ...rest] = args;
  switch (cmd) {
    case "rev-parse":
      if (rest.includes("--show-toplevel")) return ok(cwd.replace(/\/$/, "") + "\n");
      if (rest.includes("--abbrev-ref")) return ok("main\n");
      return ok("abc1234\n");
    case "symbolic-ref":
      return ok("origin/main\n");
    case "status":
      return ok("## agent-office/branch\n M README.md\n?? notes.md\n");
    case "log":
      return ok("abc1234 仕様を整理する（佐藤）\ndef5678 実装する（鈴木）\n");
    case "rev-list":
      return ok("0\t2\n");
    case "remote":
      return ok("origin\n");
    default:
      return ok("");
  }
}
