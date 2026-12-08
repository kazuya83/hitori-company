import { describe, expect, it } from "vitest";
import { parseScheduleText } from "./scheduleText";
import { describeFrequency } from "./schedule";

const read = (t: string) => {
  const r = parseScheduleText(t);
  return r ? { f: r.frequencies.map(describeFrequency), rest: r.rest } : null;
};

describe("ことばから定期タスクの繰り返しを読み取る", () => {
  it("毎日・複数の時刻", () => {
    expect(read("毎日7時と18時にnoteを投稿する")).toEqual({ f: ["毎日 07:00", "毎日 18:00"], rest: "noteを投稿する" });
    expect(read("毎日 9:30")?.f).toEqual(["毎日 09:30"]);
    expect(read("毎朝ニュースをまとめる")).toEqual({ f: ["毎日 08:00"], rest: "ニュースをまとめる" });
    expect(read("毎日午後3時半")?.f).toEqual(["毎日 15:30"]);
    expect(read("毎日夜8時")?.f).toEqual(["毎日 20:00"]);
  });
  it("平日と土日で時刻を分ける（いくつものスケジュール）", () => {
    expect(read("平日の9時と18時、土日は10時に note を投稿")).toEqual({
      f: ["平日 09:00", "平日 18:00", "土日 10:00"],
      rest: "note を投稿",
    });
  });
  it("曜日の並び・範囲", () => {
    expect(read("毎週月・水・金の8時")?.f).toEqual(["毎週 月・水・金 08:00"]);
    expect(read("月水金 8:00")?.f).toEqual(["毎週 月・水・金 08:00"]);
    expect(read("月曜と木曜の10時に週報を書く")).toEqual({ f: ["毎週 月・木 10:00"], rest: "週報を書く" });
    expect(read("月〜金の17時")?.f).toEqual(["平日 17:00"]);
    expect(read("毎週金曜17時に振り返り、毎月1日10時に月次レポート")).toEqual({ f: ["毎週 金 17:00", "毎月 1日 10:00"], rest: "振り返り 月次レポート" });
  });
  it("「火曜日」の「日」を日曜にしない。時刻がなければ 9:00", () => {
    expect(read("毎週火曜日の朝9時")?.f).toEqual(["毎週 火 09:00"]);
    expect(read("日曜日")?.f).toEqual(["毎週 日 09:00"]);
    expect(read("水曜日と土曜日の21時")?.f).toEqual(["毎週 水・土 21:00"]);
  });
  it("〇時間ごと・毎月", () => {
    expect(read("3時間ごとにメールを確認")).toEqual({ f: ["3 時間ごと"], rest: "メールを確認" });
    expect(read("毎月末の18時に請求書をまとめる")?.f).toEqual(["毎月 月末 18:00"]);
    expect(read("毎月15日")?.f).toEqual(["毎月 15日 09:00"]);
    expect(read("毎週月・水・金の8時と、毎月末の18時に、売上をまとめてレポートにする")).toEqual({
      f: ["毎週 月・水・金 08:00", "毎月 月末 18:00"],
      rest: "売上をまとめてレポートにする",
    });
  });
  it("時刻が先・決め方があとでもよい。時刻だけなら毎日", () => {
    expect(read("8時と20時、毎日")?.f).toEqual(["毎日 08:00", "毎日 20:00"]);
    expect(read("12時にランチの店を探す")?.f).toEqual(["毎日 12:00"]);
  });
  it("繰り返しが書かれていなければ読み取れない", () => {
    expect(read("noteを投稿する")).toBeNull();
    expect(read("今月の日記を書く")).toBeNull();
  });
});

import { nextRunAfter, scheduleNextRun } from "./schedule";

describe("いくつもの繰り返し・毎月の次の時刻", () => {
  const t = (s: string) => new Date(s).getTime();
  it("どれかの繰り返しのうち、いちばん早い時刻に実行する", () => {
    const s = { frequency: { type: "weekly" as const, days: [1, 2, 3, 4, 5], time: "09:00" }, extraFrequencies: [{ type: "weekly" as const, days: [0, 6], time: "10:00" }] };
    // 2026-12-05 は土曜
    expect(new Date(scheduleNextRun(s, t("2026-12-05T08:00:00"))).getHours()).toBe(10);
    expect(new Date(scheduleNextRun(s, t("2026-12-06T11:00:00"))).getDate()).toBe(7);
  });
  it("毎月: その月にない日は月末にする", () => {
    const f = { type: "monthly" as const, day: 31, time: "18:00" };
    const n = new Date(nextRunAfter(f, t("2027-02-10T00:00:00")));
    expect([n.getMonth(), n.getDate(), n.getHours()]).toEqual([1, 28, 18]);
    const g = new Date(nextRunAfter({ type: "monthly", day: 15, time: "09:00" }, t("2026-12-20T00:00:00")));
    expect([g.getFullYear(), g.getMonth(), g.getDate()]).toEqual([2027, 0, 15]);
  });
});

import { groupFrequencies } from "./schedule";

describe("一覧での繰り返しのまとめ", () => {
  it("同じ日の決め方の時刻を 1 つにまとめる", () => {
    expect(
      groupFrequencies([
        { type: "daily", time: "09:30" },
        { type: "daily", time: "02:00" },
        { type: "weekly", days: [1, 2, 3, 4, 5], time: "09:00" },
        { type: "weekly", days: [0, 6], time: "20:00" },
        { type: "weekly", days: [6, 0], time: "12:00" },
        { type: "hourly", every: 3 },
        { type: "daily", time: "02:00" },
      ]),
    ).toEqual(["毎日 02:00・09:30", "平日 09:00", "土日 12:00・20:00", "3 時間ごと"]);
  });
});
