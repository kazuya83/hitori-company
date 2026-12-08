// 権限（エージェントにどこまで任せるか）の表示名と、既定の権限
import type { PermissionMode } from "./types";

export const PERMISSION_LABELS: Record<PermissionMode, string> = {
  acceptEdits: "ファイルの編集は自動で許可",
  plan: "計画だけ（ファイルを変えない）",
  default: "毎回確認（確認が要る操作は止まる）",
  bypassPermissions: "すべて許可（注意）",
};

export const PERMISSION_MODES = Object.keys(PERMISSION_LABELS) as PermissionMode[];

/** 保存されていた値を、使える権限にする（わからなければ「ファイルの編集は自動で許可」） */
export const toPermissionMode = (v: unknown): PermissionMode => (PERMISSION_MODES.includes(v as PermissionMode) ? (v as PermissionMode) : "acceptEdits");
