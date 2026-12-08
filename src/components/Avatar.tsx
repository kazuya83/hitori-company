import { avatarSrc } from "../avatars";
import type { Employee } from "../types";

export type AvatarMood = "idle" | "working" | "error";

/** 社員の顔写真（丸）。枠の色で状態を示す */
export default function Avatar({
  employee,
  mood,
  size = 64,
}: {
  employee: Pick<Employee, "name" | "avatar" | "color">;
  mood?: AvatarMood;
  size?: number;
}) {
  return (
    <span
      className={`avatar ${mood ? `avatar-${mood}` : ""}`}
      style={{ width: size, height: size, ["--c" as string]: employee.color }}
      title={employee.name}
    >
      <img src={avatarSrc(employee)} alt={employee.name} draggable={false} />
    </span>
  );
}

export const AVATAR_COLORS = ["#3e6ae1", "#e8735a", "#22a06b", "#8e5cf0", "#d99a00", "#e0457b", "#1aa3b5", "#6b7a90"];
