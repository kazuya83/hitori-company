// 各エージェントの CLI が出す JSON の 1 行を、画面に出しやすい共通の形に読み替える
import type { AgentId, Usage } from "./types";

export type LogKind = "prompt" | "init" | "text" | "tool" | "toolResult" | "result" | "stderr" | "raw";

export interface LogItem {
  kind: LogKind;
  text: string;
  detail?: string;
  isError?: boolean;
  /** 少しずつ届く発言の途中（前の text とつなげる） */
  delta?: boolean;
}

export interface ParsedResult {
  isError: boolean;
  /** 最後の報告。CLI が出さないときは undefined（最後の発言を使う） */
  text?: string;
  costUsd: number;
  usage: Usage;
  numTurns?: number;
  sessionId?: string;
  /** 許可されずに断られた操作（Claude Code） */
  denials?: string[];
}

export interface ParsedLine {
  items: LogItem[];
  init?: { sessionId: string; model?: string };
  result?: ParsedResult;
}

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n) + "…" : s);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** ツールの呼び出しを 1 行で表す（例: "Edit: src/App.tsx"） */
export function summarizeTool(name: string, input: unknown): string {
  if (typeof input === "string") return `${name}: ${clip(input.replace(/\s+/g, " "), 120)}`;
  const o = (input ?? {}) as Record<string, unknown>;
  const pick = ["file_path", "command", "pattern", "url", "query", "description", "path", "filePath", "prompt"]
    .map((k) => o[k])
    .find((v) => typeof v === "string" && v) as string | undefined;
  return pick ? `${name}: ${clip(pick.replace(/\s+/g, " "), 120)}` : name;
}

const pretty = (v: unknown) => {
  try {
    return typeof v === "string" ? v : JSON.stringify(v, null, 2);
  } catch {
    return String(v);
  }
};

function contentText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content))
    return content
      .map((c) => (c && typeof c === "object" && "text" in c ? String((c as { text: unknown }).text ?? "") : ""))
      .join("");
  return "";
}

export function readClaudeUsage(u: unknown): Usage {
  const o = (u ?? {}) as Record<string, unknown>;
  return {
    input: num(o.input_tokens),
    output: num(o.output_tokens),
    cacheRead: num(o.cache_read_input_tokens),
    cacheWrite: num(o.cache_creation_input_tokens),
  };
}

// ---------- 共通（アプリが書く行） ----------
function parseCommon(msg: Record<string, any>): ParsedLine | null {
  if (msg.type === "agent_office_prompt")
    return { items: [{ kind: "prompt", text: String(msg.text ?? ""), detail: msg.workdir }] };
  if (msg.type === "stderr") return { items: [{ kind: "stderr", text: String(msg.text ?? "") }] };
  return null;
}

// ---------- Claude Code ----------
function parseClaude(msg: Record<string, any>): ParsedLine {
  switch (msg.type) {
    case "system":
      if (msg.subtype === "init")
        return {
          items: [{ kind: "init", text: `開始（モデル: ${msg.model ?? "既定"}）`, detail: msg.cwd }],
          init: { sessionId: String(msg.session_id ?? ""), model: msg.model },
        };
      return { items: [] };
    case "assistant": {
      const items: LogItem[] = [];
      for (const c of msg.message?.content ?? []) {
        if (c.type === "text" && c.text?.trim()) items.push({ kind: "text", text: c.text });
        else if (c.type === "tool_use") items.push({ kind: "tool", text: summarizeTool(c.name, c.input), detail: pretty(c.input) });
      }
      return { items };
    }
    case "user": {
      const items: LogItem[] = [];
      const content = msg.message?.content;
      if (Array.isArray(content))
        for (const c of content)
          if (c.type === "tool_result")
            items.push({ kind: "toolResult", text: clip(contentText(c.content), 4000), isError: !!c.is_error });
      return { items };
    }
    case "result": {
      const isError = !!msg.is_error || msg.subtype !== "success";
      const text = typeof msg.result === "string" ? msg.result : isError ? `エラーで終了（${msg.subtype}）` : "";
      return {
        items: [{ kind: "result", text, isError }],
        result: {
          isError,
          text,
          costUsd: num(msg.total_cost_usd),
          usage: readClaudeUsage(msg.usage),
          numTurns: msg.num_turns,
          sessionId: msg.session_id,
          denials: Array.isArray(msg.permission_denials)
            ? [...new Set<string>(msg.permission_denials.map((d: any) => summarizeTool(String(d?.tool_name ?? "tool"), d?.tool_input)))]
            : undefined,
        },
      };
    }
    default:
      return { items: [] };
  }
}

