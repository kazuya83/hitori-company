// 最初から入っている顔写真と、顔・名前が重ならないようにするための決まり（画面に依存しない）
import type { Employee } from "./types";

/** 最初から入っている顔写真（avatars の face0〜49 の順）。人事が候補の顔を選ぶときの説明にも使う */
export const FACE_PRESETS = [

  "20代後半の日本人女性（肩までの黒髪・白いブラウス）",
  "30代前半の日本人男性（短い黒髪・ジャケット）",
  "30代半ばの白人男性（あごひげ・水色のシャツ）",
  "40代の日本人女性（ボブ・ベージュのカーディガン）",
  "20代前半の日本人男性（くせ毛・カジュアル）",
  "30代前半の黒人女性（カーリーヘア・黄色のトップス）",
  "50代の日本人男性（白髪まじり・眼鏡・スーツ）",
  "20代後半の南アジア系女性（長い黒髪・ティールのブラウス）",
  "30代前半の日本人女性（ポニーテール・丸眼鏡・紺のカーディガン）",
  "20代後半の日本人男性（短髪・黒のタートルネック）",
  "20代半ばの韓国人女性（茶色のロングヘア・クリーム色のブラウス）",
  "40代のラテン系男性（あごひげ・グレーのジャケット）",
  "50代後半の日本人女性（銀髪のショート・深緑のジャケット）",
  "22歳くらいの日本人男性（ふわっとした黒髪・デニムシャツ）",
  "30代前半の白人女性（金髪のベリーショート・黒のブラウス）",
  "30代前半の黒人男性（短髪・えんじ色のポロシャツ）",
  "30代半ばの日本人男性（七三分け・黒縁眼鏡・ネクタイ）",
  "30代後半の中国系女性（黒髪のボブ・グレーのジャケット）",
  "20代後半の中東系男性（くせ毛・あごひげ・オリーブのジャケット）",
  "20代半ばの日本人女性（前髪のある茶色のボブ・ピンクのニット）",
  "30代後半の日本人男性（坊主頭・ネイビーのパーカー）",
  "22歳くらいの日本人女性（黒髪ロング・デニムジャケット）",
  "40代の白人女性（赤毛のウェーブ・緑のブラウス）",
  "60代の日本人男性（白髪・ベージュのカーディガン）",
  "20代後半のベトナム系女性（肩までの黒髪・水色のシャツ）",
  "20代後半の南アジア系男性（口ひげ・白いシャツ）",
  "40代の黒人女性（短いナチュラルヘア・紫のブラウス）",
  "20代半ばの白人男性（金髪・そばかす・グレーのパーカー）",
  "30代後半の日本人女性（ゆるいウェーブの茶髪・紺のワンピース）",
  "50代の白人男性（はげ頭・グレーのあごひげ・紺のセーター）",
  "20代後半のフィリピン系男性（ツーブロック・黒のシャツ）",
  "30代前半の日本人女性（ショートヘア・金のピアス・黒のジャケット）",
  "40代の日本人男性（パーマ・無精ひげ・チェックのシャツ）",
  "23歳くらいの黒人男性（短いドレッドヘア・白いシャツ）",
  "30代前半のマレーシア系女性（ベージュのヒジャブ）",
  "50代の日本人女性（眼鏡・パールのネックレス・グレーのスーツ）",
  "20代後半の白人女性（茶色のポニーテール・ストライプのシャツ）",
  "30代後半の韓国人男性（センター分け・ベージュのコート）",
  "40代のラテン系女性（黒髪のロング・赤いブラウス）",
  "20代半ばの日本人男性（明るい色に染めた髪・黒のパーカー）",
  "60代の白人女性（白髪のボブ・水色のカーディガン）",
  "30代前半の中国系男性（細い眼鏡・白いポロシャツ）",
  "23歳くらいの日本人女性（おだんごヘア・黄色のニット）",
  "40代の中東系女性（黒髪・紺のブレザー）",
  "30代半ばの白人男性（長めの茶髪・丸眼鏡・デニムシャツ）",
  "50代の黒人男性（白髪まじりの短髪・眼鏡・スーツ）",
  "20代後半の日本人女性（後ろでまとめた黒髪・白のシャツ）",
  "30代後半のインド系女性（長い黒髪・からし色のブラウス）",
  "20代半ばの日本人男性（くせのある黒髪・ベージュのニット）",
  "40代の日本人男性（ごく短い髪・黒のポロシャツ）",
];

export const FACE_COUNT = FACE_PRESETS.length;

/** "preset:3" なら 3。自分で入れた画像なら null */
export function presetIndex(avatar: string | undefined): number | null {
  const m = /^preset:(\d+)$/.exec(avatar ?? "");
  return m ? Number(m[1]) % FACE_COUNT : null;
}

/** 社員が使っている顔写真の番号（exceptId の人は除く）と、使っている人 */
export function usedFaces(employees: Pick<Employee, "id" | "avatar" | "name">[], exceptId?: string): Map<number, string> {
  const m = new Map<number, string>();
  for (const e of employees) {
    if (e.id === exceptId) continue;
    const i = presetIndex(e.avatar);
    if (i !== null && !m.has(i)) m.set(i, e.name);
  }
  return m;
}

/** 空いている顔写真の番号（prefer が空いていればそれ、なければ若い番号から）。全部使われていれば null */
export function freeFace(used: { has(i: number): boolean }, prefer?: number): number | null {
  if (prefer !== undefined && prefer >= 0 && prefer < FACE_COUNT && !used.has(prefer)) return prefer;
  for (let i = 0; i < FACE_COUNT; i++) if (!used.has(i)) return i;
  return null;
}

/** 名前を比べるための形（前後の空白・「さん」・全角半角・大文字小文字の違いは同じとみなす） */
export const nameKey = (name: string) => name.normalize("NFKC").trim().replace(/\s+/g, "").replace(/さん$/, "").toLowerCase();

/** 同じ名前の社員（exceptId の人は除く） */
export function sameNameEmployee<T extends Pick<Employee, "id" | "name">>(employees: T[], name: string, exceptId?: string): T | undefined {
  const k = nameKey(name);
  return k ? employees.find((e) => e.id !== exceptId && nameKey(e.name) === k) : undefined;
}

/** 使われていない名前にする（重なるときは「佐藤2」のように番号を付ける） */
export function uniqueName(name: string, taken: Iterable<string>): string {
  const keys = new Set([...taken].map(nameKey));
  let out = name;
  for (let n = 2; keys.has(nameKey(out)); n++) out = `${name}${n}`;
  return out;
}

/** 顔写真が重なっている社員に、空いている顔を付け直す（先に登録した人の顔はそのまま） */
export function dedupeFaces<T extends Pick<Employee, "id" | "avatar" | "name" | "createdAt">>(employees: T[]): T[] {
  const used = new Set<number>();
  const dup = new Set<string>();
  for (const e of [...employees].sort((a, b) => a.createdAt - b.createdAt)) {
    const i = presetIndex(e.avatar);
    if (i === null) continue;
    if (used.has(i)) dup.add(e.id);
    else used.add(i);
  }
  if (!dup.size) return employees;
  return employees.map((e) => {
    if (!dup.has(e.id)) return e;
    const f = freeFace(used);
    if (f === null) return e;
    used.add(f);
    return { ...e, avatar: `preset:${f}` };
  });
}
