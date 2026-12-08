import { useEffect, useRef, useState } from "react";
import type { OfficeLayout, Pt, Seat } from "../iso";
import { advance, LOUNGE_LINES, route, type Place, type Script, type Step } from "../officeLife";

/** 仕事がない状態がこれだけ続くと、休憩スペースへ行く */
export const IDLE_MS = 20_000;
const SPEED = 1.7; // 1 秒に進む距離（およそ m）
const TICK = 50;

export interface LifePerson {
  id: string;
  /** 仕事中（エージェントが動いている） */
  busy: boolean;
  /** 仕事がなくなった時刻（仕事中・仕事待ちなら null） */
  idleSince: number | null;
  /** 席で待つ（質問・許可の答えを待っている）。休憩スペースへは行かず、休憩中なら席に戻る */
  stay?: boolean;
}

export type ActorMode = "desk" | "walk" | "stand" | "lounge";

export interface ActorView {
  mode: ActorMode;
  x: number;
  y: number;
  /** 画面での向き（1 = 右へ進む / -1 = 左へ進む） */
  dir: 1 | -1;
  /** ラウンジで座っている */
  sitting: boolean;
  /** 話しているセリフ */
  speech?: string;
  /** 休憩中のようす */
  chill?: { icon: string; text: string };
}

interface Actor extends ActorView {
  path: Pt[];
  arrive: { mode: ActorMode; spot?: number } | null;
  queue: Step[];
  waitUntil: number;
  speechFrom: number;
  speechUntil: number;
  spot?: number;
  /** 今立っている所の横の通路 */
  aisleY: number;
}

const placeOfSeat = (s: Seat): Place => ({ x: s.stand.x, y: s.stand.y, aisleY: s.aisleY });

/**
 * 社員それぞれの「今いる場所」と動きを管理する。
 * home は社員の席、scripts は報告・引き継ぎの台本（新しく増えたものから順に動く）。
 */
