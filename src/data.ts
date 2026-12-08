import { dedupeFaces, FACE_COUNT } from "./faces";
import { toPermissionMode } from "./permissions";
import { defaultAgentSettings } from "./agents";
import { DEPT_ICONS, EMOJI_TO_DEPT_ICON } from "./icons";
import type { AgentId, AppData, Department, Employee, Run, Task } from "./types";

export const AVATAR_PRESET_COUNT = FACE_COUNT;

/** 1 人が同時に進められる仕事の数（1〜5。読めなければ 1） */
export const clampConcurrency = (v: unknown) => (Number.isInteger(v) ? Math.min(5, Math.max(1, v as number)) : 1);

export const initialData = (): AppData => ({
  version: 7,
  repositories: [],
  employees: [],
  departments: [],
  tasks: [],
  projects: [],
  schedules: [],
  hireRequests: [],
  runs: [],
  settings: { workspaceRoot: "", maxConcurrentPerEmployee: 1, agents: defaultAgentSettings(), subscriptionOnly: false, autoResume: true, defaultPermissionMode: "acceptEdits", office: { theme: "natural", extraIslands: 0 } },
});

/** 保存されていたデータを、いまの形にそろえる（前の版のデータも読めるように） */
export function migrate(raw: unknown): AppData {
  const base = initialData();
  if (!raw || typeof raw !== "object") return base;
  const d = raw as Record<string, any>;
  const agents = { ...base.settings.agents, ...(d.settings?.agents ?? {}) };
  // 1 版: settings.claudePath
  const oldPath = d.settings?.claudePath;
  if (typeof oldPath === "string" && oldPath.trim() && oldPath.trim() !== "claude" && !agents.claude.command)
    agents.claude = { ...agents.claude, command: oldPath.trim() };
  const employees: Employee[] = dedupeFaces((Array.isArray(d.employees) ? d.employees : []).map((e: any, i: number) => ({
    allowedTools: "",
    instructions: "",
    role: "",
    model: "",
    permissionMode: "acceptEdits",
    ...e,
    agent: (e.agent as AgentId) in agents ? e.agent : "claude",
    kind: e.kind === "manager" || e.kind === "hr" ? e.kind : "member",
    avatar: typeof e.avatar === "string" && e.avatar ? e.avatar : `preset:${i % AVATAR_PRESET_COUNT}`,
    color: e.color || "#3e6ae1",
    createdAt: typeof e.createdAt === "number" ? e.createdAt : i,
  })));
  const runs: Run[] = (Array.isArray(d.runs) ? d.runs : []).map((r: any) => ({ ...r, agent: r.agent ?? "claude", kind: r.kind ?? "task", taskId: r.taskId ?? "" }));
  const tasks: Task[] = (Array.isArray(d.tasks) ? d.tasks : []).map((t: any) => ({
    ...t,
    dependsOn: Array.isArray(t.dependsOn) ? t.dependsOn : [],
    autoStart: !!t.autoStart,
  }));
  // 前の版では部署のアイコンが絵文字だったので、アイコンのキーに置き換える
  const departments: Department[] = (Array.isArray(d.departments) ? d.departments : []).map((x: Department) => ({
    ...x,
    icon: x.icon && DEPT_ICONS[x.icon] ? x.icon : EMOJI_TO_DEPT_ICON[x.icon ?? ""] ?? "tag",
  }));
  const deptIds = new Set(departments.map((x) => x.id));
  const office = d.settings?.office ?? {};
  return {
    version: 7,
    repositories: Array.isArray(d.repositories) ? d.repositories : [],
    employees: employees.map((e) => (e.departmentId && !deptIds.has(e.departmentId) ? { ...e, departmentId: undefined } : e)),
    departments,
    tasks,
    projects: Array.isArray(d.projects) ? d.projects : [],
    schedules: Array.isArray(d.schedules) ? d.schedules : [],
    hireRequests: Array.isArray(d.hireRequests) ? d.hireRequests : [],
    runs,
    settings: {
      workspaceRoot: typeof d.settings?.workspaceRoot === "string" ? d.settings.workspaceRoot : "",
      maxConcurrentPerEmployee: clampConcurrency(d.settings?.maxConcurrentPerEmployee),
      office: {
        theme: ["natural", "modern", "cafe", "wa", "night"].includes(office.theme) ? office.theme : "natural",
        extraIslands: Number.isInteger(office.extraIslands) ? Math.max(0, office.extraIslands) : 0,
      },
      agents,
      subscriptionOnly: typeof d.settings?.subscriptionOnly === "boolean" ? d.settings.subscriptionOnly : false,
      // 中断した作業は、自動で再開するのが基本（version 6 までのデータは、オフでもオンにする）
      defaultPermissionMode: toPermissionMode(d.settings?.defaultPermissionMode),
      autoResume: (d.version ?? 0) >= 7 ? d.settings?.autoResume !== false : true,
    },
  };
}
