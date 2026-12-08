import { describe, expect, it } from "vitest";
import { initialData, migrate } from "./data";
import { parseCandidates } from "./hr";

describe("社員を作るときの権限", () => {
  it("最初は「ファイルの編集は自動で許可」。保存した値は読み込み直しても残る", () => {
    expect(initialData().settings.defaultPermissionMode).toBe("acceptEdits");
    expect(migrate({ version: 7, settings: { defaultPermissionMode: "bypassPermissions" } }).settings.defaultPermissionMode).toBe("bypassPermissions");
    expect(migrate({ version: 7, settings: { defaultPermissionMode: "へんな値" } }).settings.defaultPermissionMode).toBe("acceptEdits");
  });
  it("人事の候補も、設定の権限になる", () => {
    const d = { ...initialData(), settings: { ...initialData().settings, defaultPermissionMode: "default" as const } };
    const c = parseCandidates('```json\n{"candidates":[{"name":"高橋","role":"r","permissionMode":"bypassPermissions"}]}\n```', d);
    if ("error" in c) throw new Error(c.error);
    expect(c[0].permissionMode).toBe("default");
  });
});
