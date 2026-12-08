// オフィスの中で社員が歩いたり、話したり、休憩したりする動き。
// 道順は、机を突き抜けないように通路（横の通路 → 縦の通路 → 横の通路）を通る。
import type { Pt } from "./iso";

export interface Place {
  x: number;
  y: number;
  /** その場所から出入りする横の通路の y */
  aisleY: number;
}

const same = (a: Pt, b: Pt) => Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6;

/** from から to までの道順（世界の座標の点の並び） */
export function route(from: Place, to: Place, aisleXs: number[], loungeAisleX: number): Pt[] {
  const pts: Pt[] = [{ x: from.x, y: from.y }, { x: from.x, y: from.aisleY }];
  if (Math.abs(from.aisleY - to.aisleY) > 1e-6) {
    // ラウンジ・マネージャーの机（右側）に出入りするときは、ラウンジの手前の縦の通路を通る
    const rightSide = from.x > loungeAisleX || to.x > loungeAisleX;
    const mid = (from.x + to.x) / 2;
    const vx = rightSide ? loungeAisleX : [...aisleXs, loungeAisleX].reduce((a, b) => (Math.abs(b - mid) < Math.abs(a - mid) ? b : a));
    pts.push({ x: vx, y: from.aisleY }, { x: vx, y: to.aisleY });
  }
  pts.push({ x: to.x, y: to.aisleY }, { x: to.x, y: to.y });
  return pts.filter((p, i) => i === 0 || !same(p, pts[i - 1]));
}

export const pathLength = (pts: Pt[]) => pts.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - pts[i].x, p.y - pts[i].y), 0);

/** 道順に沿って d だけ進んだ位置と、残りの道順 */
export function advance(pos: Pt, path: Pt[], d: number): { pos: Pt; path: Pt[] } {
  let p = { ...pos };
  const rest = path.slice();
  let left = d;
  while (rest.length && left > 0) {
    const t = rest[0];
    const dist = Math.hypot(t.x - p.x, t.y - p.y);
    if (dist <= left) {
      p = { ...t };
      left -= dist;
      rest.shift();
    } else {
      p = { x: p.x + ((t.x - p.x) / dist) * left, y: p.y + ((t.y - p.y) / dist) * left };
      left = 0;
    }
  }
  return { pos: p, path: rest };
}

/** 動きの台本の 1 手 */
export type Step =
  | { goto: "desk" }
  | { goto: "visit"; personId: string }
  | { say: string; ms: number; reply?: { personId: string; text: string } };

export interface Script {
  id: string;
  actorId: string;
  steps: Step[];
}

/** 休憩中のようす（アイコンのキーと、マウスを重ねたときの説明） */
export const LOUNGE_LINES: { icon: string; text: string }[] = [
  { icon: "coffee", text: "ひと休み…" },
  { icon: "phone", text: "スマホ見てます" },
  { icon: "cookie", text: "おやつタイム" },
  { icon: "moon", text: "うとうと…" },
  { icon: "headphones", text: "音楽を聴いています" },
  { icon: "book", text: "マンガを読んでいます" },
];
