/** 頼む内容の最初の行から、名前（タスク名・プロジェクト名）を作る。Markdown の記号は取り除く */
export function titleFrom(text: string, max = 40): string {
  const line =
    text
      .split("\n")
      .map((l) => l.trim())
      .find((l) => l && !/^(```|---|\*\*\*|___)/.test(l)) ?? "";
  const plain = line
    .replace(/^(#{1,6}\s+|>\s*|[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+)+/, "")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|\*|_|~~|`)/g, "")
    .trim();
  return plain.length > max ? plain.slice(0, max) + "…" : plain;
}
