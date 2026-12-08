// 使えるエージェント（各社の CLI）と、その起動のしかた。
// どの CLI も、このパソコンでその CLI にログインした状態で動く。使える契約や料金は、それぞれのサービスの決まりに従う。
import type { AgentId, AgentSettings, PermissionMode } from "./types";

export interface AgentInfo {
  id: AgentId;
  label: string;
  vendor: string;
  defaultCmd: string;
  /** 指示を引数で渡す（そうでなければ標準入力） */
  promptArg?: boolean;
  modelHints: string[];
  loginHint: string;
  /** サブスクリプションで動かすために、子プロセスから外す環境変数 */
  apiKeyEnv: string[];
}

export const AGENTS: Record<AgentId, AgentInfo> = {
  claude: {
    id: "claude",
    label: "Claude Code",
    vendor: "Anthropic",
    defaultCmd: "claude",
    modelHints: ["opus", "sonnet", "haiku", "claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"],
    loginHint: "ターミナルで claude を起動し、/login でログインしておきます。使える契約や料金は、Anthropic の決まりに従います。",
    apiKeyEnv: ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"],
  },
  codex: {
    id: "codex",
    label: "Codex CLI",
    vendor: "OpenAI",
    defaultCmd: "codex",
    modelHints: [],
    loginHint: "ターミナルで codex login を実行し、ログインしておきます。使える契約や料金は、OpenAI の決まりに従います。",
    apiKeyEnv: ["OPENAI_API_KEY", "CODEX_API_KEY"],
  },
  gemini: {
    id: "gemini",
    label: "Gemini CLI",
    vendor: "Google",
    defaultCmd: "gemini",
    modelHints: [],
    loginHint: "ターミナルで gemini を起動し、Google アカウントでログインしておきます。",
    apiKeyEnv: ["GEMINI_API_KEY", "GOOGLE_API_KEY"],
  },
  cursor: {
    id: "cursor",
    label: "Cursor CLI",
    vendor: "Cursor",
    defaultCmd: "cursor-agent",
    promptArg: true,
    modelHints: ["auto"],
    loginHint: "ターミナルで cursor-agent login を実行し、Cursor のアカウントでログインしておきます。",
    apiKeyEnv: ["CURSOR_API_KEY"],
  },
};

export const AGENT_IDS = Object.keys(AGENTS) as AgentId[];

export const defaultAgentSettings = (): Record<AgentId, AgentSettings> => ({
  claude: { enabled: true, command: "", model: "" },
  codex: { enabled: false, command: "", model: "" },
  gemini: { enabled: false, command: "", model: "" },
  cursor: { enabled: false, command: "", model: "" },
});

export const agentCommand = (id: AgentId, s?: AgentSettings) => s?.command.trim() || AGENTS[id].defaultCmd;

export interface BuildOptions {
  prompt: string;
  model?: string;
  mode: PermissionMode;
  allowedTools?: string[];
  sessionId?: string;
}

export interface Invocation {
  args: string[];
  /** 標準入力で渡す指示（引数で渡すときは undefined） */
  stdin?: string;
}

/** セッション ID はそのまま引数に入るので、形を確かめる */
export const isSafeSessionId = (s: string) => /^[A-Za-z0-9_.:-]{1,128}$/.test(s);

/** CLI ごとの起動引数を作る（権限の考え方は Worktree Kanban に合わせる） */
export function buildInvocation(agent: AgentId, o: BuildOptions): Invocation {
  const model = o.model?.trim();
  const sid = o.sessionId && isSafeSessionId(o.sessionId) ? o.sessionId : undefined;
  if (o.sessionId && !sid) throw new Error("会話の ID が不正です");
  switch (agent) {
    case "claude": {
      const args = ["-p", "--output-format", "stream-json", "--verbose"];
      if (model) args.push("--model", model);
      if (o.mode !== "default") args.push("--permission-mode", o.mode);
      const tools = (o.allowedTools ?? []).map((t) => t.trim()).filter(Boolean);
      if (tools.length) args.push("--allowedTools", tools.join(","));
      if (sid) args.push("--resume", sid);
      return { args, stdin: o.prompt };
    }
    case "codex": {
      const args = ["exec"];
      if (sid) args.push("resume");
      args.push("--json", "--skip-git-repo-check");
      if (o.mode === "bypassPermissions") args.push("--dangerously-bypass-approvals-and-sandbox");
      else args.push("-c", `sandbox_mode=${o.mode === "plan" ? "read-only" : "workspace-write"}`);
      if (model) args.push("-m", model);
      if (sid) args.push(sid);
      args.push("-");
      return { args, stdin: o.prompt };
    }
    case "gemini": {
      const approval = { plan: "plan", bypassPermissions: "yolo", acceptEdits: "auto_edit", default: "default" }[o.mode];
      const args = ["--output-format", "stream-json", "--skip-trust", "--approval-mode", approval];
      if (model) args.push("-m", model);
      if (sid) args.push("--resume", sid);
      return { args, stdin: o.prompt };
    }
    case "cursor": {
      const args = ["-p", "--output-format", "stream-json", "--trust"];
      if (o.mode === "plan") args.push("--mode", "plan");
      else if (o.mode === "bypassPermissions") args.push("--force", "--approve-mcps");
      else args.push("--force");
      if (model) args.push("--model", model);
      if (sid) args.push("--resume", sid);
      // 「-」で始まる指示はオプションと間違われるので、先頭に空白を入れる
      args.push(o.prompt.startsWith("-") ? ` ${o.prompt}` : o.prompt);
      return { args };
    }
  }
}
