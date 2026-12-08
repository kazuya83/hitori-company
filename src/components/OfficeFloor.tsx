import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CHILL_ICONS, Coffee, deptIcon, Ic, Minus, Plus, type IconType } from "../icons";
import type { Script } from "../officeLife";
import { themeOf, type OfficeTheme } from "../officeThemes";
import { planSeats, type SeatGroup } from "../seating";
import type { OfficeSettings } from "../types";
import { useOfficeLife, type ActorView } from "./useOfficeLife";
import { buildOffice, canvasOf, poly, project, shade, SKIN, TILE, type Pt, type Seat, type Solid } from "../iso";

export interface FloorPerson {
  id: string;
  /** 頭（顔写真。奥を向く席では後ろ姿）と名前・吹き出し */
  node: (facing: "front" | "back") => ReactNode;
  active: boolean;
  /** 服の色 */
  color: string;
  mood: "idle" | "working" | "error";
  /** 仕事中（エージェントが動いている） */
  busy: boolean;
  /** 仕事がなくなった時刻（仕事中・仕事待ちなら null）。しばらくすると休憩スペースへ行く */
  idleSince: number | null;
  /** 席で待つ（質問・許可の答えを待っている）。休憩スペースへは行かず、休憩中なら席に戻る */
  stay?: boolean;
}

const COS = Math.cos(Math.PI / 6);

function BoxShape({ s, o }: { s: Solid; o: Pt }) {
  const { x, y, z, w, d, h, color } = s;
  return (
    <g className={s.className}>
      <polygon points={poly([[x, y + d, z], [x + w, y + d, z], [x + w, y + d, z + h], [x, y + d, z + h]], o)} fill={shade(color, 0.86)} />
      <polygon points={poly([[x + w, y, z], [x + w, y + d, z], [x + w, y + d, z + h], [x + w, y, z + h]], o)} fill={shade(color, 0.74)} />
      <polygon points={poly([[x, y, z + h], [x + w, y, z + h], [x + w, y + d, z + h], [x, y + d, z + h]], o)} fill={color} />
    </g>
  );
}

function Laptop({ s, o, on }: { s: Solid; o: Pt; on: boolean }) {
  const { x, y, z, w, d, h } = s;
  const base = <BoxShape s={{ ...s, h: 0.015, color: "#cfd3da" }} o={o} />;
  if (s.facing === 1) {
    // 画面が手前を向いている（画面が見える）
    const lid = poly([[x, y, z], [x + w, y, z], [x + w, y - 0.04, z + h], [x, y - 0.04, z + h]], o);
    return (
      <g>
        <polygon points={lid} fill="#3a3f4a" />
        <polygon
          points={poly([[x + 0.02, y + 0.001, z + 0.02], [x + w - 0.02, y + 0.001, z + 0.02], [x + w - 0.02, y - 0.036, z + h - 0.02], [x + 0.02, y - 0.036, z + h - 0.02]], o)}
          className={`laptop-screen ${on ? "on" : ""}`}
        />
        {base}
      </g>
    );
  }
  // 画面が奥を向いている（ふたの裏が見える）
  const lid = poly([[x, y + d, z], [x + w, y + d, z], [x + w, y + d + 0.04, z + h], [x, y + d + 0.04, z + h]], o);
  const c = project(x + w / 2, y + d + 0.02, z + h * 0.55);
  return (
    <g>
      {base}
      <polygon points={lid} fill="#c3c8d0" stroke="#aeb4be" strokeWidth={0.6} />
      <circle cx={c.x + o.x} cy={c.y + o.y} r={2.2} fill={on ? "#9fd0ff" : "#e6e9ee"} className={on ? "lid-logo on" : ""} />
    </g>
  );
}

