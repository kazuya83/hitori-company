import { isTauri } from "./backend";

/** お知らせを出す（Tauri ではネイティブのダイアログ） */
export async function notify(message: string): Promise<void> {
  if (!isTauri) return window.alert(message);
  const { message: show } = await import("@tauri-apps/plugin-dialog");
  await show(message, { title: "ひとりカンパニー" });
}

/** はい／いいえを聞く */
export async function confirmAsk(message: string): Promise<boolean> {
  if (!isTauri) return window.confirm(message);
  const { ask } = await import("@tauri-apps/plugin-dialog");
  return ask(message, { title: "ひとりカンパニー", kind: "warning" });
}