// ---------- Codex CLI（codex exec --json） ----------
function codexTool(item: Record<string, any>): LogItem | null {
  switch (item.type) {
    case "command_execution":
      return { kind: "tool", text: summarizeTool("Bash", String(item.command ?? "")), detail: String(item.command ?? "") };
    case "mcp_tool_call":
      return { kind: "tool", text: `mcp ${[item.server, item.tool].filter(Boolean).join(".")}`, detail: pretty(item.arguments) };
    case "web_search":
      return { kind: "tool", text: summarizeTool("WebSearch", String(item.query ?? "")) };
    default:
      return null;
  }
}

function parseCodex(msg: Record<string, any>): ParsedLine {
  const item = (msg.item ?? {}) as Record<string, any>;
  switch (msg.type) {
    case "thread.started":
      return {
        items: [{ kind: "init", text: "開始（Codex）" }],
        init: { sessionId: String(msg.thread_id ?? "") },
      };
    case "item.started": {
      const t = codexTool(item);
      return { items: t ? [t] : [] };
    }
    case "item.completed": {
      if (item.type === "agent_message" && String(item.text ?? "").trim()) return { items: [{ kind: "text", text: item.text }] };
      if (item.type === "reasoning") return { items: [] };
      if (item.type === "file_change") {
        const files = (item.changes ?? []).map((x: any) => `${x.kind ? `${x.kind} ` : ""}${x.path}`).join(", ");
        return { items: [{ kind: "tool", text: summarizeTool("Edit", files) }] };
      }
      if (item.type === "error" && item.message) return { items: [{ kind: "stderr", text: String(item.message) }] };
      if (item.type === "command_execution") {
        const failed = item.status === "failed" || (item.exit_code != null && item.exit_code !== 0);
        return {
          items: [{ kind: "toolResult", text: clip(String(item.aggregated_output || `（終了コード ${item.exit_code ?? "?"}）`), 4000), isError: failed }],
        };
      }
      if (item.type === "mcp_tool_call") {
        const r = item.error ? item.error.message ?? pretty(item.error) : pretty(item.result ?? "");
        return { items: [{ kind: "toolResult", text: clip(String(r), 4000), isError: item.status === "failed" || !!item.error }] };
      }
      return { items: [] };
    }
    case "turn.completed": {
      const u = (msg.usage ?? {}) as Record<string, unknown>;
      const cached = num(u.cached_input_tokens);
      return {
        items: [],
        result: {
          isError: false,
          costUsd: 0,
          usage: { input: Math.max(0, num(u.input_tokens) - cached), output: num(u.output_tokens), cacheRead: cached, cacheWrite: 0 },
        },
      };
    }
    case "turn.failed": {
      const text = String(msg.error?.message ?? "Codex がエラーで止まりました");
      return { items: [{ kind: "result", text, isError: true }], result: { isError: true, text, costUsd: 0, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } } };
    }
    case "error":
      return { items: msg.message ? [{ kind: "stderr", text: String(msg.message) }] : [] };
    default:
      return { items: [] };
  }
}

// ---------- Gemini CLI（gemini --output-format stream-json） ----------
function parseGemini(msg: Record<string, any>): ParsedLine {
  switch (msg.type) {
    case "init":
      return {
        items: [{ kind: "init", text: `開始（モデル: ${msg.model ?? "既定"}）` }],
        init: { sessionId: String(msg.session_id ?? ""), model: msg.model },
      };
    case "message":
      if (msg.role === "assistant" && typeof msg.content === "string" && msg.content)
        return { items: [{ kind: "text", text: msg.content, delta: !!msg.delta }] };
      return { items: [] };
    case "tool_use":
      return { items: [{ kind: "tool", text: summarizeTool(String(msg.tool_name ?? "tool"), msg.parameters), detail: pretty(msg.parameters) }] };
    case "tool_result": {
      const failed = msg.status === "error";
      const body = failed && msg.error ? msg.error.message ?? "" : msg.output ?? "";
      return { items: [{ kind: "toolResult", text: clip(String(body || (failed ? "エラー" : "ok")), 4000), isError: failed }] };
    }
    case "error":
      return { items: [{ kind: "stderr", text: String(msg.message ?? "エラー") }] };
    case "result": {
      const isError = !!msg.status && msg.status !== "success";
      const s = (msg.stats ?? {}) as Record<string, unknown>;
      const cached = num(s.cached ?? s.cached_tokens ?? s.cached_input_tokens);
      const input = num(s.input_tokens ?? s.input ?? s.prompt_tokens);
      const usage = { input: Math.max(0, input - cached), output: num(s.output_tokens ?? s.output ?? s.candidates_tokens), cacheRead: cached, cacheWrite: 0 };
      const text = isError ? String(msg.error?.message ?? `エラー（${msg.status}）`) : undefined;
      return {
        items: isError ? [{ kind: "result", text: text!, isError }] : [],
        result: { isError, text, costUsd: 0, usage },
      };
    }
    default:
      return { items: [] };
  }
}