export function useOfficeLife(layout: OfficeLayout, home: Map<string, Seat>, people: LifePerson[], scripts: Script[]): Map<string, ActorView> {
  const actors = useRef(new Map<string, Actor>());
  const done = useRef(new Set<string>());
  const latest = useRef({ layout, home, people });
  latest.current = { layout, home, people };
  const [, setVersion] = useState(0);

  // 社員が増えたら席に座らせる。席が変わったら（人数が変わって並びが変わったなど）席に戻す
  for (const p of people) {
    const seat = home.get(p.id);
    if (!seat) continue;
    const a = actors.current.get(p.id);
    if (!a) {
      actors.current.set(p.id, {
        mode: "desk", x: seat.sit.x, y: seat.sit.y, dir: 1, sitting: true, path: [], arrive: null, queue: [],
        waitUntil: 0, speechFrom: 0, speechUntil: 0, aisleY: seat.aisleY,
      });
    } else if (a.mode === "desk" && (a.x !== seat.sit.x || a.y !== seat.sit.y)) {
      a.x = seat.sit.x;
      a.y = seat.sit.y;
    }
  }
  for (const id of [...actors.current.keys()]) if (!people.some((p) => p.id === id)) actors.current.delete(id);

  // 新しい台本を、その人の予定に足す
  useEffect(() => {
    for (const s of scripts) {
      if (done.current.has(s.id)) continue;
      done.current.add(s.id);
      const a = actors.current.get(s.actorId);
      if (a) a.queue.push(...s.steps, { goto: "desk" });
    }
  }, [scripts]);

  useEffect(() => {
    let last = Date.now();
    const timer = window.setInterval(() => {
      const now = Date.now();
      const dt = (now - last) / 1000;
      last = now;
      const { layout: L, home: H, people: P } = latest.current;
      let changed = false;
      const byId = new Map(P.map((p) => [p.id, p]));
      const used = new Set([...actors.current.values()].map((a) => a.spot).filter((x): x is number => x !== undefined));

      const placeOf = (a: Actor): Place => {
        if (a.mode === "lounge" && a.spot !== undefined) {
          const s = L.loungeSpots[a.spot];
          return { x: s.x, y: s.y, aisleY: s.aisleY };
        }
        return { x: a.x, y: a.y, aisleY: a.y };
      };
      const walkTo = (a: Actor, id: string, to: Place, arrive: Actor["arrive"]) => {
        const seat = H.get(id);
        // 席に座っているときは、まず椅子の横に立つ
        const from = a.mode === "desk" && seat ? placeOfSeat(seat) : a.mode === "stand" ? { x: a.x, y: a.y, aisleY: a.aisleY } : placeOf(a);
        a.path = route(from, to, L.aisleXs, L.loungeAisleX);
        a.x = a.path[0].x;
        a.y = a.path[0].y;
        a.path.shift();
        if (a.spot !== undefined && arrive?.mode !== "lounge") a.spot = undefined;
        a.mode = "walk";
        a.sitting = false;
        a.chill = undefined;
        a.arrive = arrive;
        a.aisleY = to.aisleY;
      };

      for (const [id, a] of actors.current) {
        const seat = H.get(id);
        if (!seat) continue;
        const me = byId.get(id);
        if (a.speech && now > a.speechUntil) {
          a.speech = undefined;
          changed = true;
        }
        if (a.mode === "walk") {
          const before = project2(a);
          const r = advance({ x: a.x, y: a.y }, a.path, SPEED * dt);
          a.x = r.pos.x;
          a.y = r.pos.y;
          a.path = r.path;
          const after = project2(a);
          if (Math.abs(after - before) > 0.001) a.dir = after > before ? 1 : -1;
          if (!a.path.length) {
            const arr = a.arrive ?? { mode: "stand" };
            a.mode = arr.mode;
            if (arr.mode === "desk") {
              a.x = seat.sit.x;
              a.y = seat.sit.y;
              a.sitting = true;
            } else if (arr.mode === "lounge" && arr.spot !== undefined) {
              const s = L.loungeSpots[arr.spot];
              a.spot = arr.spot;
              a.sitting = s.sit;
              a.chill = LOUNGE_LINES[(jitter(id) / 1000 + arr.spot) % LOUNGE_LINES.length];
            }
            a.arrive = null;
          }
          changed = true;
          continue;
        }
        if (now < a.waitUntil) continue;

        const step = a.queue.shift();
        if (step) {
          changed = true;
          if ("say" in step) {
            a.speech = step.say;
            a.speechFrom = now;
            a.speechUntil = now + step.ms;
            a.waitUntil = now + step.ms;
            if (step.reply) {
              const b = actors.current.get(step.reply.personId);
              if (b) {
                b.speech = step.reply.text;
                b.speechFrom = now + 900;
                b.speechUntil = now + step.ms + 500;
              }
            }
          } else if (step.goto === "desk") {
            if (a.mode !== "desk") walkTo(a, id, placeOfSeat(seat), { mode: "desk" });
          } else {
            const target = H.get(step.personId);
            if (target) {
              // 相手が休憩中なら、席に戻ってもらう
              const b = actors.current.get(step.personId);
              if (b && b.mode === "lounge") b.queue.unshift({ say: "はーい、戻ります", ms: 1200 }, { goto: "desk" });
              walkTo(a, id, visitPlace(target), { mode: "stand" });
            }
          }
          continue;
        }

        // 台本がないとき
        if ((me?.busy || me?.stay) && a.mode !== "desk") {
          if (a.mode === "lounge") a.queue.push({ say: me.busy ? "戻ります！" : "確認があるので戻ります", ms: 1100 });
          a.queue.push({ goto: "desk" });
          changed = true;
        } else if (a.mode === "stand") {
          a.queue.push({ goto: "desk" });
          changed = true;
        } else if (a.mode === "desk" && me && !me.busy && !me.stay && me.idleSince !== null && now - me.idleSince > IDLE_MS + jitter(id)) {
          const free = L.loungeSpots.findIndex((_, i) => !used.has(i));
          if (free >= 0) {
            used.add(free);
            const s = L.loungeSpots[free];
            walkTo(a, id, { x: s.x, y: s.y, aisleY: s.aisleY }, { mode: "lounge", spot: free });
            a.spot = free;
            changed = true;
          }
        }
      }
      // セリフは、話し始める時刻になったら出す
      for (const a of actors.current.values()) if (a.speech && now >= a.speechFrom && now - TICK < a.speechFrom) changed = true;
      if (changed) setVersion((v) => v + 1);
    }, TICK);
    return () => window.clearInterval(timer);
  }, []);

  const now = Date.now();
  const out = new Map<string, ActorView>();
  for (const [id, a] of actors.current)
    out.set(id, { mode: a.mode, x: a.x, y: a.y, dir: a.dir, sitting: a.sitting, speech: a.speech && now >= a.speechFrom ? a.speech : undefined, chill: a.chill });
  return out;
}

/** 人ごとに少しずらす時間（全員が同時に休憩に行かないように）。0〜14 秒 */
const jitter = (id: string) => ([...id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % 15) * 1000;

/** 画面の横方向の位置（向きを決めるため） */
const project2 = (p: { x: number; y: number }) => p.x - p.y;

/** 人の席を訪ねたときに立つ所（椅子の横） */
function visitPlace(target: Seat): Place {
  return { x: target.stand.x, y: target.stand.y, aisleY: target.aisleY };
}
