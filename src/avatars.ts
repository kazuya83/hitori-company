import type { Employee } from "./types";

const files = import.meta.glob("./assets/avatars/face*.jpg", { eager: true, query: "?url", import: "default" }) as Record<string, string>;

/** 最初から入っている顔写真（AI で作った、実在しない人物） */
export const PRESET_AVATARS: string[] = Object.keys(files)
  .sort((a, b) => Number(a.match(/(\d+)/)?.[1]) - Number(b.match(/(\d+)/)?.[1]))
  .map((k) => files[k]);

export function avatarSrc(e: Pick<Employee, "avatar">): string {
  const m = /^preset:(\d+)$/.exec(e.avatar ?? "");
  if (m) return PRESET_AVATARS[Number(m[1]) % PRESET_AVATARS.length] ?? PRESET_AVATARS[0];
  return e.avatar || PRESET_AVATARS[0];
}

/** 選んだ画像を、真ん中で正方形に切り抜いて小さくし、data URL にする */
export async function imageFileToAvatar(file: File, size = 256): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("画像のファイルを選んでください");
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("画像を読み込めませんでした"));
      i.src = url;
    });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size);
    return canvas.toDataURL("image/jpeg", 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}
