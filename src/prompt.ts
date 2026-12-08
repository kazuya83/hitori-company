import type { Employee, Task } from "./types";
import type { Handoff } from "./workflow";
import { QUESTIONS_INSTRUCTION } from "./questions";

/** 社員の役割と指示を、タスクの前に付けて 1 つのプロンプトにする。前のタスクの結果があれば引き継ぐ */
export function buildPrompt(e: Employee, t: Task, ctx: { goal?: string; handoffs?: Handoff[]; manager?: string; extra?: string } = {}): string {
  const parts = [`あなたは「${e.name}」という名前の AI エージェント社員です。`];
  if (e.role.trim()) parts.push(`役割: ${e.role.trim()}`);
  if (e.instructions.trim()) parts.push(`# いつも守ること\n${e.instructions.trim()}`);
  if (ctx.goal?.trim()) parts.push(`# チーム全体の目標\n${ctx.goal.trim()}`);
  if (ctx.handoffs?.length)
    parts.push(
      "# 引き継ぎ（前のタスクの担当からの報告）\n" +
        ctx.handoffs.map((h) => `## ${h.title}（${h.from} さん）\n${h.result}`).join("\n\n"),
    );
  parts.push(`# 今回のタスク: ${t.title.trim()}\n${t.prompt.trim() || t.title.trim()}`);
  parts.push("終わったら、やったことと結果を短くまとめて報告してください。");
  // プロジェクトのタスクでは、依頼した人への質問・確認はマネージャーがまとめて行う
  parts.push(ctx.manager ? managerAsksInstruction(ctx.manager) : QUESTIONS_INSTRUCTION);
  // 定期タスクの時刻を見直してよいとき、など
  if (ctx.extra?.trim()) parts.push(ctx.extra.trim());
  return parts.join("\n\n");
}

export const splitTools = (s: string) =>
  s.split(/[,\n]/).map((t) => t.trim()).filter(Boolean);

/** プロジェクトのメンバーへ: 依頼した人には直接聞かず、確認したいことは報告に書く（マネージャーがまとめて聞く） */
export const managerAsksInstruction = (manager: string) =>
  [
    `依頼した人への質問や確認は、マネージャーの ${manager} さんがまとめて行います。あなたは依頼した人に直接質問しないでください（質問のコードブロックも書かないでください）。`,
    "迷うところは、チーム全体の目標に合うように妥当な方を選んで進めてください。",
    "依頼した人に確認してほしいこと（あなたが決めたこと・選べなかったこと）があれば、報告の最後に「## 確認してほしいこと」として箇条書きで書いてください。",
  ].join("\n");
