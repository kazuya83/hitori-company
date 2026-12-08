// 席の割り当て: 同じ部署の人は、同じ机の島（4 席）にまとめて座る。部署は決めた順に隣り合わせに並ぶ。
// 島は、1 列目は左から右、2 列目は右から左…とジグザグに並べるので、続き番号の島（＝同じ部署の島）はいつも隣り合う

export interface SeatGroup {
  /** 部署の ID（未所属は "none"） */
  key: string;
  memberIds: string[];
}

export interface SeatPlan {
  /** 机の島の数 */
  islands: number;
  /** 人 → 席の番号（島 i の k 番目の席 = i * 4 + k） */
  seatOf: Map<string, number>;
  /** 部署ごとの島（並びの順） */
  zones: { key: string; islands: number[] }[];
  /** 採用ボタンを置く空席 */
  freeSeat: number;
}

/** 島の中で座る順（斜めの席から） */
const ORDER = [0, 3, 1, 2];
export const MIN_ISLANDS = 4;

/** 島を横に何個並べるか（オフィスの形を作るときと同じ決まり） */
export const colsFor = (islands: number) => (islands <= 4 ? 2 : islands <= 9 ? 3 : 4);

/**
 * 並びの順番（論理の番号）→ オフィスの中の島の位置（左上から行ごとの番号）。
 * 奇数の列は右から左へ並べる（ジグザグ）
 */
export function snakeIndex(i: number, cols: number): number {
  const row = Math.floor(i / cols);
  const col = i % cols;
  return row * cols + (row % 2 ? cols - 1 - col : col);
}

/** ジグザグに並べても島の位置がはみ出さないように、最後の列が右から左で途中までのときは、その列を埋める */
function roundForSnake(islands: number): number {
  for (let n = islands; ; n++) {
    const cols = colsFor(n);
    const rows = Math.ceil(n / cols);
    if ((rows - 1) % 2 === 0 || n % cols === 0) return n;
  }
}

export function planSeats(groups: SeatGroup[], extraIslands: number): SeatPlan {
  const seatOf = new Map<string, number>();
  const zones: SeatPlan["zones"] = [];
  let next = 0;
  for (const g of groups) {
    // 部署は人がいなくても 1 島。未所属は人数分だけ
    const need = g.key === "none" ? Math.ceil(g.memberIds.length / 4) : Math.max(1, Math.ceil(g.memberIds.length / 4));
    if (!need) continue;
    const islands = Array.from({ length: need }, (_, i) => next + i);
    g.memberIds.forEach((id, i) => seatOf.set(id, islands[Math.floor(i / 4)] * 4 + ORDER[i % 4]));
    zones.push({ key: g.key, islands });
    next += need;
  }
  let islands = Math.max(MIN_ISLANDS, next) + Math.max(0, extraIslands);
  const used = new Set(seatOf.values());
  // 部署の外（未所属・増やした島）の空席を優先し、なければ部署の空席、それもなければ島を 1 つ足す
  const zoneIslands = new Set(zones.filter((z) => z.key !== "none").flatMap((z) => z.islands));
  const free = (pred: (i: number) => boolean) => {
    for (let i = 0; i < islands; i++) if (pred(i)) for (const k of ORDER) if (!used.has(i * 4 + k)) return i * 4 + k;
    return -1;
  };
  let freeSeat = free((i) => !zoneIslands.has(i));
  if (freeSeat < 0) freeSeat = free(() => true);
  if (freeSeat < 0) {
    islands += 1;
    freeSeat = (islands - 1) * 4 + ORDER[0];
  }
  // 論理の番号の島を、ジグザグの位置に置き直す（部署の島が、列の端で離れないように）
  islands = roundForSnake(islands);
  const cols = colsFor(islands);
  const place = (seat: number) => snakeIndex(Math.floor(seat / 4), cols) * 4 + (seat % 4);
  for (const [id, seat] of seatOf) seatOf.set(id, place(seat));
  return {
    islands,
    seatOf,
    zones: zones.map((z) => ({ key: z.key, islands: z.islands.map((i) => snakeIndex(i, cols)) })),
    freeSeat: place(freeSeat),
  };
}
