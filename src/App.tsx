import { useState } from "react";
import { PanelLeftClose, PanelLeftOpen, Building, ChartColumn, ClipboardList, FolderKanban, Ic, Repeat, ScrollText, Settings, UserRoundSearch, Users, type IconType } from "./icons";
import { isTauri } from "./backend";
import { ResumeBanner } from "./components/ResumeBanner";
import { pendingAttention } from "./attention";
import { useStore } from "./store";
import OfficeView from "./components/OfficeView";
import EmployeesView from "./components/EmployeesView";
import TasksView from "./components/TasksView";
import LogsView from "./components/LogsView";
import CostView from "./components/CostView";
import SettingsView from "./components/SettingsView";
import ProjectsView from "./components/ProjectsView";
import SchedulesView from "./components/SchedulesView";
import HiringView from "./components/HiringView";

export type Page = "office" | "projects" | "schedules" | "hiring" | "employees" | "tasks" | "logs" | "cost" | "settings";

const NAV: { key: Page; label: string; icon: IconType }[] = [
  { key: "office", label: "オフィス", icon: Building },
  { key: "projects", label: "プロジェクト", icon: FolderKanban },
  { key: "schedules", label: "定期タスク", icon: Repeat },
  { key: "employees", label: "社員", icon: Users },
  { key: "hiring", label: "人事・採用", icon: UserRoundSearch },
  { key: "tasks", label: "タスク", icon: ClipboardList },
  { key: "logs", label: "ログ・履歴", icon: ScrollText },
  { key: "cost", label: "トークン・使用量", icon: ChartColumn },
  { key: "settings", label: "設定", icon: Settings },
];

export default function App() {
  const { state, busyEmployeeIds } = useStore();
  const [page, setPage] = useState<Page>("office");
  // 左のメニューを閉じて、アイコンだけにする（開け閉めは覚えておく）
  const [collapsed, setCollapsedState] = useState(() => localStorage.getItem("agent-office-sidebar") === "collapsed");
  const setCollapsed = (v: boolean) => {
    setCollapsedState(v);
    localStorage.setItem("agent-office-sidebar", v ? "collapsed" : "open");
  };
  const [focusRunId, setFocusRunId] = useState<string | null>(null);
  const [focusProjectId, setFocusProjectId] = useState<string | null>(null);
  const openProject = (id: string) => {
    setFocusProjectId(id);
    setPage("projects");
  };

  const openLog = (runId: string) => {
    setFocusRunId(runId);
    setPage("logs");
  };

  // 計画の確認待ちと、答えていない質問・許可されずに止まった操作（プロジェクトのもの）
  const reviewCount =
    state.data.projects.filter((p) => p.status === "review").length + pendingAttention(state.data).filter((a) => a.run.projectId).length;
  const candidateCount = state.data.hireRequests.filter((h) => h.status === "ready" && h.candidates.some((c) => !c.hiredId)).length;
  if (!state.loaded) return <div className="loading">読み込み中…</div>;

  return (
    <div className="app">
      <nav className={`sidebar ${collapsed ? "collapsed" : ""}`}>
        <div className="brand">
          <span className="brand-icon"><Ic icon={Building} size={20} /></span>
          {!collapsed && <span className="brand-name">ひとりカンパニー</span>}
          <button
            className="icon-btn sidebar-toggle"
            onClick={() => setCollapsed(!collapsed)}
            title={collapsed ? "メニューを開く" : "メニューを閉じる"}
            aria-label={collapsed ? "メニューを開く" : "メニューを閉じる"}
          >
            <Ic icon={collapsed ? PanelLeftOpen : PanelLeftClose} size={17} />
          </button>
        </div>
        {NAV.map((n) => {
          const badge =
            n.key === "office" ? { n: busyEmployeeIds.size, warn: false, title: "作業中" }
            : n.key === "projects" ? { n: reviewCount, warn: true, title: "計画の確認待ち・対応が必要なこと" }
            : n.key === "hiring" ? { n: candidateCount, warn: true, title: "採用の候補" }
            : null;
          return (
            <button
              key={n.key}
              className={`nav-item ${page === n.key ? "active" : ""}`}
              onClick={() => setPage(n.key)}
              title={collapsed ? n.label : undefined}
              aria-label={n.label}
            >
              <span className="nav-icon">
                <Ic icon={n.icon} size={17} />
                {collapsed && badge && badge.n > 0 && <span className={`nav-dot ${badge.warn ? "warn" : ""}`}>{badge.n}</span>}
              </span>
              {!collapsed && n.label}
              {!collapsed && badge && badge.n > 0 && (
                <span className={`nav-badge ${badge.warn ? "warn" : ""}`} title={badge.title}>{badge.n}</span>
              )}
            </button>
          );
        })}
        {!isTauri && !collapsed && <div className="mock-note">ブラウザ確認モード：実行は偽物です</div>}
      </nav>
      <main className="main">
        <ResumeBanner />
        {page === "office" && <OfficeView onOpenLog={openLog} onGo={setPage} onOpenProject={openProject} />}
        {page === "schedules" && <SchedulesView onOpenProject={openProject} onOpenLog={openLog} />}
        {page === "hiring" && <HiringView onOpenLog={openLog} />}
        {page === "projects" && <ProjectsView onOpenLog={openLog} focusId={focusProjectId} onFocus={setFocusProjectId} />}
        {page === "employees" && <EmployeesView />}
        {page === "tasks" && <TasksView onOpenLog={openLog} />}
        {page === "logs" && <LogsView focusRunId={focusRunId} onFocus={setFocusRunId} />}
        {page === "cost" && <CostView />}
        {page === "settings" && <SettingsView />}
      </main>
    </div>
  );
}
