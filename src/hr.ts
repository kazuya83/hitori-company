// 人事（採用の候補を出す）への指示と、返事の読み取り（画面に依存しない）
import { AGENTS } from "./agents";
import type { AgentId, AppData, Candidate, Employee } from "./types";
import { FACE_PRESETS, freeFace, nameKey, presetIndex, usedFaces } from "./faces";

export { FACE_PRESETS } from "./faces";

export const CANDIDATE_COLORS = ["#3e6ae1", "#e8735a", "#22a06b", "#8e5cf0", "#d99a00", "#e0457b", "#1aa3b5", "#6b7a90"];

export function buildHirePrompt(hr: Employee, request: string, data: AppData, opts: { max?: number; allowNone?: boolean } = {}): string {
  const team = data.employees
    .map((e) => `- ${e.name}（${e.kind === "manager" ? "マネージャー" : e.kind === "hr" ? "人事" : "社員"}）/ 役割: ${e.role || "なし"} / エージェント: ${AGENTS[e.agent].label}`)
    .join("\n");
  const agents = (Object.keys(AGENTS) as AgentId[])
    .filter((id) => data.settings.agents[id]?.enabled)
    .map((id) => `- "${id}": ${AGENTS[id].label}（${AGENTS[id].vendor}）`)
    .join("\n");
  // 社員や、ほかの採用の相談の候補が使っている顔は選ばせない（同じ顔の人がいないように）
  const taken = takenFaces(data);
  const faces = FACE_PRESETS.map((f, i) => (taken.has(i) ? "" : `${i}: ${f}`)).filter(Boolean);
  return [
    `あなたは「${hr.name}」という名前の、AI エージェント社員のチームの人事（採用担当）です。`,
    hr.instructions.trim() ? `# いつも守ること\n${hr.instructions.trim()}` : "",
    `# 相談\n${request.trim()}`,
    `# 今のチーム\n${team || "（まだいません）"}`,
    `# 使えるエージェント（agent に書く値）\n${agents}`,
    `# 顔写真（avatar に書く番号。この中から、候補ごとに違う番号を選ぶ）\n${faces.join("\n") || "（空いている顔写真がありません。avatar は 0 にしてください）"}`,
    `# やること
${
      opts.allowNone
        ? `相談に対して、今のチームに足りない役割があれば、その社員の候補を ${opts.max ?? 2} 人まで考えてください。今のチームで足りるなら、候補は 0 人（空の配列）にしてください。むやみに増やさないこと。`
        : opts.max
          ? `相談に合う社員の候補を ${opts.max} 人考えてください。今のチームに足りない役割を補うようにします。`
          : "相談に合う社員の候補を 2〜3 人考えてください。今のチームに足りない役割を補うようにします。"
    }ファイルは変えないでください。
- name: 日本語の名字（今のチームの人とも、ほかの候補とも重ならないように）。顔写真の人物に合う名前にする
- role: 役割（短く）
- instructions: その社員が毎回守ること（具体的に 2〜4 文。作業の進め方・品質の基準・報告のしかた）
- agent: 使えるエージェントの値から、役割に合うものを選ぶ
- model: 特に決めないなら空文字
- avatar: 顔写真の番号
- reason: この人をすすめる理由（1 文）

最後に、次の形の JSON を \`\`\`json のコードブロックで 1 つだけ出してください。
\`\`\`json
{ "candidates": [ { "name": "", "role": "", "instructions": "", "agent": "claude", "model": "", "avatar": 0, "reason": "" } ] }
\`\`\``,
  ]
    .filter(Boolean)
    .join("\n\n");
}

function extractJson(text: string): unknown {
  const blocks = [...text.matchAll(/```(?:json)?\s*([\s\S]*?)```/g)].map((m) => m[1]).reverse();
  const a = text.indexOf("{");
  const b = text.lastIndexOf("}");
  if (a >= 0 && b > a) blocks.push(text.slice(a, b + 1));
  for (const c of blocks) {
    try {
      return JSON.parse(c.trim());
    } catch {
      /* 次を試す */
    }
  }
  return null;
}

/** 人事の返事から候補を読み取る */
export function parseCandidates(text: string, data: AppData, opts: { allowNone?: boolean } = {}): Candidate[] | { error: string } {
  const json = extractJson(text) as { candidates?: unknown } | null;
  const list = Array.isArray(json) ? json : json?.candidates;
  if (opts.allowNone && Array.isArray(list) && list.length === 0) return [];
  if (!Array.isArray(list) || !list.length) return { error: "人事の返事から候補（JSON）を読み取れませんでした" };
  const enabled = (Object.keys(AGENTS) as AgentId[]).filter((id) => data.settings.agents[id]?.enabled);
  // 社員と、ほかの相談でまだ採用していない候補の名前・顔とは重ならないようにする
  const names = new Set([...data.employees.map((e) => nameKey(e.name)), ...pendingCandidates(data).map((c) => nameKey(c.name))]);
  const faces = takenFaces(data);
  const out: Candidate[] = [];
  for (const [i, raw] of list.slice(0, 5).entries()) {
    const r = (raw ?? {}) as Record<string, unknown>;
    let name = String(r.name ?? "").trim().replace(/さん$/, "");
    const role = String(r.role ?? "").trim();
    if (!name || !role) continue;
    // 名前が重なると、マネージャーの割り振りで区別できないので、番号を付ける
    let n = 2;
    const base = name;
    while (names.has(nameKey(name))) name = `${base}${n++}`;
    names.add(nameKey(name));
    const agent = enabled.includes(r.agent as AgentId) ? (r.agent as AgentId) : enabled[0] ?? "claude";
    // 選んだ顔が使われていたら、空いている顔にする（全部使われていたら、そのまま）
    const want = Number.isInteger(r.avatar) ? Math.abs(r.avatar as number) % FACE_PRESETS.length : i % FACE_PRESETS.length;
    const face = freeFace(faces, want) ?? want;
    faces.add(face);
    out.push({
      name: name.slice(0, 20),
      role: role.slice(0, 40),
      instructions: String(r.instructions ?? "").trim(),
      agent,
      model: typeof r.model === "string" ? r.model.trim() : "",
      // 権限は、設定の「社員を作るときの権限」にそろえる
      permissionMode: data.settings.defaultPermissionMode ?? "acceptEdits",
      avatar: `preset:${face}`,
      color: CANDIDATE_COLORS[(data.employees.length + i) % CANDIDATE_COLORS.length],
      reason: String(r.reason ?? "").trim(),
    });
  }
  return out.length ? out : { error: "候補がありませんでした" };
}

/** まだ採用していない候補（候補がそろった相談のもの） */
function pendingCandidates(data: AppData): Candidate[] {
  return data.hireRequests.filter((h) => h.status === "ready").flatMap((h) => h.candidates.filter((c) => !c.hiredId));
}

/** 社員と、まだ採用していない候補が使っている顔写真の番号 */
export function takenFaces(data: AppData): Set<number> {
  const s = new Set(usedFaces(data.employees).keys());
  for (const c of pendingCandidates(data)) {
    const i = presetIndex(c.avatar);
    if (i !== null) s.add(i);
  }
  return s;
}
