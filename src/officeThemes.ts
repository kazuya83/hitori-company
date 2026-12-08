// オフィスの見た目のプリセット
import type { OfficeThemeId } from "./types";

export interface OfficeTheme {
  id: OfficeThemeId;
  label: string;
  description: string;
  /** オフィスのまわりの背景 */
  background: string;
  floor: string;
  floorLine: string;
  floorPattern: "planks" | "tiles" | "tatami";
  wallBack: string;
  wallLeft: string;
  wallStroke: string;
  wallPattern: "plain" | "brick" | "shoji" | "neon";
  baseboard: string;
  sky: [string, string];
  windowFrame: string;
  rug: string;
  deskTop: string;
  deskLeg: string;
  chairSeat: string;
  chairBack: string;
  chairLeg: string;
  partition: string;
  cube: string;
  sofa: string;
  sofaBack: string;
  table: string;
  stools: [string, string];
  execDesk: string;
  execLeg: string;
  execChair: string;
  /** 島の縁を光らせる（ナイト） */
  neon?: string;
}

export const OFFICE_THEMES: Record<OfficeThemeId, OfficeTheme> = {
  natural: {
    id: "natural", label: "ナチュラル", description: "木の床と白い壁の、明るいオフィス",
    background: "radial-gradient(circle at 30% 20%, #fbf8f2, #efe9df)",
    floor: "#ecdcc0", floorLine: "#e0cca9", floorPattern: "planks",
    wallBack: "#f3efe8", wallLeft: "#e9e3d9", wallStroke: "#ddd5c8", wallPattern: "plain", baseboard: "#d8cfc1",
    sky: ["#bfe0ff", "#eaf5ff"], windowFrame: "#ffffff", rug: "#d9dfe8",
    deskTop: "#e9d6b4", deskLeg: "#c9ccd2", chairSeat: "#f4f5f7", chairBack: "#eceef1", chairLeg: "#8d939c",
    partition: "#dfe9f2", cube: "#f7f7f5", sofa: "#7c8aa5", sofaBack: "#6d7a94", table: "#e9d6b4", stools: ["#f2c14e", "#e8735a"],
    execDesk: "#8a6a4f", execLeg: "#5d4a3a", execChair: "#3b4250",
  },
  modern: {
    id: "modern", label: "モダン", description: "コンクリート調の床と白い家具の、すっきりしたオフィス",
    background: "radial-gradient(circle at 30% 20%, #f6f7f8, #e4e6ea)",
    floor: "#d6d7d4", floorLine: "#c7c8c4", floorPattern: "tiles",
    wallBack: "#fafafa", wallLeft: "#eeeff1", wallStroke: "#dcdde0", wallPattern: "plain", baseboard: "#2f3237",
    sky: ["#c9dcf0", "#eef4fa"], windowFrame: "#2f3237", rug: "#2f3237",
    deskTop: "#fbfbfb", deskLeg: "#2f3237", chairSeat: "#2a2d33", chairBack: "#23262b", chairLeg: "#4a4f57",
    partition: "#e7ebef", cube: "#ffffff", sofa: "#cfd2d6", sofaBack: "#b9bdc3", table: "#ffffff", stools: ["#2a2d33", "#9aa1aa"],
    execDesk: "#2f3237", execLeg: "#1d1f23", execChair: "#1d1f23",
  },
  cafe: {
    id: "cafe", label: "カフェ", description: "濃い木の床とレンガの壁の、カフェのようなオフィス",
    background: "radial-gradient(circle at 30% 20%, #f7efe6, #e8d9c6)",
    floor: "#b88a5e", floorLine: "#a87b51", floorPattern: "planks",
    wallBack: "#c76b4e", wallLeft: "#b55f44", wallStroke: "#9e523a", wallPattern: "brick", baseboard: "#5a3b26",
    sky: ["#ffe3b8", "#fff5e6"], windowFrame: "#3b2a20", rug: "#8a4b35",
    deskTop: "#6b4a33", deskLeg: "#2b2321", chairSeat: "#3f7d5a", chairBack: "#356b4d", chairLeg: "#2b2321",
    partition: "#e8dcc8", cube: "#efe3cf", sofa: "#3f7d5a", sofaBack: "#336a4b", table: "#6b4a33", stools: ["#d99a00", "#c76b4e"],
    execDesk: "#4a3324", execLeg: "#2b2321", execChair: "#2b2321",
  },
  wa: {
    id: "wa", label: "和モダン", description: "畳の床と障子の壁の、落ち着いたオフィス",
    background: "radial-gradient(circle at 30% 20%, #f6f3e7, #e6e0c9)",
    floor: "#d6cf9a", floorLine: "#bdb47c", floorPattern: "tatami",
    wallBack: "#f7f3e8", wallLeft: "#efe9d8", wallStroke: "#8a6a4f", wallPattern: "shoji", baseboard: "#6b4a33",
    sky: ["#d8ecd6", "#f3f9f1"], windowFrame: "#6b4a33", rug: "#9b3d2e",
    deskTop: "#e8d2a8", deskLeg: "#8a6a4f", chairSeat: "#f1ead8", chairBack: "#e4dbc3", chairLeg: "#8a6a4f",
    partition: "#f7f3e8", cube: "#e8d2a8", sofa: "#5b6b4f", sofaBack: "#4d5c43", table: "#8a6a4f", stools: ["#9b3d2e", "#5b6b4f"],
    execDesk: "#5a3b26", execLeg: "#3b2a20", execChair: "#3b2a20",
  },
  night: {
    id: "night", label: "ナイト", description: "暗い床とネオンの光の、夜のオフィス",
    background: "radial-gradient(circle at 30% 20%, #232838, #12141c)",
    floor: "#2b3040", floorLine: "#343a4d", floorPattern: "tiles",
    wallBack: "#1f2433", wallLeft: "#1a1e2b", wallStroke: "#3a4157", wallPattern: "neon", baseboard: "#7c5cff",
    sky: ["#0b1030", "#2b2f6b"], windowFrame: "#3a4157", rug: "#3a2f6b",
    deskTop: "#3a4052", deskLeg: "#1d2130", chairSeat: "#4a5068", chairBack: "#3f455c", chairLeg: "#1d2130",
    partition: "#4ad6ff", cube: "#2f3547", sofa: "#7c5cff", sofaBack: "#6a4de6", table: "#3a4052", stools: ["#ff4fa3", "#4ad6ff"],
    execDesk: "#2a2f3f", execLeg: "#151824", execChair: "#151824",
    neon: "#4ad6ff",
  },
};

export const THEME_IDS = Object.keys(OFFICE_THEMES) as OfficeThemeId[];
export const themeOf = (id?: string) => OFFICE_THEMES[(id as OfficeThemeId) ?? "natural"] ?? OFFICE_THEMES.natural;
