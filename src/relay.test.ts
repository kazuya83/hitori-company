import { describe, expect, it } from "vitest";
import { initialData } from "./data";
import { buildRelayGoal, deptNameOf, projectsToRelay } from "./workflow";
import type { AppData, Employee, Project } from "./types";

const emp = (id: string, name: string, departmentId?: string) => ({ id, name, kind: "manager", departmentId }) as Employee;
const project = (over: Partial<Project>): Project => ({ id: "p", title: "家計簿アプリ", goal: "g", managerId: "ios", status: "done", autoApprove: false, plan: [], createdAt: 0, updatedAt: 0, ...over });
const data = (projects: Project[]): AppData => ({
  ...initialData(),
  departments: [
    { id: "d1", name: "iOSアプリ開発部", icon: "code", color: "#000", order: 0, createdAt: 0 },
    { id: "d2", name: "YouTube投稿部", icon: "video", color: "#000", order: 1, createdAt: 0 },
  ],
  employees: [emp("ios", "高橋", "d1"), emp("yt", "伊藤", "d2")],
  projects,
});
const step = { managerId: "yt", goal: "できたアプリの紹介動画を作って YouTube に投稿して", autoApprove: true, shareFolder: true };

describe("部署間の連携", () => {
  it("引き継ぎ先があり、終わっていて、まだ引き継いでいないプロジェクトだけ引き継ぐ", () => {
    const d = data([
      project({ id: "a", relay: [step] }),
      project({ id: "b", relay: [step], status: "running" }),
      project({ id: "c", relay: [step], relayedTo: "x" }),
      project({ id: "e" }),
    ]);
    expect(projectsToRelay(d).map((p) => p.id)).toEqual(["a"]);
  });
  it("次の部署には、頼むこと・前の部署の最終報告（質問は除く）・作業フォルダを渡す", () => {
    const prev = project({ report: "アプリができました。\n```questions\n[{\"question\":\"次は？\",\"options\":[]}]\n```", relay: [step] });
    const d = data([prev]);
    const goal = buildRelayGoal(prev, step, d, "/work/家計簿");
    expect(goal.startsWith(step.goal)).toBe(true);
    expect(goal).toContain("iOSアプリ開発部からの引き継ぎ");
    expect(goal).toContain("アプリができました。");
    expect(goal).not.toContain("```questions");
    expect(goal).toContain("/work/家計簿");
    expect(deptNameOf(d, "yt")).toBe("YouTube投稿部");
    expect(deptNameOf(d, "nobody")).toBe("全社");
  });
});
