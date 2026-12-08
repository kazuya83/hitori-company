// 「平日の 9 時と 18 時、土日は 10 時に note を投稿」のような文から、定期タスクの繰り返しを読み取る（画面に依存しない）
import type { Frequency } from "./types";

export interface ParsedSchedule {
  frequencies: Frequency[];
  /** 繰り返しの言葉を取り除いた残り（頼む内容の候補）。なければ空 */
  rest: string;
}

const WD: Record<string, number> = { 日: 0, 月: 1, 火: 2, 水: 3, 木: 4, 金: 5, 土: 6 };
const pad = (n: number) => String(n).padStart(2, "0");
const hhmm = (h: number, m: number) => `${pad(Math.min(23, h))}:${pad(Math.min(59, m))}`;

/** 曜日・日の決め方（このあとに続く時刻に使う） */
type DaySpec = { kind: "daily" } | { kind: "weekly"; days: number[] } | { kind: "monthly"; day: number };

interface Token {
  start: number;
  end: number;
  day?: DaySpec;
  /** 毎朝・毎晩など、時刻がないときに使う時刻 */
  defaultTime?: string;
  time?: string;
  hourly?: number;
}

/** 「月〜金」「月・水・金」「月水金」「月曜と木曜」などを曜日の番号にする */
function parseDays(s: string): number[] {
  const range = /([日月火水木金土])(?:曜日?)?\s*[〜~～ー\-から]+\s*([日月火水木金土])/.exec(s);
  if (range) {
    const a = WD[range[1]];
    const b = WD[range[2]];
    const out: number[] = [];
    for (let i = a; ; i = (i + 1) % 7) {
      out.push(i);
      if (i === b || out.length > 7) break;
    }
    return out;
  }
  // 「火曜日」の「日」を日曜とみなさないように、「曜日」「曜」を先に外す
  return [...new Set([...s.replace(/曜日?/g, "")].filter((c) => c in WD).map((c) => WD[c]))];
}

const DAY_PATTERNS: { re: RegExp; make: (m: RegExpExecArray) => { day?: DaySpec; defaultTime?: string; hourly?: number } }[] = [
  // 〇時間ごと・〇時間おき・毎時
  { re: /(\d{1,3})\s*時間(?:ごと|おき|毎|に1回|に一回)/g, make: (m) => ({ hourly: Math.max(1, Number(m[1])) }) },
  { re: /毎時(?:間)?(?!\d)/g, make: () => ({ hourly: 1 }) },
  // 毎月〇日・毎月末
  { re: /毎月\s*(?:の)?\s*(\d{1,2})\s*日/g, make: (m) => ({ day: { kind: "monthly", day: Math.min(31, Math.max(1, Number(m[1]))) } }) },
  { re: /毎月\s*(?:の)?\s*月?末|月末/g, make: () => ({ day: { kind: "monthly", day: 31 } }) },
  // 平日・土日・週末
  { re: /(?:毎週\s*)?平日/g, make: () => ({ day: { kind: "weekly", days: [1, 2, 3, 4, 5] } }) },
  { re: /(?:毎週\s*)?(?:土日|週末)/g, make: () => ({ day: { kind: "weekly", days: [0, 6] } }) },
  // 曜日（範囲・並び）。「毎週」はあってもなくてもよい
  {
    re: /(?:毎週\s*(?:の)?\s*)?((?:[日月火水木金土](?:曜日?)?\s*(?:[〜~～\-]|から|・|、|,|と|及び|および)?\s*)+)(?:曜日?)?/g,
    make: (m) => {
      const days = parseDays(m[1]);
      return days.length ? { day: { kind: "weekly", days } } : {};
    },
  },
  // 毎日・毎朝・毎晩など
  { re: /毎朝/g, make: () => ({ day: { kind: "daily" }, defaultTime: "08:00" }) },
  { re: /毎晩|毎夜/g, make: () => ({ day: { kind: "daily" }, defaultTime: "21:00" }) },
  { re: /毎日|毎昼|日次/g, make: (m) => ({ day: { kind: "daily" }, defaultTime: m[0] === "毎昼" ? "12:00" : undefined }) },
];

const TIME_RE =
  /(午前|午後|朝|昼|夕方|夜|深夜)?\s*(\d{1,2})\s*(?:[:：]\s*(\d{2})|時(?!間)\s*(?:(半)|(\d{1,2})\s*分)?)|(正午)/g;

