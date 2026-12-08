import { describe, expect, it } from "vitest";
import { initialData } from "./data";
import { goalWithContext, planLines } from "./workflow";
import type { AppData, Employee, Project } from "./types";

const data: AppData = { ...initialData(), employees: [{ id: "a", name: "佐藤" } as Employee, { id: "b", name: "鈴木" } as Employee] };
const plan = [
  { key: "t1", title: "実装する", prompt: "", assigneeId: "a", after: [] },
  { key: "t2", title: "テストを書く", prompt: "", assigneeId: "a", after: ["t1"] },
];
const project = (over: Partial<Project>): Project => ({ id: "p", title: "P", goal: "ログイン画面を作る", managerId: "m", status: "review", autoApprove: false, plan, createdAt: 0, updatedAt: 0, ...over });

describe("計画の立て直しの意見", () => {
  it("計画を、担当と順番のわかる行にする", () => {
    expect(planLines(plan, data)).toEqual(["1. 実装する（担当: 佐藤）", "2. テストを書く（担当: 佐藤・1 のあと）"]);
  });
  it("マネージャーへの目標に、前の計画と意見（必ず反映する）が入る", () => {
    const g = goalWithContext(project({ planFeedback: [{ text: "古い意見", previousPlan: [], at: 1 }, { text: "テストは別の人にして", previousPlan: planLines(plan, data), at: 2 }] }), data);
    expect(g.startsWith("ログイン画面を作る")).toBe(true);
    expect(g).toContain("1. 実装する（担当: 佐藤）");
    expect(g).toContain("必ず反映すること）\nテストは別の人にして");
    expect(g).toContain("- 古い意見");
  });
  it("意見がなければ、目標だけ", () => {
    expect(goalWithContext(project({}), data)).toBe("ログイン画面を作る");
  });
});
