import type { Question } from "./questions";
export type PermissionMode = "default" | "acceptEdits" | "plan" | "bypassPermissions";

export type AgentId = "claude" | "codex" | "gemini" | "cursor";

/** エージェントごとの設定（アプリ全体で 1 つ。社員ごとには持たない） */
export interface AgentSettings {
  enabled: boolean;
  /** 空なら既定のコマンド名（claude / codex / gemini / cursor-agent） */
  command: string;
  /** 空なら CLI の既定のモデル */
  model: string;
}

/** member = 社員 / manager = タスクを割り振る / hr = 人事（採用の候補を出す） */
export type EmployeeKind = "member" | "manager" | "hr";

export interface Employee {
  id: string;
  /** manager はタスクを分けて社員に割り振る */
  kind: EmployeeKind;
  name: string;
  role: string;
  /** 役割に合わせた指示（毎回のタスクの前に渡す） */
  instructions: string;
  agent: AgentId;
  /** 空ならエージェントの設定のモデル */
  model: string;
  /** 空なら、作業フォルダの置き場所の下に自動で作る（社員/名前） */
  workdir: string;
  permissionMode: PermissionMode;
  /** Claude Code だけ。カンマ区切り。例: "Read,Edit,Bash(git:*)" */
  allowedTools: string;
  /** "preset:3" か、自分で入れた画像（data URL） */
  avatar: string;
  /** 所属する部署（なければ未所属） */
  departmentId?: string;
  /** ステータスの枠などに使う色 */
  color: string;
  createdAt: number;
}

export type TaskStatus = "todo" | "running" | "done" | "failed";

export interface Task {
  id: string;
  title: string;
  prompt: string;
  assigneeId: string | null;
  status: TaskStatus;
  createdAt: number;
  updatedAt: number;
  lastRunId?: string;
  /** マネージャーの計画から作ったタスク */
  projectId?: string;
  /** 前のタスク（これがすべて完了したら始められる。結果を引き継ぐ） */
  dependsOn: string[];
  /** 始められるようになったら（前のタスクが終わり、担当の手が空いたら）自動で始める */
  autoStart: boolean;
  /** 定期タスクから作ったタスク */
  scheduleId?: string;
  /** プロジェクトを中止・失敗のあとに続けたとき、終わらなかったので見送ったタスク */
  superseded?: boolean;
  /**
   * 順番が来たら、今の会話の続きとして送る指示（質問の答え・許可して続ける・中断からの再開）。
   * 担当が作業中なら、手が空くのを待つ
   */
  queuedFollowUp?: { text: string; mode?: PermissionMode };
}

export interface Usage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export type RunStatus = "running" | "success" | "error" | "cancelled";

export type RunKind = "task" | "plan" | "report" | "hire";

export interface Run {
  id: string;
  /** task = ふつうのタスク / plan = マネージャーの計画 / report = マネージャーの最終報告 */
  kind: RunKind;
  /** kind が task のときだけ入る */
  taskId: string;
  projectId?: string;
  /** kind が hire のとき、人事への相談の ID */
  hireRequestId?: string;
  /** 実行したときのタスク名（タスクを消しても履歴に残す） */
  taskTitle: string;
  employeeId: string;
  agent: AgentId;
  /** 追加の指示（続きから）のとき true */
  followUp: boolean;
  prompt: string;
  startedAt: number;
  endedAt?: number;
  status: RunStatus;
  sessionId?: string;
  model?: string;
  /** API の定価で計算した参考値（Claude Code だけが出す）。サブスクリプションでは請求されない */
  costUsd: number;
  usage: Usage;
  numTurns?: number;
  resultText?: string;
  errorMessage?: string;
  /** 返事に含まれていた、依頼した人への質問（1 問 1 答で答える） */
  questions?: Question[];
  /** 質問に答えた */
  answered?: boolean;
  /** 許可されずに断られた操作（「許可して続ける」で続けられる） */
  denials?: string[];
  /** 断られた操作を許可して続けた */
  denialsHandled?: boolean;
  /** アプリが途中で閉じて（落ちて）中断した */
  interrupted?: boolean;
  /** 中断したものを、再開した・そのままにすると決めた */
  interruptHandled?: boolean;
}

/** マネージャーが立てた計画の 1 件（承認するとタスクになる） */
export interface PlanItem {
  key: string;
  title: string;
  prompt: string;
  assigneeId: string | null;
  /** 前の計画の key */
  after: string[];
}

