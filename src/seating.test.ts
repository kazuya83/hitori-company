import { describe, expect, it } from "vitest";
import { planSeats } from "./seating";
import { buildOffice } from "./iso";
import { OFFICE_THEMES, THEME_IDS } from "./officeThemes";
import { migrate } from "./data";
import { membersFor } from "./workflow";
import { initialData } from "./data";
import type { Employee } from "./types";

const island = (seat: number) => Math.floor(seat / 4);

describe("席の割り当て", () => {
  it("同じ部署の人は同じ島（足りなければ続きの島）にまとまる", () => {
    const p = planSeats(
      [
        { key: "dev", memberIds: ["a", "b", "c", "d", "e"] },
        { key: "note", memberIds: ["f", "g"] },
        { key: "none", memberIds: ["h"] },
      ],
      0,
    );
    expect(p.zones).toEqual([
      { key: "dev", islands: [0, 1] },
      // 2 列目は右から左に並ぶ（ジグザグ）
      { key: "note", islands: [3] },
      { key: "none", islands: [2] },
    ]);
    expect(["a", "b", "c", "d"].map((id) => island(p.seatOf.get(id)!))).toEqual([0, 0, 0, 0]);
    expect(island(p.seatOf.get("e")!)).toBe(1);
    expect(["f", "g"].map((id) => island(p.seatOf.get(id)!))).toEqual([3, 3]);
    expect(island(p.seatOf.get("h")!)).toBe(2);
    // 席がぶつからない
    expect(new Set(p.seatOf.values()).size).toBe(8);
  });
  it("人がいない部署も 1 島。空席は部署の外を優先する", () => {
    const p = planSeats([{ key: "dev", memberIds: [] }, { key: "none", memberIds: ["x"] }], 0);
    expect(p.zones[0]).toEqual({ key: "dev", islands: [0] });
    expect(island(p.freeSeat)).not.toBe(0);
  });
  it("島を増やすと、その分だけ広がる", () => {
    expect(planSeats([{ key: "none", memberIds: [] }], 0).islands).toBe(4);
    expect(planSeats([{ key: "none", memberIds: [] }], 3).islands).toBe(7);
  });
  it("満席なら、採用のための島を 1 つ足す", () => {
    const ids = Array.from({ length: 16 }, (_, i) => `p${i}`);
    const p = planSeats([{ key: "none", memberIds: ids }], 0);
    // 5 島目は 2 列目の右から入るので、2 列目を埋めて 6 島にする
    expect(p.islands).toBe(6);
    expect(new Set([...p.seatOf.values()].map(island))).toEqual(new Set([0, 1, 2, 5]));
    expect(island(p.freeSeat)).toBe(4);
  });
  it("部署の島が列をまたいでも、いつも隣り合う（離れた島に分かれない）", () => {
    const people = (n: number, k: string) => Array.from({ length: n }, (_, i) => `${k}${i}`);
    for (const sizes of [[5, 9, 3], [2, 13, 7, 4], [9, 9, 9], [1, 1, 17, 6], [12, 12, 12, 12]]) {
      for (const extra of [0, 1, 3]) {
        const groups = sizes.map((n, i) => ({ key: `d${i}`, memberIds: people(n, `d${i}-`) }));
        const p = planSeats(groups, extra);
        const cols = p.islands <= 4 ? 2 : p.islands <= 9 ? 3 : 4;
        const pos = (i: number) => [i % cols, Math.floor(i / cols)];
        for (const z of p.zones) {
          // 島どうしが上下左右でつながっているか（たどって全部に届くか）
          const set = new Set(z.islands);
          const seen = new Set([z.islands[0]]);
          const stack = [z.islands[0]];
          while (stack.length) {
            const [x, y] = pos(stack.pop()!);
            for (const j of set) {
              const [a, b] = pos(j);
              if (!seen.has(j) && Math.abs(a - x) + Math.abs(b - y) === 1) {
                seen.add(j);
                stack.push(j);
              }
            }
          }
          expect(seen.size, `${sizes}/${extra}/${z.key}`).toBe(set.size);
          expect(Math.max(...z.islands)).toBeLessThan(p.islands);
        }
        expect(new Set(p.seatOf.values()).size).toBe(sizes.reduce((a, b) => a + b, 0));
      }
    }
  });
});

describe("オフィスのプリセット", () => {
  it("5 つあり、どれでもオフィスを作れる", () => {
    expect(THEME_IDS).toHaveLength(5);
    for (const id of THEME_IDS) {
      const l = buildOffice(6, OFFICE_THEMES[id]);
      expect(l.seats).toHaveLength(24);
      expect(l.islandRects).toHaveLength(6);
      expect(l.solids.find((s) => s.key === "desk-0")?.color).toBe(OFFICE_THEMES[id].deskTop);
    }
  });
});

describe("部署", () => {
  const emp = (id: string, kind: Employee["kind"], departmentId?: string): Employee => ({
    id, name: id, kind, role: "", instructions: "", agent: "claude", model: "", workdir: "/", permissionMode: "acceptEdits",
    allowedTools: "", avatar: "preset:0", color: "#000", createdAt: 0, departmentId,
  });
  it("部署のマネージャーは、その部署の社員だけに割り振る（いなければ全員）", () => {
    const data = { ...initialData(), employees: [emp("m", "manager", "dev"), emp("a", "member", "dev"), emp("b", "member", "note"), emp("n", "manager", "x")] };
    expect(membersFor(data.employees[0], data).map((e) => e.id)).toEqual(["a"]);
    expect(membersFor(data.employees[3], data).map((e) => e.id)).toEqual(["a", "b"]);
  });
  it("前の版のデータに部署とオフィスの設定を足し、消えた部署は未所属にする", () => {
    const d = migrate({ version: 4, employees: [{ id: "e", name: "a", departmentId: "gone" }], departments: [], settings: {} });
    expect(d.version).toBe(7);
    expect(d.departments).toEqual([]);
    expect(d.settings.office).toEqual({ theme: "natural", extraIslands: 0 });
    expect(d.settings.maxConcurrentPerEmployee).toBe(1);
    expect(d.employees[0].departmentId).toBeUndefined();
  });
});

describe("部署のアイコン", () => {
  it("前の版の絵文字のアイコンを、白黒のアイコンのキーに置き換える", () => {
    const d = migrate({ version: 5, departments: [{ id: "a", name: "開発", icon: "💻" }, { id: "b", name: "x", icon: "🦄" }, { id: "c", name: "y", icon: "pen" }] });
    expect(d.departments.map((x) => x.icon)).toEqual(["code", "tag", "pen"]);
  });
});

describe("リポジトリ", () => {
  it("前の版のデータにリポジトリの一覧を足す", () => {
    const d = migrate({ version: 5 });
    expect(d.version).toBe(7);
    expect(d.repositories).toEqual([]);
  });
});

describe("顔写真のプリセット", () => {
  it("50 人いて、人事への説明も 50 人分ある", async () => {
    const { PRESET_AVATARS } = await import("./avatars");
    const { FACE_PRESETS } = await import("./hr");
    const { AVATAR_PRESET_COUNT } = await import("./data");
    expect(PRESET_AVATARS).toHaveLength(50);
    expect(FACE_PRESETS).toHaveLength(50);
    expect(AVATAR_PRESET_COUNT).toBe(50);
  });
});