function Plant({ s, o }: { s: Solid; o: Pt }) {
  const pot: Solid = { ...s, x: s.x + 0.07, y: s.y + 0.07, w: 0.36, d: 0.36, h: 0.36, color: "#f1ede6" };
  const top = project(s.x + 0.25, s.y + 0.25, 0.36 + s.h * 0.55);
  const r = TILE * (0.28 + s.h * 0.16);
  const leaves = [
    [0, -r * 0.55, r * 0.75, "#4caf6b"],
    [-r * 0.5, -r * 0.1, r * 0.6, "#3f9b5a"],
    [r * 0.5, -r * 0.05, r * 0.6, "#358a4f"],
    [0, r * 0.25, r * 0.55, "#2f7d47"],
    [r * 0.1, -r * 1.05, r * 0.45, "#5cbf7a"],
  ] as const;
  return (
    <g>
      <BoxShape s={pot} o={o} />
      {leaves.map(([dx, dy, rr, c], i) => (
        <circle key={i} cx={top.x + o.x + dx} cy={top.y + o.y + dy} r={rr} fill={c} />
      ))}
    </g>
  );
}

function RoundTable({ s, o }: { s: Solid; o: Pt }) {
  const r = s.w / 2;
  const c = project(s.x + r, s.y + r, s.h);
  const f = project(s.x + r, s.y + r, 0);
  return (
    <g>
      <ellipse cx={f.x + o.x} cy={f.y + o.y} rx={r * 0.5 * TILE} ry={r * 0.28 * TILE} fill="rgba(0,0,0,.08)" />
      <rect x={c.x + o.x - 3} y={c.y + o.y} width={6} height={s.h * TILE} fill="#b9bec7" />
      <ellipse cx={c.x + o.x} cy={c.y + o.y + 3} rx={r * Math.SQRT2 * COS * TILE} ry={r * Math.SQRT1_2 * TILE} fill={shade(s.color, 0.8)} />
      <ellipse cx={c.x + o.x} cy={c.y + o.y} rx={r * Math.SQRT2 * COS * TILE} ry={r * Math.SQRT1_2 * TILE} fill={s.color} />
    </g>
  );
}

/** 座っている人の胴体（下半分は机に隠れる） */
function PersonBody({ seat, o, person }: { seat: Seat; o: Pt; person: FloorPerson }) {
  const S = project(seat.sit.x, seat.sit.y, 1.08);
  const H = project(seat.sit.x, seat.sit.y, 0.5);
  const sx = S.x + o.x, sy = S.y + o.y, hx = H.x + o.x, hy = H.y + o.y;
  const c = person.color;
  const torso = `M ${sx - 15} ${sy + 7} Q ${sx - 15} ${sy - 3} ${sx - 6} ${sy - 4} L ${sx + 6} ${sy - 4} Q ${sx + 15} ${sy - 3} ${sx + 15} ${sy + 7} L ${hx + 12} ${hy} L ${hx - 12} ${hy} Z`;
  if (seat.facing === "back")
    return (
      <g className={`person-body ${person.mood}`}>
        <rect x={sx - 4} y={sy - 10} width={8} height={8} rx={3} fill={shade(SKIN, 0.85)} />
        <path d={torso} fill={shade(c, 0.9)} />
        <path d={`M ${sx + 2} ${sy - 4} L ${sx + 6} ${sy - 4} Q ${sx + 15} ${sy - 3} ${sx + 15} ${sy + 7} L ${hx + 12} ${hy} L ${hx + 3} ${hy} Z`} fill={shade(c, 0.74)} />
        {/* 背中の縫い目 */}
        <path d={`M ${sx} ${sy - 3} L ${hx} ${hy - 2}`} stroke={shade(c, 0.7)} strokeWidth={1} opacity={0.6} />
      </g>
    );
  return (
    <g className={`person-body ${person.mood}`}>
      <ellipse cx={hx} cy={hy + 4} rx={16} ry={5} fill="rgba(0,0,0,.08)" />
      <path d={torso} fill={c} />
      {/* 右側を少し暗くして立体に見せる */}
      <path d={`M ${sx + 2} ${sy - 4} L ${sx + 6} ${sy - 4} Q ${sx + 15} ${sy - 3} ${sx + 15} ${sy + 7} L ${hx + 12} ${hy} L ${hx + 3} ${hy} Z`} fill={shade(c, 0.82)} />
      {/* 首と襟 */}
      <rect x={sx - 4} y={sy - 10} width={8} height={8} rx={3} fill={shade(SKIN, 0.92)} />
      <path d={`M ${sx - 6} ${sy - 4} L ${sx} ${sy + 3} L ${sx + 6} ${sy - 4} Z`} fill="#ffffff" opacity={0.85} />
    </g>
  );
}