export type ProjectStatus = "staffing" | "planning" | "review" | "running" | "reporting" | "done" | "failed" | "cancelled";

export interface Project {
  id: string;
  title: string;
  goal: string;
  managerId: string;
  status: ProjectStatus;
  /** 計画ができたら承認なしで始める */
  autoApprove: boolean;
  plan: PlanItem[];
  planSummary?: string;
  planRunId?: string;
  reportRunId?: string;
  report?: string;
  error?: string;
  createdAt: number;
  updatedAt: number;
  /** 定期タスクから作ったプロジェクト */
  scheduleId?: string;
  /** 計画の前に、人事に足りない社員を雇ってもらう */
  autoHire?: boolean;
  /** 自動の採用の相談 */
  hireRequestId?: string;
  /** git で管理する（なければ、社員ごとの作業フォルダで動く） */
  git?: ProjectGit;
  /** git を使わないプロジェクトの共有フォルダ（メンバー全員がここで作業する） */
  folder?: string;
  /** 最終報告のあとに頼んだ追加の指示（続きの回ごと） */
  followUps?: { text: string; at: number; /** 進めている途中で出した変更の指示 */ change?: boolean }[];
  /** 前の回までの最終報告 */
  history?: { round: number; report: string; at: number }[];
  /** 部署間の連携: 終わったら、順番に次の部署のマネージャーへ引き継ぐ */
  relay?: RelayStep[];
  /** 引き継ぎ元のプロジェクト（前の部署） */
  relayFrom?: string;
  /** 引き継いだ先のプロジェクト（次の部署） */
  relayedTo?: string;
  /** 定期タスクの計画を確認してもらうためのプロジェクト（OK すると、計画を定期タスクに保存する。タスクは作らない） */
  planFor?: string;
  /** 計画の立て直しを頼んだときの意見（なぜダメか・何をしてほしいか）と、そのときの計画 */
  planFeedback?: PlanFeedback[];
}

export interface PlanFeedback {
  /** なぜこの計画がダメで、何をしてほしいか */
  text: string;
  /** 立て直しを頼んだときの計画（「1. 仕様を整理する（担当: 佐藤）」のような行） */
  previousPlan: string[];
  at: number;
}

/** 部署間の連携の 1 段（例: iOS アプリ開発部が作ったアプリを、YouTube 投稿部が紹介動画にして投稿する） */
export interface RelayStep {
  /** 引き継ぐ先のマネージャー */
  managerId: string;
  /** 次の部署に頼むこと（前の部署の最終報告をいっしょに渡す） */
  goal: string;
  /** 計画ができたら確認せずに始める */
  autoApprove: boolean;
  /** 前の部署と同じ作業フォルダで作業する（作ったものをそのまま使える） */
  shareFolder: boolean;
}

/** 登録した git のリポジトリ */
export interface Repository {
  id: string;
  name: string;
  /** パソコンの中のリポジトリのフォルダ */
  path: string;
  /** プロジェクトのブランチを作る元のブランチ（main など） */
  baseBranch: string;
  createdAt: number;
}

/** プロジェクトの git（プロジェクトごとに作業フォルダ＝worktree とブランチを作る） */
export interface ProjectGit {
  repoId: string;
  branch: string;
  baseBranch: string;
  /** プロジェクト専用の作業フォルダ（git worktree） */
  worktree: string;
  /** タスクが終わるたびに変更をコミットする */
  autoCommit: boolean;
  status: "creating" | "ready" | "error" | "removed";
  error?: string;
  pushedAt?: number;
  mergedAt?: number;
}

/** 繰り返し: 毎日 / 毎週（曜日。0 = 日曜） / 〇時間ごと */
export type Frequency =
  | { type: "daily"; time: string }
  | { type: "weekly"; days: number[]; time: string }
  | { type: "hourly"; every: number }
  /** 毎月 day 日（31 なら月末。その月にない日は月末にする） */
  | { type: "monthly"; day: number; time: string };

