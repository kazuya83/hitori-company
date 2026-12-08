// タスクが終わったときの「報告」「引き継ぎ」の台本を作る
import type { Script, Step } from "./officeLife";
import type { AppData, Run } from "./types";

const short = (s: string, n = 18) => (s.length > n ? s.slice(0, n) + "…" : s);

export function buildScript(run: Run, data: AppData): Script | null {
  const task = data.tasks.find((t) => t.id === run.taskId);
  if (!task) return null;
  const steps: Step[] = [];
  // プロジェクトのタスクなら、マネージャーの席まで報告しに行く
  const project = task.projectId ? data.projects.find((p) => p.id === task.projectId) : undefined;
  const manager = project ? data.employees.find((e) => e.id === project.managerId) : undefined;
  if (manager && manager.id !== run.employeeId) {
    steps.push(
      { goto: "visit", personId: manager.id },
      { say: `${manager.name}さん、「${short(task.title)}」終わりました！`, ms: 2800, reply: { personId: manager.id, text: "お疲れさま、ありがとう！" } },
    );
  }
  // 次のタスクの担当に引き継ぎに行く（自分が続けて担当するときは行かない）
  const seen = new Set<string>();
  for (const next of data.tasks.filter((t) => t.dependsOn.includes(task.id))) {
    const who = data.employees.find((e) => e.id === next.assigneeId);
    if (!who || who.id === run.employeeId || seen.has(who.id)) continue;
    seen.add(who.id);
    steps.push(
      { goto: "visit", personId: who.id },
      { say: `${who.name}さん、「${short(next.title)}」お願いします！`, ms: 2800, reply: { personId: who.id, text: "了解です、引き継ぎます！" } },
    );
  }
  return steps.length ? { id: `script-${run.id}`, actorId: run.employeeId, steps } : null;
}