// ---------- Cursor CLI（cursor-agent -p --output-format stream-json） ----------
const CURSOR_TOOL_NAMES: Record<string, string> = {
  shell: "Bash", read: "Read", write: "Write", edit: "Edit", delete: "Delete", grep: "Grep", glob: "Glob", ls: "LS",
  todo: "TodoWrite", updateTodos: "TodoWrite", webSearch: "WebSearch", webFetch: "WebFetch",
};

function parseCursor(msg: Record<string, any>): ParsedLine {
  switch (msg.type) {
    case "system":
      if (msg.subtype === "init")
        return {
          items: [{ kind: "init", text: `開始（モデル: ${msg.model ?? "既定"}）`, detail: msg.cwd }],
          init: { sessionId: String(msg.session_id ?? ""), model: msg.model },
        };
      return { items: [] };
    case "assistant": {
      const t = contentText(msg.message?.content);
      return { items: t.trim() ? [{ kind: "text", text: t }] : [] };
    }
    case "tool_call": {
      const tc = (msg.tool_call ?? {}) as Record<string, any>;
      const key = Object.keys(tc)[0];
      if (!key) return { items: [] };
      const body = tc[key] ?? {};
      const kind = key.replace(/ToolCall$/, "");
      const name = key === "function" ? String(body.name ?? "tool") : CURSOR_TOOL_NAMES[kind] ?? kind;
      const args = key === "function" ? body.arguments : body.args;
      if (msg.subtype === "started") return { items: [{ kind: "tool", text: summarizeTool(name, args), detail: pretty(args) }] };
      if (msg.subtype === "completed") {
        const r = (body.result ?? {}) as Record<string, any>;
        if (r.success) {
          const ok = r.success;
          if (kind === "shell") {
            const out = [ok.stdout, ok.stderr].filter((x: unknown) => String(x ?? "").trim()).join("\n");
            return { items: [{ kind: "toolResult", text: clip(out || `（終了コード ${ok.exitCode ?? "?"}）`, 4000), isError: ok.exitCode != null && ok.exitCode !== 0 }] };
          }
          return { items: [{ kind: "toolResult", text: clip(typeof ok.content === "string" ? ok.content : pretty(ok), 4000) }] };
        }
        const bad = r.error ?? r.failure ?? r.rejected;
        if (bad) return { items: [{ kind: "toolResult", text: clip(typeof bad === "string" ? bad : bad.message ?? pretty(bad), 4000), isError: true }] };
        return { items: [{ kind: "toolResult", text: "ok" }] };
      }
      return { items: [] };
    }
    case "error":
      return { items: [{ kind: "stderr", text: String(msg.message ?? msg.error?.message ?? "エラー") }] };
    case "result": {
      const isError = !!msg.is_error || (!!msg.subtype && msg.subtype !== "success");
      const text = typeof msg.result === "string" ? msg.result : isError ? String(msg.error?.message ?? msg.error ?? "エラー") : "";
      const u = (msg.usage ?? {}) as Record<string, unknown>;
      return {
        items: [{ kind: "result", text, isError }],
        result: {
          isError,
          text,
          costUsd: 0,
          usage: { input: num(u.inputTokens), output: num(u.outputTokens), cacheRead: num(u.cacheReadTokens), cacheWrite: num(u.cacheWriteTokens) },
          sessionId: msg.session_id,
        },
      };
    }
    default:
      return { items: [] };
  }
}

const PARSERS: Record<AgentId, (m: Record<string, any>) => ParsedLine> = {
  claude: parseClaude,
  codex: parseCodex,
  gemini: parseGemini,
  cursor: parseCursor,
};

export function parseLine(line: string, agent: AgentId = "claude"): ParsedLine {
  let msg: Record<string, any>;
  try {
    msg = JSON.parse(line);
  } catch {
    return { items: line.trim() ? [{ kind: "raw", text: line }] : [] };
  }
  if (!msg || typeof msg !== "object") return { items: [{ kind: "raw", text: line }] };
  return parseCommon(msg) ?? PARSERS[agent](msg);
}

/** 少しずつ届く発言をつなげながら、ログの項目を足す */
export function appendItems(list: LogItem[], add: LogItem[]): LogItem[] {
  if (!add.length) return list;
  const out = list.slice();
  for (const it of add) {
    const last = out[out.length - 1];
    if (it.kind === "text" && it.delta && last?.kind === "text" && last.delta) {
      out[out.length - 1] = { ...last, text: last.text + it.text };
    } else out.push(it);
  }
  return out;
}

/** ログ全体から、最後の発言（報告がないときの代わり） */
export function lastText(items: LogItem[]): string | undefined {
  for (let i = items.length - 1; i >= 0; i--) if (items[i].kind === "text") return items[i].text;
  return undefined;
}

/** オフィスの吹き出しに出す「今していること」 */
export function activityOf(items: LogItem[]): string | undefined {
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.kind === "tool") return it.text;
    if (it.kind === "text") return clip(it.text.replace(/\s+/g, " "), 80);
  }
  return undefined;
}
