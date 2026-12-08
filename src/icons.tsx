// 画面で使うアイコン（線で描く白黒のアイコン。lucide / ISC ライセンス）
import type { ComponentType, SVGProps } from "react";
import {
  BookOpen, Bot, Briefcase, Building, ChartColumn, Check, ChevronDown, ChevronRight, ChevronUp, ClipboardList, Clapperboard,
  Code, Coffee, Cookie, CornerDownRight, Crown, FlaskConical, Folder, FolderKanban, Globe, GripVertical, Headphones, Hourglass, LayoutTemplate, GitBranch, GitCommitHorizontal, GitMerge, GitPullRequest, Upload, Download, RefreshCw, FolderX, FolderOpen, Maximize2, Minimize2, MessageCircleQuestionMark, ShieldCheck, ChevronLeft, SkipForward, PanelLeftClose, PanelLeftOpen, WandSparkles, Lightbulb, ArrowRightLeft,
  Megaphone, Minus, Moon, Newspaper, Palette, PenLine, Play, Plus, Repeat, ScrollText, Send, Settings, Smartphone, Square, Tag,
  Trash, TriangleExclamationPoint, UserCog, UserRoundSearch, Users, Video, Wrench, X,
} from "lucide-react";

export type IconType = ComponentType<SVGProps<SVGSVGElement> & { size?: number | string; strokeWidth?: number | string }>;

export {
  BookOpen, Bot, Briefcase, Building, ChartColumn, Check, ChevronDown, ChevronRight, ChevronUp, ClipboardList, CornerDownRight,
  Crown, Folder, FolderKanban, GripVertical, Hourglass, LayoutTemplate, GitBranch, GitCommitHorizontal, GitMerge, GitPullRequest, Upload, Download, RefreshCw, FolderX, FolderOpen, Maximize2, Minimize2, MessageCircleQuestionMark, ShieldCheck, ChevronLeft, SkipForward, PanelLeftClose, PanelLeftOpen, WandSparkles, Lightbulb, ArrowRightLeft, PenLine, Minus, Play, Plus, Repeat, ScrollText, Send, Settings, Square, Tag, Trash,
  UserCog, UserRoundSearch, Users, X,
};
export const Warning = TriangleExclamationPoint;

/** アイコンを文字の大きさ・色にそろえて出す */
export function Ic({ icon: I, size = 15, className }: { icon: IconType; size?: number; className?: string }) {
  return <I size={size} strokeWidth={1.8} className={`ic ${className ?? ""}`} aria-hidden />;
}

/** 部署のアイコン（キー → アイコン） */
export const DEPT_ICONS: Record<string, { icon: IconType; label: string }> = {
  code: { icon: Code, label: "開発" },
  pen: { icon: PenLine, label: "執筆" },
  video: { icon: Video, label: "動画" },
  film: { icon: Clapperboard, label: "映像制作" },
  news: { icon: Newspaper, label: "メディア" },
  palette: { icon: Palette, label: "デザイン" },
  megaphone: { icon: Megaphone, label: "広報" },
  briefcase: { icon: Briefcase, label: "営業" },
  flask: { icon: FlaskConical, label: "研究" },
  chart: { icon: ChartColumn, label: "分析" },
  wrench: { icon: Wrench, label: "運用" },
  book: { icon: BookOpen, label: "教育" },
  globe: { icon: Globe, label: "海外" },
  tag: { icon: Tag, label: "その他" },
};
export const deptIcon = (key?: string) => (DEPT_ICONS[key ?? ""] ?? DEPT_ICONS.tag).icon;

/** 前の版で部署に使っていた絵文字 → アイコンのキー */
export const EMOJI_TO_DEPT_ICON: Record<string, string> = {
  "💻": "code", "📝": "pen", "📺": "video", "🎬": "film", "🎨": "palette", "📣": "megaphone", "💼": "briefcase",
  "🔬": "flask", "📊": "chart", "🛠": "wrench", "📚": "book", "🌐": "globe", "🏷": "tag",
};

/** 休憩中のようす（キー → アイコン） */
export const CHILL_ICONS: Record<string, IconType> = {
  coffee: Coffee, phone: Smartphone, cookie: Cookie, moon: Moon, headphones: Headphones, book: BookOpen,
};
export { Coffee };
