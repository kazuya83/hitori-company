import { colsFor } from "./seating";
import { OFFICE_THEMES, type OfficeTheme } from "./officeThemes";

// 斜め上から見下ろした（アイソメトリックの）オフィスを描くための計算。
// 世界の座標は x（右下へ）・y（左下へ）・z（上へ）で、単位はおよそ 1m。
export const TILE = 46;
const COS = Math.cos(Math.PI / 6);
const SIN = 0.5;

export interface Pt {
  x: number;
  y: number;
}

export const project = (x: number, y: number, z = 0): Pt => ({ x: (x - y) * COS * TILE, y: (x + y) * SIN * TILE - z * TILE });

export const poly = (pts: [number, number, number][], o: Pt) =>
  pts.map(([x, y, z]) => {
    const p = project(x, y, z);
    return `${(p.x + o.x).toFixed(1)},${(p.y + o.y).toFixed(1)}`;
  }).join(" ");

/** #rrggbb を明るさ f 倍にする */
export function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v * f)));
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => c(v).toString(16).padStart(2, "0")).join("")}`;
}

/** 床に置く物（描く順番を決めるため、奥行きを持つ） */
export interface Solid {
  key: string;
  /** 小さいほど奥（先に描く） */
  depth: number;
  kind: "box" | "plant" | "laptop" | "glow" | "roundTable" | "personBody" | "personArms";
  x: number;
  y: number;
  z: number;
  w: number;
  d: number;
  h: number;
  color: string;
  /** ノートPC の画面の向き（+1 = 手前向きで画面が見える / -1 = 奥向き） */
  facing?: 1 | -1;
  seatId?: string;
  className?: string;
}

export const box = (key: string, x: number, y: number, z: number, w: number, d: number, h: number, color: string, className?: string): Solid => ({
  key, kind: "box", x, y, z, w, d, h, color, className, depth: x + w / 2 + y + d / 2 + z * 0.01,
});

export interface Seat {
  id: string;
  /** 頭の位置（顔写真を置く所） */
  head: { x: number; y: number; z: number };
  /** 座面の真ん中（体を描く所） */
  sit: { x: number; y: number };
  /** キーボードの位置（手を置く所） */
  keys: { x: number; y: number; z: number };
  /** front = 手前を向いて座る（顔が見える） / back = 奥を向いて座る（後ろ姿） */
  facing: "front" | "back";
  /** 席を立ったときに立つ所（椅子の横） */
  stand: { x: number; y: number };
  /** その席から出入りする横の通路の y */
  aisleY: number;
  /** 床の位置（作業中に光らせる所） */
  floor: { x: number; y: number };
}

export interface OfficeLayout {
  width: number;
  depth: number;
  wallHeight: number;
  solids: Solid[];
  seats: Seat[];
  /** マネージャーの席（ラウンジの手前の大きな机） */
  managerSeats: Seat[];
  /** 休憩スペースで座る・立つ所 */
  loungeSpots: { x: number; y: number; sit: boolean; aisleY: number }[];
  /** 縦の通路の x（島と島のあいだ） */
  aisleXs: number[];
  /** ラウンジの手前の縦の通路の x */
  loungeAisleX: number;
  rug: { x: number; y: number; w: number; d: number };
  /** 机の島の位置（部署の区画を描くため） */
  islandRects: { x: number; y: number; w: number; d: number }[];
  windows: { wall: "back" | "left"; from: number; to: number }[];
}

const DESK_W = 1.5;
const DESK_D = 0.75;
const DESK_Z = 0.72;
const ISLAND_PITCH_X = 4.3;
const ISLAND_PITCH_Y = 4.3;
const X0 = 1.8;
const Y0 = 2.0;
const MUG_COLORS = ["#e8735a", "#4f7cff", "#f2c14e", "#22a06b", "#ffffff", "#a259ff"];

const SKIN = "#f1c9a5";
export { SKIN };

/** 人が座る席 1 つ分（机・ノートPC・椅子・体を描く場所）。row 0 は奥側で手前を向き、row 1 は手前側で奥を向く（向かい合わせ） */
function addWorkstation(T: OfficeTheme, solids: Solid[], seats: Seat[], seatId: string, s: number, dx: number, dy: number, k: number, row: number, iy: number) {
  solids.push(box(`leg-a-${s}`, dx + 0.04, dy + 0.06, 0, 0.05, DESK_D - 0.12, DESK_Z, T.deskLeg));
  solids.push(box(`leg-b-${s}`, dx + DESK_W - 0.09, dy + 0.06, 0, 0.05, DESK_D - 0.12, DESK_Z, T.deskLeg));
  solids.push(box(`desk-${s}`, dx, dy, DESK_Z, DESK_W, DESK_D, 0.04, T.deskTop));
  const cx = dx + DESK_W / 2;
  const front = row === 0;
  // ノートPC は座っている人の方を向く（奥の人のは画面の裏、手前の人のは画面が見える）
  const ly = front ? dy + 0.18 : dy + DESK_D - 0.42;
  solids.push({ key: `glow-${s}`, kind: "glow", x: cx - 0.32, y: ly - 0.08, z: DESK_Z + 0.041, w: 0.64, d: 0.44, h: 0, color: "#6fb3ff", seatId, depth: cx + ly + 0.01 });
  solids.push({ key: `laptop-${s}`, kind: "laptop", x: cx - 0.17, y: ly, z: DESK_Z + 0.04, w: 0.34, d: 0.24, h: 0.22, color: "#d5d8de", facing: front ? -1 : 1, seatId, depth: cx + ly + 0.3 });
  if ((s * 7) % 3 !== 0) {
    const mx = dx + (k === 0 ? 0.18 : DESK_W - 0.28);
    solids.push(box(`mug-${s}`, mx, ly + 0.05, DESK_Z + 0.04, 0.08, 0.08, 0.1, MUG_COLORS[s % MUG_COLORS.length]));
  }
  if (s % 2 === 0) solids.push(box(`paper-${s}`, dx + (k === 0 ? DESK_W - 0.48 : 0.22), ly + 0.02, DESK_Z + 0.04, 0.22, 0.3, 0.006, "#ffffff"));
  // 椅子（脚・座面・背もたれ）。背もたれは机と反対側
  const chairY = front ? dy - 0.62 : dy + DESK_D + 0.14;
  const backY = front ? chairY : chairY + 0.42;
  solids.push(box(`chair-leg-${s}`, cx - 0.04, chairY + 0.2, 0, 0.08, 0.08, 0.42, T.chairLeg));
  solids.push(box(`chair-seat-${s}`, cx - 0.24, chairY, 0.42, 0.48, 0.48, 0.07, T.chairSeat));
  solids.push(box(`chair-back-${s}`, cx - 0.24, backY, 0.49, 0.48, 0.06, 0.62, T.chairBack));
  const sitY = front ? chairY + 0.26 : chairY + 0.22;
  const keysY = front ? ly + 0.02 : ly + 0.14;
  if (front) {
    // 体は椅子の後・机の前に、腕は天板の後・ノートPC の前に描く（下半身は机に隠れる）
    solids.push({ key: `body-${s}`, kind: "personBody", x: cx, y: sitY, z: 0.49, w: 0, d: 0, h: 0, color: "", seatId, depth: cx + chairY + 0.27 });
    // 手前を向く人の腕はノートPC の後に描く（ふたの左右で打っている手が見える）
    solids.push({ key: `arms-${s}`, kind: "personArms", x: cx, y: sitY, z: 0.49, w: 0, d: 0, h: 0, color: "", seatId, depth: cx + ly + 0.32 });
  } else {
    // 後ろ姿: ノートPC の後に腕、その後に体（体が腕を隠す）、最後に背もたれ
    solids.push({ key: `arms-${s}`, kind: "personArms", x: cx, y: sitY, z: 0.49, w: 0, d: 0, h: 0, color: "", seatId, depth: cx + ly + 0.36 });
    solids.push({ key: `body-${s}`, kind: "personBody", x: cx, y: sitY, z: 0.49, w: 0, d: 0, h: 0, color: "", seatId, depth: cx + chairY + 0.1 });
  }
  seats.push({
    id: seatId,
    head: { x: cx, y: sitY, z: 1.42 },
    sit: { x: cx, y: sitY },
    keys: { x: cx, y: keysY, z: DESK_Z + 0.06 },
    facing: front ? "front" : "back",
    stand: { x: cx + 0.55, y: sitY },
    aisleY: front ? iy - 1.25 : iy + 2.6,
    floor: { x: cx, y: sitY },
  });
}

/** 机の島（4 席）の数と見た目のプリセットから、オフィスを作る */
export function buildOffice(islandCount: number, T: OfficeTheme = OFFICE_THEMES.natural): OfficeLayout {
  const islands = Math.max(4, islandCount);
  const cols = colsFor(islands);
  const rows = Math.ceil(islands / cols);
  const loungeX = X0 + cols * ISLAND_PITCH_X;
  const width = loungeX + 3.8;
  const depth = Math.max(Y0 + rows * ISLAND_PITCH_Y + 0.6, 12.4);
  const solids: Solid[] = [];
  const seats: Seat[] = [];
  const islandRects: OfficeLayout["islandRects"] = [];

  for (let i = 0; i < islands; i++) {
    const ix = X0 + (i % cols) * ISLAND_PITCH_X;
    const iy = Y0 + Math.floor(i / cols) * ISLAND_PITCH_Y;
    // 向かい合わせの 2 列の机
    for (let row = 0; row < 2; row++) {
      for (let k = 0; k < 2; k++) {
        const s = i * 4 + row * 2 + k;
        const dx = ix + k * DESK_W;
        const dy = iy + row * DESK_D;
        addWorkstation(T, solids, seats, `seat-${s}`, s, dx, dy, k, row, iy);
      }
    }
    // 島の真ん中の仕切り（すりガラス）
    solids.push(box(`partition-${i}`, ix, iy + DESK_D - 0.02, DESK_Z + 0.04, DESK_W * 2, 0.04, 0.32, T.partition, "partition"));
    islandRects.push({ x: ix - 0.55, y: iy - 1.05, w: DESK_W * 2 + 1.1, d: DESK_D * 2 + 2.0 });
  }

  // 島と島のあいだの収納棚（白いキューブ）
  for (let r = 0; r < rows; r++) {
    const sy = Y0 + r * ISLAND_PITCH_Y + 2.55;
    for (let k = 0; k < 4; k++) solids.push(box(`cube-${r}-${k}`, 0.35, sy + k * 0.42 - 1.0, 0, 0.42, 0.4, 0.42 + (k % 2) * 0.42, T.cube));
  }

  // ラウンジ（ソファ・丸テーブル・植物）
  const lx = loungeX + 0.4;
  solids.push(box("sofa-base", lx, 2.2, 0, 0.8, 2.2, 0.42, T.sofa));
  solids.push(box("sofa-back", lx, 2.2, 0.42, 0.22, 2.2, 0.42, T.sofaBack));
  solids.push(box("sofa-arm-a", lx, 2.2, 0.42, 0.8, 0.18, 0.2, T.sofaBack));
  solids.push(box("sofa-arm-b", lx, 4.22, 0.42, 0.8, 0.18, 0.2, T.sofaBack));
  solids.push({ key: "round-table", kind: "roundTable", x: lx + 1.9, y: 3.3, z: 0, w: 0.9, d: 0.9, h: 0.45, color: T.table, depth: lx + 1.9 + 3.3 });
  solids.push(box("stool-a", lx + 2.9, 3.1, 0, 0.36, 0.36, 0.44, T.stools[0]));
  solids.push(box("stool-b", lx + 2.95, 3.95, 0, 0.36, 0.36, 0.44, T.stools[1]));

  // マネージャーの机（大きめ・手前向き）
  const managerSeats: Seat[] = [];
  for (let m = 0; m < 2; m++) {
    const my = 7.9 + m * 2.4;
    const mx = lx + 0.7;
    solids.push(box(`mgr-leg-a-${m}`, mx + 0.05, my + 0.08, 0, 0.06, 0.74, DESK_Z, T.execLeg));
    solids.push(box(`mgr-leg-b-${m}`, mx + 1.89, my + 0.08, 0, 0.06, 0.74, DESK_Z, T.execLeg));
    solids.push(box(`mgr-desk-${m}`, mx, my, DESK_Z, 2.0, 0.9, 0.05, T.execDesk));
    const seatId = `mgr-seat-${m}`;
    const cx = mx + 1.0;
    solids.push({ key: `glow-mgr-${m}`, kind: "glow", x: cx - 0.3, y: my + 0.1, z: DESK_Z + 0.051, w: 0.6, d: 0.36, h: 0, color: "#6fb3ff", seatId, depth: cx + my + 0.11 });
    solids.push({ key: `laptop-mgr-${m}`, kind: "laptop", x: cx - 0.17, y: my + 0.22, z: DESK_Z + 0.05, w: 0.34, d: 0.24, h: 0.22, color: "#d5d8de", facing: -1, seatId, depth: cx + my + 0.5 });
    solids.push(box(`mgr-doc-${m}`, mx + 1.45, my + 0.3, DESK_Z + 0.05, 0.3, 0.36, 0.03, "#ffffff"));
    const chairY = my - 0.62;
    solids.push(box(`mgr-chair-leg-${m}`, cx - 0.04, chairY + 0.2, 0, 0.08, 0.08, 0.42, "#5f6670"));
    solids.push(box(`mgr-chair-seat-${m}`, cx - 0.26, chairY, 0.42, 0.52, 0.5, 0.08, T.execChair));
    solids.push(box(`mgr-chair-back-${m}`, cx - 0.26, chairY, 0.5, 0.52, 0.08, 0.8, shade(T.execChair, 0.9)));
    const sitY = chairY + 0.27;
    solids.push({ key: `mgr-body-${m}`, kind: "personBody", x: cx, y: sitY, z: 0.5, w: 0, d: 0, h: 0, color: "", seatId, depth: cx + chairY + 0.3 });
    solids.push({ key: `mgr-arms-${m}`, kind: "personArms", x: cx, y: sitY, z: 0.5, w: 0, d: 0, h: 0, color: "", seatId, depth: cx + my + 0.55 });
    managerSeats.push({
      id: seatId,
      head: { x: cx, y: sitY, z: 1.44 },
      sit: { x: cx, y: sitY },
      keys: { x: cx, y: my + 0.24, z: DESK_Z + 0.07 },
      facing: "front",
      // 報告に来た人は、机の手前に立つ
      stand: { x: cx + 0.75, y: my + 1.25 },
      aisleY: my + 1.3,
      floor: { x: cx, y: sitY },
    });
  }

  const plants: [number, number, number][] = [
    [0.4, 0.4, 1.1],
    [width - 0.9, 0.5, 1.3],
    [width - 0.7, depth - 0.8, 0.9],
    [X0 + ISLAND_PITCH_X - 1.0, 0.45, 0.8],
  ];
  plants.forEach(([x, y, h], i) => solids.push({ key: `plant-${i}`, kind: "plant", x, y, z: 0, w: 0.5, d: 0.5, h, color: "#3f9b5a", depth: x + y + 0.5 }));

  solids.sort((a, b) => a.depth - b.depth);
  return {
    width,
    depth,
    wallHeight: 2.4,
    solids,
    seats,
    islandRects,
    managerSeats,
    loungeSpots: [
      { x: lx + 0.42, y: 2.55, sit: true, aisleY: 2.55 },
      { x: lx + 0.42, y: 4.05, sit: true, aisleY: 4.05 },
      { x: lx + 3.08, y: 3.28, sit: true, aisleY: 5.45 },
      { x: lx + 3.13, y: 4.13, sit: true, aisleY: 5.45 },
      { x: lx + 1.75, y: 2.85, sit: false, aisleY: 1.6 },
    ],
    aisleXs: [X0 - 0.85, ...Array.from({ length: cols - 1 }, (_, c) => X0 + c * ISLAND_PITCH_X + DESK_W * 2 + (ISLAND_PITCH_X - DESK_W * 2) / 2)],
    loungeAisleX: loungeX - 0.6,
    rug: { x: lx - 0.2, y: 1.8, w: 3.6, d: 3.4 },
    windows: [
      { wall: "back", from: 1.2, to: 3.6 },
      { wall: "back", from: 4.6, to: 7.0 },
      { wall: "back", from: width - 4.2, to: width - 1.6 },
      { wall: "left", from: 2.2, to: 4.4 },
      { wall: "left", from: 6.0, to: 8.2 },
    ],
  };
}

/** 図全体の大きさと、原点をずらす量 */
export function canvasOf(l: OfficeLayout, pad = 30) {
  const pts = [project(0, 0, l.wallHeight), project(l.width, 0, 0), project(0, l.depth, 0), project(l.width, l.depth, 0), project(l.width, 0, l.wallHeight), project(0, l.depth, l.wallHeight)];
  const minX = Math.min(...pts.map((p) => p.x));
  const maxX = Math.max(...pts.map((p) => p.x));
  const minY = Math.min(...pts.map((p) => p.y));
  const maxY = Math.max(...pts.map((p) => p.y));
  return { width: maxX - minX + pad * 2, height: maxY - minY + pad * 2, origin: { x: -minX + pad, y: -minY + pad } };
}