/** 腕と手（キーボードの上）。作業中は左右の手が交互に動く */
function PersonArms({ seat, o, person }: { seat: Seat; o: Pt; person: FloorPerson }) {
  const S = project(seat.sit.x, seat.sit.y, 1.0);
  const K = project(seat.keys.x, seat.keys.y, seat.keys.z);
  const sx = S.x + o.x, sy = S.y + o.y, kx = K.x + o.x, ky = K.y + o.y;
  const front = seat.facing === "front";
  const arm = (side: -1 | 1) => {
    const shX = sx + side * 13, shY = sy + 2;
    // 手前を向く人は、ノートPC のふたの左右に手が出るように少し広げる
    const hX = kx + side * (front ? 12 : 7), hY = ky + (front ? 2 : -1);
    const eX = (shX + hX) / 2 + side * (front ? 9 : 7), eY = Math.max(shY, hY) + (front ? 1 : 3);
    const d = `M ${shX} ${shY} L ${eX} ${eY} L ${hX} ${hY}`;
    return (
      <g className={`arm arm-${side < 0 ? "l" : "r"}`}>
        <path d={d} stroke={shade(person.color, 0.55)} strokeWidth={8.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        <path d={d} stroke={shade(person.color, side < 0 ? 1.05 : 0.88)} strokeWidth={6.2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        <circle cx={hX} cy={hY} r={3.8} fill={SKIN} stroke={shade(SKIN, 0.75)} strokeWidth={0.8} />
      </g>
    );
  };
  return (
    <g className={`person-arms ${person.mood}`}>
      {arm(-1)}
      {arm(1)}
    </g>
  );
}

function SolidShape({ s, o, activeSeats, seatOf, personAt }: { s: Solid; o: Pt; activeSeats: Set<string>; seatOf: Map<string, Seat>; personAt: Map<string, FloorPerson> }) {
  switch (s.kind) {
    case "personBody":
    case "personArms": {
      const person = s.seatId ? personAt.get(s.seatId) : undefined;
      const seat = s.seatId ? seatOf.get(s.seatId) : undefined;
      if (!person || !seat) return null;
      return s.kind === "personBody" ? <PersonBody seat={seat} o={o} person={person} /> : <PersonArms seat={seat} o={o} person={person} />;
    }
    case "box":
      return <BoxShape s={s} o={o} />;
    case "laptop":
      return <Laptop s={s} o={o} on={!!s.seatId && activeSeats.has(s.seatId)} />;
    case "glow":
      return s.seatId && activeSeats.has(s.seatId) ? (
        <polygon className="desk-glow" points={poly([[s.x, s.y, s.z], [s.x + s.w, s.y, s.z], [s.x + s.w, s.y + s.d, s.z], [s.x, s.y + s.d, s.z]], o)} />
      ) : null;
    case "plant":
      return <Plant s={s} o={o} />;
    case "roundTable":
      return <RoundTable s={s} o={o} />;
  }
}

/**
 * 吹き出し（作業内容・セリフ）が、名前・顔・ほかの吹き出しに重なっていたら、重ならない高さまで上へずらす。
 * ずらした分は --lift で渡し、元の人とは細い線でつなぐ（CSS）
 */
export function avoidBubbleOverlap(root: HTMLElement) {
  const bubbles = [...root.querySelectorAll<HTMLElement>(".pin-bubble, .speech:not(.chill)")];
  if (!bubbles.length) return;
  for (const b of bubbles) b.style.setProperty("--lift", "0px");
  const obstacles = [...root.querySelectorAll<HTMLElement>(".pin-label, .pin-head, .speech.chill, .pin-plus")].map((e) => e.getBoundingClientRect());
  const placed: { left: number; right: number; top: number; bottom: number }[] = [];
  const gap = 3;
  const hits = (a: { left: number; right: number; top: number; bottom: number }, o: { left: number; right: number; top: number; bottom: number }) =>
    a.left < o.right + gap && a.right > o.left - gap && a.top < o.bottom + gap && a.bottom > o.top - gap;
  // 手前（下）の吹き出しから順に置く
  const items = bubbles.map((el) => ({ el, r: el.getBoundingClientRect() })).sort((x, y) => y.r.top - x.r.top);
  for (const { el, r } of items) {
    let lift = 0;
    for (let i = 0; i < 40; i++) {
      const cur = { left: r.left, right: r.right, top: r.top - lift, bottom: r.bottom - lift };
      const blockers = [...obstacles, ...placed].filter((o) => hits(cur, o));
      if (!blockers.length) break;
      // いちばん上の邪魔なものの、さらに上へ
      lift = Math.max(lift + 1, ...blockers.map((o) => r.bottom - o.top + gap + 1));
    }
    placed.push({ left: r.left, right: r.right, top: r.top - lift, bottom: r.bottom - lift });
    const scale = el.offsetHeight ? r.height / el.offsetHeight : 1;
    el.style.setProperty("--lift", `${Math.round(lift / (scale || 1))}px`);
  }
}

/** 床に描く名前の帯（部署・休憩スペース）。床の向きに合わせて傾けて描く */
/** 文字の幅の目安（13px の太字。全角は広く、半角は狭い） */
const textWidth = (t: string, size = 13) => [...t].reduce((w, c) => w + (c.charCodeAt(0) > 0xff ? 1.04 : 0.62) * size + 0.5, 0);

/**
 * 床に描く名札。maxWidth を超えるときは、文字を小さくし、それでも入らなければ 2 行にし、それでも入らなければ「…」で切る
 * （長い部署名が、となりの部署の島まで伸びて、同じ部署に見えないように）
 */
function FloorLabel({ at, icon: LabelIcon, label, color, maxWidth }: { at: Pt; icon: IconType; label: string; color: string; maxWidth?: number }) {
  const PAD = 44;
  const fit = fitLabel(label, maxWidth === undefined ? Infinity : maxWidth - PAD);
  const w = Math.max(...fit.lines.map((l) => textWidth(l, fit.size))) + PAD - 10;
  const lineH = fit.size + 3;
  const h = 22 + (fit.lines.length - 1) * lineH;
  return (
    <g className="floor-label" transform={`matrix(0.866 0.5 -0.866 0.5 ${at.x.toFixed(1)} ${at.y.toFixed(1)})`}>
      <title>{label}</title>
      <rect x={0} y={-2 - h} width={w} height={h} rx={4} fill="#1d2129" opacity={0.88} />
      <rect x={0} y={-2 - h} width={4} height={h} rx={2} fill={color} />
      <LabelIcon x={11} y={-2 - h + 4} width={14} height={14} color="#ffffff" strokeWidth={2} />
      {fit.lines.map((l, i) => (
        <text key={i} x={31} y={-8 - (fit.lines.length - 1 - i) * lineH} className="zone-text" style={{ fontSize: fit.size }}>{l}</text>
      ))}
    </g>
  );
}

/** 名札の文字を、決めた幅に収める（13px → 11px まで小さく → 11px で 2 行 → 「…」で切る） */
export function fitLabel(label: string, room: number): { lines: string[]; size: number } {
  for (const size of [13, 12, 11]) if (textWidth(label, size) <= room) return { lines: [label], size };
  const size = 11;
  const chars = [...label];
  // 1 行目に入るだけ入れて、残りを 2 行目に。区切りやすい所（空白・英字と日本語の境目）があれば、そこで分ける
  let k = chars.length;
  while (k > 1 && textWidth(chars.slice(0, k).join(""), size) > room) k--;
  const ascii = (c: string) => c.charCodeAt(0) <= 0xff;
  for (let j = k; j > Math.max(1, Math.floor(k / 3)); j--) {
    const a = chars[j - 1], b = chars[j];
    if (b === undefined) break;
    if (a === " " || b === " " || ascii(a) !== ascii(b)) {
      if (textWidth(chars.slice(j).join("").trim(), size) <= room) k = j;
      break;
    }
  }
  const first = chars.slice(0, k).join("").trim();
  const rest = [...chars.slice(k).join("").trim()];
  if (textWidth(rest.join(""), size) <= room) return { lines: [first, rest.join("")], size };
  while (rest.length > 1 && textWidth(rest.join("") + "…", size) > room) rest.pop();
  return { lines: [first, rest.join("") + "…"], size };
}

/** 床の模様（板・タイル・畳） */
function floorPattern(T: OfficeTheme, W: number, D: number, o: Pt) {
  const out: ReactNode[] = [];
  const line = (k: string, a: [number, number], b: [number, number], w = 1) =>
    out.push(<polyline key={k} points={poly([[a[0], a[1], 0], [b[0], b[1], 0]], o)} stroke={T.floorLine} strokeWidth={w} fill="none" />);
  if (T.floorPattern === "planks") {
    for (let y = 0.45; y < D; y += 0.45) line(`p${y}`, [0, y], [W, y]);
  } else if (T.floorPattern === "tiles") {
    for (let y = 1; y < D; y += 1) line(`ty${y}`, [0, y], [W, y]);
    for (let x = 1; x < W; x += 1) line(`tx${x}`, [x, 0], [x, D]);
  } else {
    // 畳: 1.8 x 0.9 を段ごとにずらして敷く
    for (let y = 0.9, r = 0; y < D; y += 0.9, r++) line(`wy${y}`, [0, y], [W, y], 1.5);
    for (let r = 0; r * 0.9 < D; r++) for (let x = r % 2 ? 0.9 : 1.8; x < W; x += 1.8) line(`wx${r}-${x}`, [x, r * 0.9], [x, Math.min(D, r * 0.9 + 0.9)], 1.5);
  }
  return out;
}

/** 壁の模様（レンガ・障子・ネオン） */
function wallPattern(T: OfficeTheme, W: number, D: number, H: number, o: Pt) {
  const out: ReactNode[] = [];
  const seg = (k: string, a: [number, number, number], b: [number, number, number], w = 1, op = 0.5) =>
    out.push(<polyline key={k} points={poly([a, b], o)} stroke={T.wallStroke} strokeWidth={w} strokeOpacity={op} fill="none" />);
  if (T.wallPattern === "brick") {
    for (let z = 0.25, r = 0; z < H; z += 0.25, r++) {
      seg(`bh${z}`, [0, 0.005, z], [W, 0.005, z]);
      seg(`bl${z}`, [0.005, 0, z], [0.005, D, z]);
      for (let x = r % 2 ? 0.25 : 0.5; x < W; x += 0.5) seg(`bv${r}-${x}`, [x, 0.005, z - 0.25], [x, 0.005, z]);
      for (let y = r % 2 ? 0.25 : 0.5; y < D; y += 0.5) seg(`bw${r}-${y}`, [0.005, y, z - 0.25], [0.005, y, z]);
    }
  } else if (T.wallPattern === "shoji") {
    for (let z = 0.5; z < H; z += 0.45) {
      seg(`sh${z}`, [0, 0.005, z], [W, 0.005, z], 1.5, 0.6);
      seg(`sl${z}`, [0.005, 0, z], [0.005, D, z], 1.5, 0.6);
    }
    for (let x = 0.45; x < W; x += 0.45) seg(`sv${x}`, [x, 0.005, 0.1], [x, 0.005, H], 1.5, 0.6);
    for (let y = 0.45; y < D; y += 0.45) seg(`sw${y}`, [0.005, y, 0.1], [0.005, y, H], 1.5, 0.6);
  } else if (T.wallPattern === "neon" && T.neon) {
    out.push(<polyline key="n1" points={poly([[0, 0.01, H - 0.15], [W, 0.01, H - 0.15]], o)} stroke={T.neon} strokeWidth={3} className="neon-line" fill="none" />);
    out.push(<polyline key="n2" points={poly([[0.01, 0, H - 0.15], [0.01, D, H - 0.15]], o)} stroke="#ff4fa3" strokeWidth={3} className="neon-line" fill="none" />);
  }
  return out;
}

/** 席を立って歩いている・立っている・休憩している人 */
function Walker({ person, actor, o }: { person: FloorPerson; actor: ActorView; o: Pt }) {
  const sitting = actor.mode === "lounge" && actor.sitting;
  const feet = project(actor.x, actor.y, sitting ? 0.3 : 0);
  const pose = actor.mode === "walk" ? "walking" : sitting ? "sitting" : "standing";
  return (
    <div className={`walker ${pose} ${person.mood}`} style={{ left: feet.x + o.x, top: feet.y + o.y, ["--c" as string]: person.color }}>
      <div className="walker-shadow" />
      <div className="walker-figure" style={{ transform: `scaleX(${actor.dir})` }}>
        <div className="walker-legs">
          <i />
          <i />
        </div>
        <div className="walker-body">
          <i className="walker-arm l" />
          <i className="walker-arm r" />
        </div>
        {actor.mode === "lounge" && <span className="walker-cup"><Ic icon={Coffee} size={11} /></span>}
      </div>
      <div className="walker-head">
        {person.node("front")}
        {actor.speech ? (
          <span className="speech">{actor.speech}</span>
        ) : actor.chill ? (
          <span className="speech chill" title={actor.chill.text}><Ic icon={CHILL_ICONS[actor.chill.icon] ?? Coffee} size={12} /></span>
        ) : null}
      </div>
    </div>
  );
}

/**
 * 斜め上から見たオフィス。社員は席の上に丸い顔写真で出る。
 * people[i] が i 番目の席に座る。extra は、その次の空いた席に出す（採用ボタン）。
 */
export interface FloorZone {
  key: string;
  label: string;
  /** アイコンのキー（icons.tsx の DEPT_ICONS） */
  icon?: string;
  color: string;
}

export default function OfficeFloor({
  people,
  zones = [],
  office,
  extra,
  scripts = [],
}: {
  /** 全員（exec = マネージャー・人事で部署のない人。専用の机に座る） */
  people: (FloorPerson & { departmentId?: string; exec?: boolean })[];
  /** 部署（並びの順） */
  zones?: FloorZone[];
  office: OfficeSettings;
  extra?: ReactNode;
  /** 報告・引き継ぎの台本 */
  scripts?: Script[];
}) {
  const T = themeOf(office.theme);
  // 専用の机は 2 つ。3 人目からは未所属の島に座る
  const execs = people.filter((p) => p.exec);
  const bossSeated = execs.slice(0, 2);
  const groups: SeatGroup[] = [
    ...zones.map((z) => ({ key: z.key, memberIds: people.filter((p) => !p.exec && p.departmentId === z.key).map((p) => p.id) })),
    {
      key: "none",
      memberIds: [...execs.slice(2), ...people.filter((p) => !p.exec && !zones.some((z) => z.key === p.departmentId))].map((p) => p.id),
    },
  ];
  const plan = planSeats(groups, office.extraIslands);
  const layout = useMemo(() => buildOffice(plan.islands, T), [plan.islands, T]);
  const canvas = useMemo(() => canvasOf(layout), [layout]);
  const o = canvas.origin;
  const wrap = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(1);
  const [zoom, setZoom] = useState<number | null>(null);
  const scale = zoom ?? fit;

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setFit(Math.min(1.15, Math.max(0.3, (el.clientWidth - 8) / canvas.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [canvas.width]);

  // 吹き出しが、ほかの人の名前・顔・吹き出しに重ならないよう、描いたあとに上へずらす
  const inner = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = inner.current;
    if (root) avoidBubbleOverlap(root);
  });

  const seatOf = new Map([...layout.seats, ...layout.managerSeats].map((x) => [x.id, x]));
  // 社員の席
  const home = new Map<string, Seat>();
  for (const p of people) {
    const i = plan.seatOf.get(p.id);
    if (i !== undefined && layout.seats[i]) home.set(p.id, layout.seats[i]);
  }
  bossSeated.forEach((p, i) => layout.managerSeats[i] && home.set(p.id, layout.managerSeats[i]));
  const everyone = people.filter((p) => home.has(p.id));
  const actors = useOfficeLife(layout, home, everyone, scripts);
  const atDesk = (id: string) => (actors.get(id)?.mode ?? "desk") === "desk";
  // 席にいる人だけ、席に体を描く
  const personAt = new Map<string, FloorPerson>();
  for (const p of everyone) {
    const seat = home.get(p.id);
    if (seat && atDesk(p.id)) personAt.set(seat.id, p);
  }
  const activeSeats = new Set(everyone.filter((p) => p.active).map((p) => home.get(p.id)!.id));
  const { width: W, depth: D, wallHeight: H } = layout;
  const floorLines = floorPattern(T, W, D, o);
  const wallLines = wallPattern(T, W, D, H, o);
  const zoneRects = plan.zones
    .filter((z) => z.key !== "none")
    .map((z) => ({ zone: zones.find((x) => x.key === z.key)!, rects: z.islands.map((i) => layout.islandRects[i]).filter(Boolean) }))
    .filter((z) => z.zone && z.rects.length);

  const seatPos = (i: number, list: Seat[] = layout.seats) => {
    const s = list[i];
    if (!s) return null;
    const p = project(s.head.x, s.head.y, s.head.z);
    return { left: p.x + o.x, top: p.y + o.y };
  };

  return (
    <div className={`floor-wrap theme-${T.id}`} ref={wrap} style={{ background: T.background }}>
      <div className="floor-zoom">
        <button className="icon-btn" onClick={() => setZoom(Math.max(0.4, +(scale - 0.15).toFixed(2)))} aria-label="小さく"><Ic icon={Minus} size={15} /></button>
        <button className="zoom-label" onClick={() => setZoom(null)} title="画面に合わせる">{Math.round(scale * 100)}%</button>
        <button className="icon-btn" onClick={() => setZoom(Math.min(2, +(scale + 0.15).toFixed(2)))} aria-label="大きく"><Ic icon={Plus} size={15} /></button>
      </div>
      <div className="floor-scroll">
        <div className="floor-canvas" style={{ width: canvas.width * scale, height: canvas.height * scale }}>
          <div className="floor-inner" ref={inner} style={{ width: canvas.width, height: canvas.height, transform: `scale(${scale})` }}>
            <svg width={canvas.width} height={canvas.height} viewBox={`0 0 ${canvas.width} ${canvas.height}`} aria-hidden>
              <defs>
                <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor={T.sky[0]} />
                  <stop offset="1" stopColor={T.sky[1]} />
                </linearGradient>
                <radialGradient id="seatGlow">
                  <stop offset="0" stopColor="#6fb3ff" stopOpacity="0.55" />
                  <stop offset="1" stopColor="#6fb3ff" stopOpacity="0" />
                </radialGradient>
              </defs>
              {/* 壁 */}
              <polygon points={poly([[0, 0, 0], [W, 0, 0], [W, 0, H], [0, 0, H]], o)} fill={T.wallBack} stroke={T.wallStroke} />
              <polygon points={poly([[0, 0, 0], [0, D, 0], [0, D, H], [0, 0, H]], o)} fill={T.wallLeft} stroke={T.wallStroke} />
              {wallLines}
              {layout.windows.map((w, i) =>
                w.wall === "back" ? (
                  <g key={i}>
                    <polygon points={poly([[w.from, 0.01, 0.9], [w.to, 0.01, 0.9], [w.to, 0.01, 2.1], [w.from, 0.01, 2.1]], o)} fill="url(#sky)" className="window" stroke={T.windowFrame} />
                    <polyline points={poly([[(w.from + w.to) / 2, 0.01, 0.9], [(w.from + w.to) / 2, 0.01, 2.1]], o)} className="window-bar" stroke={T.windowFrame} />
                  </g>
                ) : (
                  <g key={i}>
                    <polygon points={poly([[0.01, w.from, 0.9], [0.01, w.to, 0.9], [0.01, w.to, 2.1], [0.01, w.from, 2.1]], o)} fill="url(#sky)" className="window" stroke={T.windowFrame} />
                    <polyline points={poly([[0.01, (w.from + w.to) / 2, 0.9], [0.01, (w.from + w.to) / 2, 2.1]], o)} className="window-bar" stroke={T.windowFrame} />
                  </g>
                ),
              )}
              <polygon points={poly([[0, 0, 0], [W, 0, 0], [W, 0, 0.1], [0, 0, 0.1]], o)} fill={T.baseboard} className={T.neon ? "neon-line" : ""} />
              <polygon points={poly([[0, 0, 0], [0, D, 0], [0, D, 0.1], [0, 0, 0.1]], o)} fill={T.baseboard} className={T.neon ? "neon-line" : ""} />
              {/* 床 */}
              <polygon points={poly([[0, 0, 0], [W, 0, 0], [W, D, 0], [0, D, 0]], o)} fill={T.floor} />
              {floorLines}
              {/* 部署の区画（同じ部署の島をその部署の色で囲む） */}
              {zoneRects.map(({ zone, rects }) =>
                rects.map((r, i) => (
                  <polygon
                    key={`${zone.key}-${i}`}
                    points={poly([[r.x, r.y, 0], [r.x + r.w, r.y, 0], [r.x + r.w, r.y + r.d, 0], [r.x, r.y + r.d, 0]], o)}
                    fill={zone.color}
                    fillOpacity={0.16}
                    stroke={zone.color}
                    strokeOpacity={0.55}
                    strokeWidth={1.5}
                    strokeDasharray="6 4"
                  />
                )),
              )}
              {/* 部署名を、区画の手前の端の床に描く */}
              {zoneRects.map(({ zone, rects }) => {
                const r = rects.reduce((a, b) => (b.y > a.y || (b.y === a.y && b.x < a.x) ? b : a));
                const p = project(r.x + 0.2, r.y + r.d - 0.12, 0);
                // 名札は、その部署の区画の幅（手前の辺）の中に収める
                return <FloorLabel key={`label-${zone.key}`} at={{ x: p.x + o.x, y: p.y + o.y }} icon={deptIcon(zone.icon)} label={zone.label} color={zone.color} maxWidth={(r.w - 0.3) * TILE} />;
              })}
              <polygon points={poly([[layout.rug.x, layout.rug.y, 0], [layout.rug.x + layout.rug.w, layout.rug.y, 0], [layout.rug.x + layout.rug.w, layout.rug.y + layout.rug.d, 0], [layout.rug.x, layout.rug.y + layout.rug.d, 0]], o)} fill={T.rug} opacity={0.8} />
              {/* 作業中の席の床を光らせる */}
              {[...layout.seats, ...layout.managerSeats].map((s) => {
                if (!activeSeats.has(s.id)) return null;
                const p = project(s.floor.x, s.floor.y, 0);
                return <ellipse key={s.id} cx={p.x + o.x} cy={p.y + o.y} rx={TILE * 1.1} ry={TILE * 0.62} fill="url(#seatGlow)" className="seat-glow" />;
              })}
              {/* 休憩スペースの名前も、ラグの手前の端の床に描く */}
              {(() => {
                const r = layout.rug;
                const p = project(r.x + 0.65, r.y + r.d - 0.12, 0);
                return <FloorLabel at={{ x: p.x + o.x, y: p.y + o.y }} icon={Coffee} label="休憩スペース" color="#b07a4f" />;
              })()}
              {layout.solids.map((s) => (
                <SolidShape key={s.key} s={s} o={o} activeSeats={activeSeats} seatOf={seatOf} personAt={personAt} />
              ))}
            </svg>
            {everyone.map((p) => {
              const seat = home.get(p.id);
              const a = actors.get(p.id);
              if (!seat) return null;
              if (a && a.mode !== "desk") return <Walker key={p.id} person={p} actor={a} o={o} />;
              const hp = project(seat.head.x, seat.head.y, seat.head.z);
              return (
                <div key={p.id} className={`floor-person ${p.mood} ${seat.facing}`} style={{ left: hp.x + o.x, top: hp.y + o.y }}>
                  {p.node(seat.facing)}
                  {a?.speech && <span className="speech">{a.speech}</span>}
                </div>
              );
            })}
            {extra && seatPos(plan.freeSeat) && (
              <div className="floor-person seat-empty" style={seatPos(plan.freeSeat)!}>
                {extra}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