/** 「午後3時」「18:30」「7時半」「正午」を "HH:MM" にする */
function toTime(m: RegExpExecArray): string | null {
  if (m[6]) return "12:00";
  let h = Number(m[2]);
  const min = m[3] ? Number(m[3]) : m[4] ? 30 : m[5] ? Number(m[5]) : 0;
  const part = m[1];
  if (h > 24 || min > 59) return null;
  if ((part === "午後" || part === "夕方" || part === "夜") && h < 12) h += 12;
  if (part === "深夜" && h === 12) h = 0;
  if (part === "午前" && h === 12) h = 0;
  if (h === 24) h = 0;
  return hhmm(h, min);
}

/** 文から繰り返しを読み取る。読み取れなければ null */
export function parseScheduleText(input: string): ParsedSchedule | null {
  const text = input.normalize("NFKC");
  const tokens: Token[] = [];
  const taken = (s: number, e: number) => tokens.some((t) => s < t.end && e > t.start);

  // 先に時刻（「月」「日」を曜日と取り違えないように、時刻の数字を先に取る）
  for (const m of text.matchAll(TIME_RE)) {
    const t = toTime(m as RegExpExecArray);
    // 前の空白は時刻に含めない（「月水金 8:00」の曜日とぶつからないように）
    const lead = m[0].length - m[0].trimStart().length;
    if (t) tokens.push({ start: m.index! + lead, end: m.index! + m[0].length, time: t });
  }
  for (const p of DAY_PATTERNS) {
    for (const m of text.matchAll(p.re)) {
      const s = m.index!;
      const e = s + m[0].length;
      if (!m[0].trim() || taken(s, e)) continue;
      const made = p.make(m as RegExpExecArray);
      if (!made.day && !made.hourly) continue;
      // 「月」1 文字だけ（「今月」「月に」など）は曜日とみなさない。「月曜」「月・水」のように曜日とわかるときだけ
      if (p.re.source.startsWith("(?:毎週") && made.day?.kind === "weekly" && !/曜|毎週|[・、,と〜~～\-]|から/.test(m[0]) && made.day.days.length < 2) continue;
      tokens.push({ start: s, end: e, ...made });
    }
  }
  tokens.sort((a, b) => a.start - b.start);
  if (!tokens.some((t) => t.day || t.hourly || t.time)) return null;

  // 曜日・日の決め方のあとに続く時刻を、その決め方に付ける。前に決め方がない時刻は、次に出てくる決め方に付ける（なければ毎日）
  const out: Frequency[] = [];
  const add = (f: Frequency) => {
    if (!out.some((x) => JSON.stringify(x) === JSON.stringify(f))) out.push(f);
  };
  const make = (d: DaySpec, time: string): Frequency =>
    d.kind === "daily" ? { type: "daily", time } : d.kind === "weekly" ? { type: "weekly", days: [...d.days].sort(), time } : { type: "monthly", day: d.day, time };
  let current: Token | null = null;
  let pendingTimes: string[] = [];
  let currentUsed = false;
  const flushCurrent = () => {
    if (current?.day && !currentUsed) add(make(current.day, current.defaultTime ?? "09:00"));
  };
  for (const t of tokens) {
    if (t.hourly) {
      add({ type: "hourly", every: t.hourly });
      continue;
    }
    if (t.day) {
      flushCurrent();
      current = t;
      currentUsed = false;
      if (pendingTimes.length) {
        pendingTimes.forEach((time) => add(make(t.day!, time)));
        pendingTimes = [];
        currentUsed = true;
      }
      continue;
    }
    if (t.time) {
      if (current?.day) {
        add(make(current.day, t.time));
        currentUsed = true;
      } else pendingTimes.push(t.time);
    }
  }
  flushCurrent();
  pendingTimes.forEach((time) => add({ type: "daily", time }));
  if (!out.length) return null;

  // 残り（頼む内容の候補）: 読み取った言葉と、そのまわりのつなぎの言葉を取り除く
  let rest = "";
  let pos = 0;
  for (const t of tokens) {
    rest += text.slice(pos, t.start) + " ";
    pos = t.end;
  }
  rest += text.slice(pos);
  rest = rest
    .replace(/\s*(?:と|、|,|，|・|や|及び|および|と、)\s*(?=\s|$)/g, " ")
    .replace(/(^|\s)(?:の|に|は|と|、|,|で|ずつ|から|まで|頃|ごろ|くらい)+(?=\s|$)/g, " ")
    // 取り除いた言葉のあとに残った「に」「は」などを、次の言葉の頭から外す
    .replace(/(^|\s)(?:に|は|の|で|、)+(?=\S)/g, "$1")
    .replace(/^[\s、,。のにはとで]+|[\s、,。]+$/g, "")
    .replace(/^(?:に|は|の|で)\s*/, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  return { frequencies: out, rest };
}