/** 定期タスク（決まった時刻に、タスクかプロジェクトを作る） */
export interface Schedule {
  id: string;
  title: string;
  /** task = 担当の社員に頼む / project = マネージャーに目標を渡す */
  target: "task" | "project";
  /** task なら担当の社員、project ならマネージャー */
  employeeId: string;
  /** task なら頼む内容、project なら目標 */
  prompt: string;
  /** project のとき、計画を確認せずに始める */
  autoApprove: boolean;
  /** 繰り返し（1 つ目） */
  frequency: Frequency;
  /** 2 つ目からの繰り返し（「平日 9:00 と 18:00、土日は 10:00」のように、いくつも決められる） */
  extraFrequencies?: Frequency[];
  enabled: boolean;
  /** アプリを閉じていて時刻を過ぎたら、開いたときに 1 回だけ実行する */
  catchUp: boolean;
  nextRunAt: number;
  lastRunAt?: number;
  /** 人事に、足りない社員を自動で雇ってもらう（タスクなら、担当がいないときに担当を雇う） */
  autoHire?: boolean;
  /** 前回うまく実行できなかった理由 */
  lastError?: string;
  /** プロジェクトのとき、使うリポジトリ（なければ git を使わない） */
  repoId?: string;
  /** プロジェクトのとき、終わったら次の部署へ引き継ぐ（部署間の連携） */
  relay?: RelayStep[];
  /**
   * プロジェクトのときの計画のしかた。
   * fixed = 最初にマネージャーが立てた計画を確認して OK したら、毎回その計画で実行する / each = 毎回マネージャーが計画を立てる
   */
  planMode?: "fixed" | "each";
  /** OK した計画（fixed のとき、毎回この計画でタスクを作る） */
  approvedPlan?: { items: PlanItem[]; summary?: string; at: number };
  /** 確認してもらうための計画を立てているプロジェクト */
  planProjectId?: string;
  /** エージェントが作業の中で解析して、実行する時刻を自動で変えてよい */
  autoReschedule?: boolean;
  /** 自動で時刻を変えた記録（新しいものが最後） */
  rescheduleLog?: { at: number; before: Frequency[]; after: Frequency[]; reason: string; runId: string }[];
  createdAt: number;
}

/** 人事が出した採用の候補 */
export interface Candidate {
  name: string;
  role: string;
  instructions: string;
  agent: AgentId;
  model: string;
  permissionMode: PermissionMode;
  avatar: string;
  color: string;
  reason: string;
  /** 採用した社員の ID */
  hiredId?: string;
}

/** 人事への採用の相談 */
export interface HireRequest {
  id: string;
  hrId: string;
  request: string;
  status: "thinking" | "ready" | "failed";
  candidates: Candidate[];
  runId?: string;
  error?: string;
  createdAt: number;
  /** 自動で雇う（候補の上から maxHires 人を採用する） */
  auto?: boolean;
  maxHires?: number;
  /** 足りていれば候補を出さなくてよい */
  allowNone?: boolean;
  /** 採用した社員の作業フォルダと部署 */
  workdir?: string;
  departmentId?: string;
  /** このプロジェクト・定期タスクのための採用 */
  projectId?: string;
  scheduleId?: string;
}

/** 部署（同じ部署の人は、オフィスで近くに座る） */
export interface Department {
  id: string;
  name: string;
  /** アイコンのキー（icons.tsx の DEPT_ICONS） */
  icon: string;
  color: string;
  /** オフィスで並べる順番 */
  order: number;
  /** この部署のプロジェクトでいつも使うリポジトリ */
  repoId?: string;
  createdAt: number;
}

export type OfficeThemeId = "natural" | "modern" | "cafe" | "wa" | "night";

export interface OfficeSettings {
  theme: OfficeThemeId;
  /** 自動で決まる数に、さらに足す机の島（4 席）の数 */
  extraIslands: number;
}

export interface Settings {
  /** 作業フォルダの置き場所（空なら ~/AgentOffice）。社員・プロジェクトのフォルダはこの下に自動で作る */
  workspaceRoot: string;
  /** 1 人が同時に進められる仕事の数（1〜5） */
  maxConcurrentPerEmployee: number;
  office: OfficeSettings;
  agents: Record<AgentId, AgentSettings>;
  /** API キーの環境変数を外して、ログイン中のサブスクリプションで動かす */
  subscriptionOnly: boolean;
  /** 社員を作るとき（人事の候補・自動の採用も）に最初から入る権限 */
  defaultPermissionMode: PermissionMode;
  /** 起動したときに、前回アプリが途中で閉じて中断した作業を自動で再開する */
  autoResume: boolean;
}

export interface AppData {
  version: 7;
  repositories: Repository[];
  employees: Employee[];
  departments: Department[];
  tasks: Task[];
  projects: Project[];
  schedules: Schedule[];
  hireRequests: HireRequest[];
  runs: Run[];
  settings: Settings;
}

export const emptyUsage = (): Usage => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
