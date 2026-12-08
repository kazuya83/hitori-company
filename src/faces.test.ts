import { describe, expect, it } from "vitest";
import { dedupeFaces, FACE_COUNT, freeFace, nameKey, sameNameEmployee, uniqueName, usedFaces } from "./faces";
import { parseCandidates } from "./hr";
import { continueAfterAutoHire } from "./reducer";
import { initialData } from "./data";
import type { AppData, Employee } from "./types";

const emp = (id: string, name: string, avatar: string, createdAt = 0) => ({ id, name, avatar, createdAt }) as Employee;

describe("顔写真が重ならない", () => {
  it("50 人分あり、使われている顔を避けて空いている顔を選ぶ", () => {
    expect(FACE_COUNT).toBe(50);
    const used = usedFaces([emp("a", "佐藤", "preset:0"), emp("b", "鈴木", "preset:1"), emp("c", "田中", "data:image/png;base64,xx")]);
    expect([...used.keys()]).toEqual([0, 1]);
    expect(used.get(1)).toBe("鈴木");
    expect(freeFace(used, 1)).toBe(2);
    expect(freeFace(used, 7)).toBe(7);
    expect(freeFace(new Set(Array.from({ length: 50 }, (_, i) => i)))).toBeNull();
  });
  it("読み込んだデータで顔が重なっていたら、あとから入った人に空いている顔を付ける", () => {
    const out = dedupeFaces([emp("a", "佐藤", "preset:3", 1), emp("b", "鈴木", "preset:3", 2), emp("c", "田中", "preset:0", 3)]);
    expect(out.map((e) => e.avatar)).toEqual(["preset:3", "preset:1", "preset:0"]);
  });
});

describe("名前が重ならない", () => {
  it("空白・さん・全角半角・大文字小文字の違いは同じ名前とみなす", () => {
    expect(nameKey(" 佐藤さん ")).toBe(nameKey("佐藤"));
    expect(nameKey("Ｋｅｎ")).toBe(nameKey("ken"));
    const list = [emp("a", "佐藤", "preset:0"), emp("b", "鈴木", "preset:1")];
    expect(sameNameEmployee(list, "佐藤 ")?.id).toBe("a");
    expect(sameNameEmployee(list, "佐藤", "a")).toBeUndefined();
    expect(uniqueName("佐藤", ["佐藤", "佐藤2"])).toBe("佐藤3");
  });
});

describe("人事の候補・自動の採用", () => {
  const base = (): AppData => ({ ...initialData(), employees: [emp("a", "佐藤", "preset:0"), emp("b", "鈴木", "preset:1")] });
  it("候補の名前・顔は、社員とも候補どうしでも重ならない", () => {
    const text = '```json\n{"candidates":[{"name":"佐藤","role":"エンジニア","avatar":0},{"name":"高橋","role":"デザイナー","avatar":0},{"name":"高橋さん","role":"ライター","avatar":1}]}\n```';
    const c = parseCandidates(text, base());
    if ("error" in c) throw new Error(c.error);
    expect(c.map((x) => x.name)).toEqual(["佐藤2", "高橋", "高橋2"]);
    const faces = c.map((x) => x.avatar);
    expect(new Set(faces).size).toBe(3);
    expect(faces).not.toContain("preset:0");
    expect(faces).not.toContain("preset:1");
  });
  it("自動で雇うときも、その間に入った人と重ならないようにする", () => {
    const d = base();
    const req = { id: "h", hrId: "x", request: "", status: "ready" as const, createdAt: 0, auto: true, maxHires: 1,
      candidates: [{ name: "鈴木", role: "r", instructions: "", agent: "claude" as const, model: "", permissionMode: "acceptEdits" as const, avatar: "preset:1", color: "#000", reason: "" }] };
    const out = continueAfterAutoHire({ ...d, hireRequests: [req] }, req, 1);
    const hired = out.employees[out.employees.length - 1];
    expect(hired.name).toBe("鈴木2");
    expect(hired.avatar).toBe("preset:2");
  });
});
