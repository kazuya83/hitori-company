// 作業フォルダの置き場所の下を、自動で整理する
//   <置き場所>/社員/<社員の名前>                 … 社員に 1 人で頼んだ仕事
//   <置き場所>/プロジェクト/<プロジェクト名>-<ID>  … プロジェクトの共有フォルダ（git なら worktree）
import type { Employee, Project } from "./types";

export const MEMBERS_DIR = "社員";
export const PROJECTS_DIR = "プロジェクト";

/** フォルダ名に使えない文字を取り除く（Mac・Windows どちらでも使える名前にする） */
export function safeName(name: string, fallback = "名前なし"): string {
  const s = name
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "")
    .replace(/\s+/g, " ")
    .replace(/^[.\s]+|[.\s]+$/g, "")
    .slice(0, 40);
  return s || fallback;
}

const join = (root: string, ...parts: string[]) => [root.replace(/[\\/]+$/, ""), ...parts].join("/");

/** 社員の作業フォルダ（指定がなければ、置き場所の下に自動で） */
export function employeeDir(root: string, e: Pick<Employee, "name" | "id" | "workdir">): string {
  return e.workdir.trim() || join(root, MEMBERS_DIR, safeName(e.name, e.id.slice(0, 8)));
}

/** プロジェクトのフォルダ（git を使わないときの共有フォルダ・git の worktree） */
export function projectDir(root: string, p: Pick<Project, "id" | "title">): string {
  return join(root, PROJECTS_DIR, `${safeName(p.title, "プロジェクト")}-${p.id.replace(/[^a-zA-Z0-9]/g, "").slice(0, 6)}`);
}
