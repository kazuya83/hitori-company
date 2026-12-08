import { useEffect, useState } from "react";
import RepoSelect from "./RepoSelect";
import TemplatePicker from "./TemplatePicker";
import PersonPicker, { DeptLabel } from "./PersonPicker";
import { ClipboardList, FolderKanban, GitBranch, Ic, PenLine, Send, UserRoundSearch, Warning, Play, Plus, Repeat, Trash, WandSparkles, X } from "../icons";
import { newId, useStore } from "../store";
import { describeFrequency, describeSchedule, frequenciesOf, groupFrequencies, scheduleNextRun, WEEKDAYS, withFrequencies } from "../schedule";
import { parseScheduleText } from "../scheduleText";
import { undoReschedule } from "../reschedule";
import { titleFrom } from "../titles";
import { fmtTime } from "../stats";
import type { Frequency, Schedule } from "../types";
import { confirmAsk } from "../ui";
import Avatar from "./Avatar";
import Modal from "./Modal";
import ExpandableTextarea from "./ExpandableTextarea";
import RelayEditor, { relayValid } from "./RelayEditor";
import ReplanBox from "./ReplanBox";
import { PROJECT_STATUS } from "./ProjectsView";

const TEMPLATES: { label: string; title: string; prompt: string; target: Schedule["target"]; frequency: Frequency }[] = [
  {
    label: "毎日 note を投稿",
    title: "note を投稿する",
    target: "task",
    prompt: "今日の note の記事を 1 本書いて投稿してください。ネタは過去の記事と重ならないものを選び、タイトル・本文・見出し画像までそろえてください。投稿したら URL を報告してください。",
    frequency: { type: "daily", time: "07:00" },
  },
  {
    label: "毎日 YouTube を投稿",
    title: "YouTube の動画を投稿する",
    target: "project",
    prompt: "今日の YouTube の動画を 1 本作って投稿したい。ネタ選び・台本・動画の制作・サムネイル・タイトルと概要欄・アップロードまでを、メンバーで分担して進めてほしい。最後に動画の URL を報告して。",
    frequency: { type: "daily", time: "18:00" },
  },
  {
    label: "毎週の振り返り",
    title: "週の振り返りレポート",
    target: "task",
    prompt: "この 1 週間の作業（コミット・完了したタスク）を振り返り、良かった点・課題・来週やることを短いレポートにまとめてください。",
    frequency: { type: "weekly", days: [5], time: "17:00" },
  },
];

function ScheduleForm({ initial, onClose, onOpenProject }: { initial: Schedule; onClose: () => void; onOpenProject: (id: string) => void }) {
  const { state, dispatch, planSchedule } = useStore();
  const [s, setS] = useState<Schedule>(initial);
  const isNew = !state.data.schedules.some((x) => x.id === initial.id);
  const members = state.data.employees.filter((e) => e.kind === "member");
  const managers = state.data.employees.filter((e) => e.kind === "manager");
  const choices = s.target === "project" ? managers : members;
  const freqs = frequenciesOf(s);
  const hasHR = state.data.employees.some((e) => e.kind === "hr");
  // タスクで「人事に雇ってもらう」なら、担当は空でもよい（最初の回に人事が雇う）
  const assigneeOk = choices.some((e) => e.id === s.employeeId) || (s.target === "task" && !!s.autoHire && hasHR);
  const valid = relayValid(s.target === "project" ? s.relay ?? [] : []) && !!s.title.trim() && !!s.prompt.trim() && assigneeOk && freqs.every((f) => f.type !== "weekly" || f.days.length > 0);
  const setFreqs = (list: Frequency[]) => setS((x) => withFrequencies(x, list));
  const setFreqAt = (i: number, f: Frequency) => setFreqs(freqs.map((x, k) => (k === i ? f : x)));

  // 頼む内容（目標）に日程も書いてあれば、読み取って繰り返しに入れる（例:「平日の9時と18時に note を投稿する」）
  const fromPrompt = s.prompt.trim() ? parseScheduleText(s.prompt) : null;
  const fromPromptKey = fromPrompt ? JSON.stringify(fromPrompt.frequencies) : "";
  // すでに入れた日程（開いたときの内容は、入れ済みとみなして上書きしない）・使わないことにした日程
  const [appliedKey, setAppliedKey] = useState(() => {
    const p0 = initial.prompt.trim() ? parseScheduleText(initial.prompt) : null;
    return p0 ? JSON.stringify(p0.frequencies) : "";
  });
  const [ignoredKey, setIgnoredKey] = useState("");
  // 長い文（資料を貼ったときなど）は、中の時刻を全部拾ってしまうので、自動では入れずにボタンで入れてもらう
  const autoFromPrompt = s.prompt.length <= 200 && s.prompt.split("\n").length <= 3;
  useEffect(() => {
    if (!autoFromPrompt || !fromPrompt || fromPromptKey === appliedKey || fromPromptKey === ignoredKey) return;
    setFreqs(fromPrompt.frequencies);
    setAppliedKey(fromPromptKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromPromptKey]);
  const promptUsed = !!fromPrompt && fromPromptKey === appliedKey && fromPromptKey !== ignoredKey;

  // ことばで決める（「平日の9時と18時、土日は10時」など）
  const [words, setWords] = useState("");
  const parsed = words.trim() ? parseScheduleText(words) : null;
  const applyWords = () => {
    if (!parsed) return;
    setS((x) => {
      const next = withFrequencies(x, parsed.frequencies);
      // 名前・頼む内容が空なら、繰り返し以外の言葉を入れておく
      if (parsed.rest && !x.title.trim()) next.title = titleFrom(parsed.rest, 40);
      if (parsed.rest && !x.prompt.trim()) next.prompt = parsed.rest;
      return next;
    });
    setWords("");
  };

  const save = () => {
    if (!valid) return;
    // 時刻の決め方が変わったら、次に実行する時刻を決め直す
    const changed = JSON.stringify(frequenciesOf(initial)) !== JSON.stringify(freqs) || isNew;
    const nextRunAt = changed ? scheduleNextRun(s, Date.now()) : s.nextRunAt;
    let next: Schedule = { ...s, title: s.title.trim(), nextRunAt };
    // 計画を確認して決めるプロジェクト: 新しく作ったとき・目標やマネージャーを変えたときは、計画を立て直してもらう
    const fixed = s.target === "project" && s.planMode === "fixed";
    const replanNeeded = fixed && (isNew || !s.approvedPlan || initial.prompt !== s.prompt || initial.employeeId !== s.employeeId || initial.planMode !== "fixed");
    const planning = !!s.planProjectId && state.data.projects.some((p) => p.id === s.planProjectId && ["staffing", "planning", "review"].includes(p.status));
    if (replanNeeded) next = { ...next, approvedPlan: undefined };
    dispatch({ type: "upsertSchedule", schedule: next });
    onClose();
    if (replanNeeded && !(planning && initial.prompt === s.prompt && initial.employeeId === s.employeeId)) {
      void planSchedule(next).then((id) => id && onOpenProject(id));
    }
  };

  return (
    <Modal title={isNew ? "定期タスクを作る" : "定期タスクを編集"} onClose={onClose} wide>
      <div className="form-fields">
        {isNew && (
          <TemplatePicker
            hint="押すと、名前・種類・頼む内容・繰り返しが入ります（あとで直せます）"
            items={TEMPLATES.map((t) => ({
              key: t.label,
              label: t.label,
              icon: t.target === "project" ? FolderKanban : ClipboardList,
              title: `${t.target === "project" ? "プロジェクト" : "タスク"}・${describeFrequency(t.frequency)}\n${t.prompt}`,
              onPick: () => {
                const list = t.target === "project" ? managers : members;
                setS(withFrequencies({ ...s, title: t.title, prompt: t.prompt, target: t.target, employeeId: list[0]?.id ?? "" }, [t.frequency]));
              },
            }))}
          />
        )}
        <label>
          <span>名前 <span className="req">必須</span></span>
          <input value={s.title} onChange={(e) => setS({ ...s, title: e.target.value })} placeholder="例: note を投稿する（実行のたびに日付が付きます）" />
        </label>
        <div className="kind-row two">
          <button className={`kind-btn ${s.target === "task" ? "active" : ""}`} onClick={() => setS({ ...s, target: "task", employeeId: members[0]?.id ?? "" })}>
            <b><Ic icon={ClipboardList} /> タスク</b>
            <span>担当の社員に、決まった仕事を頼む</span>
          </button>
          <button className={`kind-btn ${s.target === "project" ? "active" : ""}`} onClick={() => setS({ ...s, target: "project", employeeId: managers[0]?.id ?? "" })}>
            <b><Ic icon={FolderKanban} /> プロジェクト</b>
            <span>マネージャーに目標を渡し、チームで進めてもらう</span>
          </button>
        </div>
        <div className="field">
          <span className="field-label">{s.target === "project" ? "マネージャー" : "担当"}</span>
          <PersonPicker
            people={choices}
            value={s.employeeId}
            onChange={(id) => {
              // プロジェクトなら、マネージャーの部署のリポジトリを最初に選んでおく
              const deptRepo = state.data.departments.find((d) => d.id === state.data.employees.find((e) => e.id === id)?.departmentId)?.repoId;
              setS({ ...s, employeeId: id, repoId: s.target === "project" && s.repoId === undefined ? deptRepo : s.repoId });
            }}
            showReach={s.target === "project"}
            extra={s.target === "task" && s.autoHire && hasHR ? { label: "人事に雇ってもらう", sub: "最初の回に人事が担当を雇い、次からはその人が担当します" } : undefined}
          />
          {choices.length === 0 && !(s.target === "task" && s.autoHire && hasHR) && <span className="muted small">{s.target === "project" ? "マネージャーがいません。" : "社員がいません。"}先に採用してください。</span>}
        </div>
        <label>
          <span>{s.target === "project" ? "目標" : "頼む内容"} <span className="req">必須</span></span>
          <textarea
            rows={5}
            value={s.prompt}
            onChange={(e) => setS({ ...s, prompt: e.target.value })}
            onBlur={() => {
              // 名前が空なら、日程の言葉を外した残りから付ける
              if (fromPrompt?.rest && !s.title.trim()) setS((x) => ({ ...x, title: titleFrom(fromPrompt.rest, 40) }));
            }}
            placeholder={`例: 平日の9時と18時に note を投稿する（日程もいっしょに書くと、下の「繰り返し」に入ります）`}
          />
          {fromPrompt && (
            <div className={`nl-preview prompt-schedule ${promptUsed ? "" : "ignored"}`}>
              <Ic icon={WandSparkles} size={13} />
              <span className="muted small">
                {promptUsed ? "日程を読み取り、繰り返しに入れました:" : autoFromPrompt || ignoredKey === fromPromptKey ? "日程として使っていません:" : "日程らしい言葉がありました（長い文なので、自動では入れていません）:"}
              </span>
              {groupFrequencies(fromPrompt.frequencies).map((g) => (
                <span key={g} className="tag mono"><Ic icon={Repeat} size={11} /> {g}</span>
              ))}
              {promptUsed ? (
                <>
                  {fromPrompt.rest && (
                    <button className="link-btn" onClick={() => setS((x) => ({ ...x, prompt: fromPrompt.rest }))} title={`「${fromPrompt.rest}」だけにします（繰り返しはそのまま）`}>
                      {s.target === "project" ? "目標" : "頼む内容"}から日程の言葉を外す
                    </button>
                  )}
                  <button
                    className="link-btn"
                    onClick={() => {
                      setIgnoredKey(fromPromptKey);
                      setFreqs(frequenciesOf(initial));
                    }}
                  >
                    日程として使わない
                  </button>
                </>
              ) : (
                <button
                  className="link-btn"
                  onClick={() => {
                    setIgnoredKey("");
                    setFreqs(fromPrompt.frequencies);
                    setAppliedKey(fromPromptKey);
                  }}
                >
                  繰り返しに入れる
                </button>
              )}
            </div>
          )}
        </label>
        <div className="field">
          <span className="field-label">繰り返し {freqs.length > 1 && <span className="muted small">（{freqs.length} つ。どれかの時刻が来たら実行します）</span>}</span>
          <div className="nl-schedule">
            <div className="nl-row">
              <Ic icon={WandSparkles} size={14} />
              <input
                value={words}
                onChange={(e) => setWords(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) applyWords();
                }}
                placeholder="ことばで決める（例: 平日の9時と18時、土日は10時 ／ 毎週月・水・金の8時 ／ 3時間ごと ／ 毎月末の18時）"
              />
              <button className="btn small" onClick={applyWords} disabled={!parsed}>入れる</button>
            </div>
            {words.trim() && (
              <div className="nl-preview">
                {parsed ? (
                  <>
                    <span className="muted small">読み取った繰り返し:</span>
                    {parsed.frequencies.map((f, i) => (
                      <span key={i} className="tag mono"><Ic icon={Repeat} size={11} /> {describeFrequency(f)}</span>
                    ))}
                    {parsed.rest && (!s.title.trim() || !s.prompt.trim()) && <span className="muted small">（名前・{s.target === "project" ? "目標" : "頼む内容"}が空なら「{parsed.rest}」も入れます）</span>}
                  </>
                ) : (
                  <span className="muted small">繰り返しを読み取れませんでした。「毎日」「平日」「毎週月曜」「3時間ごと」「毎月1日」と時刻（9時・18:30・午後3時半）を入れてください。</span>
                )}
              </div>
            )}
          </div>
          {freqs.map((f, i) => (
            <div key={i} className="freq-row">
              <label>
                {freqs.length > 1 ? `${i + 1}` : "種類"}
                <select
                  value={f.type}
                  onChange={(e) => {
                    const t = e.target.value as Frequency["type"];
                    const time = "time" in f ? f.time : "09:00";
                    setFreqAt(
                      i,
                      t === "daily" ? { type: "daily", time } : t === "weekly" ? { type: "weekly", days: [1], time } : t === "monthly" ? { type: "monthly", day: 1, time } : { type: "hourly", every: 3 },
                    );
                  }}
                >
                  <option value="daily">毎日</option>
                  <option value="weekly">毎週（曜日）</option>
                  <option value="monthly">毎月</option>
                  <option value="hourly">〇時間ごと</option>
                </select>
              </label>
              {f.type === "weekly" && (
                <div className="weekday-row">
                  {WEEKDAYS.map((w, k) => (
                    <button
                      key={w}
                      className={`day-btn ${f.days.includes(k) ? "active" : ""}`}
                      onClick={() => setFreqAt(i, { ...f, days: f.days.includes(k) ? f.days.filter((x) => x !== k) : [...f.days, k] })}
                    >
                      {w}
                    </button>
                  ))}
                </div>
              )}
              {f.type === "monthly" && (
                <label>
                  日
                  <select value={f.day} onChange={(e) => setFreqAt(i, { ...f, day: Number(e.target.value) })}>
                    {Array.from({ length: 30 }, (_, k) => k + 1).map((d) => (
                      <option key={d} value={d}>{d} 日</option>
                    ))}
                    <option value={31}>月末</option>
                  </select>
                </label>
              )}
              {(f.type === "daily" || f.type === "weekly" || f.type === "monthly") && (
                <label>
                  時刻
                  <input type="time" value={f.time} onChange={(e) => setFreqAt(i, { ...f, time: e.target.value || "09:00" })} />
                </label>
              )}
              {f.type === "hourly" && (
                <label>
                  間隔（時間）
                  <input type="number" min={1} max={168} value={f.every} onChange={(e) => setFreqAt(i, { type: "hourly", every: Math.max(1, Number(e.target.value) || 1) })} />
                </label>
              )}
              {freqs.length > 1 && (
                <button className="icon-btn freq-remove" title="この繰り返しを消す" onClick={() => setFreqs(freqs.filter((_, k) => k !== i))}>
                  <Ic icon={X} size={14} />
                </button>
              )}
            </div>
          ))}
          <button className="btn small add-freq" onClick={() => setFreqs([...freqs, { ...freqs[freqs.length - 1] }])}>
            <Ic icon={Plus} size={12} /> 繰り返しを足す
          </button>
        </div>
        {s.target === "project" && (
          <div className="field">
            <span className="field-label">Git</span>
            <RepoSelect value={s.repoId ?? ""} onChange={(id) => setS({ ...s, repoId: id || undefined })} />
            {s.repoId && <span className="muted small">実行のたびに、新しいブランチと作業フォルダを作ります。終わったらプロジェクトの画面からプッシュ・マージできます。</span>}
          </div>
        )}
        {s.target === "project" && (
          <div className="field">
            <span className="field-label">計画のしかた</span>
            <div className="kind-row two">
              <button className={`kind-btn ${s.planMode === "fixed" ? "active" : ""}`} onClick={() => setS({ ...s, planMode: "fixed" })}>
                <b>最初に計画を確認する（おすすめ）</b>
                <span>マネージャーが計画を立て、プロジェクトの画面で確認して OK すると、毎回その計画で実行します</span>
              </button>
              <button className={`kind-btn ${s.planMode !== "fixed" ? "active" : ""}`} onClick={() => setS({ ...s, planMode: "each" })}>
                <b>毎回計画を立てる</b>
                <span>実行のたびに、マネージャーがその日の計画を立てます</span>
              </button>
            </div>
            {s.planMode === "fixed" ? (
              <span className="muted small">
                {s.approvedPlan
                  ? `OK した計画（${s.approvedPlan.items.length} 件のタスク）で実行します。目標かマネージャーを変えると、計画を立て直してもらいます。`
                  : "保存すると、マネージャーが計画を立てます。プロジェクトの画面で計画を確認して OK するまでは実行しません。"}
              </span>
            ) : (
              <label className="switch">
                <input type="checkbox" checked={s.autoApprove} onChange={(e) => setS({ ...s, autoApprove: e.target.checked })} />
                <span>計画ができたら、確認せずにすぐ始める（オフにすると、毎回計画を確認してから始めます）</span>
              </label>
            )}
          </div>
        )}
        {s.target === "project" && (
          <div className="field">
            <span className="field-label">部署間の連携</span>
            <RelayEditor steps={s.relay ?? []} onChange={(relay) => setS({ ...s, relay: relay.length ? relay : undefined })} fromManagerId={s.employeeId} />
          </div>
        )}
        <label className="switch">
          <input type="checkbox" checked={!!s.autoHire} onChange={(e) => setS({ ...s, autoHire: e.target.checked })} disabled={!hasHR} />
          <span>
            {s.target === "project"
              ? "人事に、足りない社員を自動で雇ってもらう（計画の前に、最大 2 人。毎回、足りているかを見てから雇います）"
              : "担当がいないときは、人事に担当を雇ってもらう（担当を空けておくと、最初の回に人事が雇い、次からはその人が担当します）"}
            {!hasHR && <span className="muted small">　— 人事がいないため使えません</span>}
          </span>
        </label>
        <label className="switch">
          <input type="checkbox" checked={!!s.autoReschedule} onChange={(e) => setS({ ...s, autoReschedule: e.target.checked })} />
          <span>
            エージェントが解析して、実行する時刻を自動で変えてよい
            <span className="muted small">
              　— 作業の中でわかったこと（見られている時間帯など）から、{s.target === "project" ? "マネージャーが最終報告で" : "担当が報告で"}新しい時刻を決めたら、その時刻に変えます。変えた記録が残り、元に戻せます
            </span>
          </span>
        </label>
        <label className="switch">
          <input type="checkbox" checked={s.catchUp} onChange={(e) => setS({ ...s, catchUp: e.target.checked })} />
          <span>アプリを閉じていて時刻を過ぎたら、次に開いたときに 1 回だけ実行する</span>
        </label>
        <p className="hint">定期タスクは、アプリを開いているあいだに動きます。note や YouTube への投稿は、担当のエージェントがそのための道具（ブラウザ操作・MCP など）を使えるときにできます。</p>
      </div>
      <div className="modal-actions">
        <button className="btn" onClick={onClose}>やめる</button>
        <button className="btn primary" onClick={save} disabled={!valid}>
          {s.target === "project" && s.planMode === "fixed" && (isNew || !s.approvedPlan || initial.prompt !== s.prompt || initial.employeeId !== s.employeeId)
            ? `${isNew ? "作って" : "保存して"}計画を立ててもらう`
            : isNew ? "作る" : "保存する"}
        </button>
      </div>
    </Modal>
  );
}

export function blankSchedule(): Schedule {
  return {
    id: newId(), title: "", target: "task", employeeId: "", prompt: "", autoApprove: true, planMode: "fixed",
    frequency: { type: "daily", time: "09:00" }, enabled: true, catchUp: true, autoHire: false, nextRunAt: 0, createdAt: Date.now(),
  };
}

export default function SchedulesView({ onOpenProject, onOpenLog }: { onOpenProject: (id: string) => void; onOpenLog: (id: string) => void }) {
  const { state, dispatch, runScheduleNow } = useStore();
  const [editing, setEditing] = useState<Schedule | null>(null);
  // 変更を伝える欄を開いている定期タスク
  const [changing, setChanging] = useState<string | null>(null);
  const { schedules, employees, tasks, projects } = state.data;

  const remove = async (s: Schedule) => {
    if (await confirmAsk(`「${s.title}」を削除しますか？（これまでに作ったタスクとプロジェクトは残ります）`)) dispatch({ type: "deleteSchedule", id: s.id });
  };

  return (
    <div className="page">
      <header className="page-head">
        <h1>定期タスク</h1>
        <button className="btn primary" onClick={() => setEditing(blankSchedule())}><Ic icon={Plus} /> 定期タスクを作る</button>
      </header>
      {schedules.length === 0 ? (
        <div className="empty">「毎日 note を投稿する」「毎日 YouTube の動画を作る」のような、決まった時刻にくり返す仕事を作れます。</div>
      ) : (
        <div className="schedule-list">
          {[...schedules].sort((a, b) => a.createdAt - b.createdAt).map((s) => {
            const who = employees.find((e) => e.id === s.employeeId);
            const history = [
              ...tasks.filter((t) => t.scheduleId === s.id).map((t) => ({ id: t.id, at: t.createdAt, title: t.title, status: t.status, kind: "task" as const, runId: t.lastRunId })),
              ...projects.filter((p) => p.scheduleId === s.id).map((p) => ({ id: p.id, at: p.createdAt, title: p.title, status: p.status, kind: "project" as const, runId: undefined, planFor: !!p.planFor })),
            ].sort((a, b) => b.at - a.at).slice(0, 5);
            // 計画の確認（OK すると定期タスクに保存するだけで、実行はしない）のうち、いちばん新しく OK したもの＝いま使っている計画
            const currentPlanId = projects.filter((p) => p.planFor === s.id && p.status === "done").sort((a, b) => b.createdAt - a.createdAt)[0]?.id;
            const ranOnce = history.some((h) => !("planFor" in h && h.planFor));
            return (
              <div key={s.id} className={`schedule-card ${s.enabled ? "" : "off"}`}>
                <div className="schedule-head">
                  <label className="switch" title={s.enabled ? "オン" : "オフ"}>
                    <input type="checkbox" checked={s.enabled} onChange={(e) => dispatch({ type: "upsertSchedule", schedule: { ...s, enabled: e.target.checked, nextRunAt: e.target.checked ? scheduleNextRun(s, Date.now()) : s.nextRunAt } })} />
                  </label>
                  <div className="schedule-main">
                    <div className="schedule-title" title={s.title}><Ic icon={s.target === "project" ? FolderKanban : ClipboardList} size={16} /> <span className="schedule-title-text">{s.title}</span></div>
                    <div className="run-facts">
                      <FrequencyChips schedule={s} />
                      {s.repoId && s.target === "project" && (
                        <span className="tag mono"><Ic icon={GitBranch} size={12} /> {state.data.repositories.find((r) => r.id === s.repoId)?.name ?? "リポジトリ"}</span>
                      )}
                      {s.autoHire && s.target === "project" && <span className="tag mono"><Ic icon={UserRoundSearch} size={12} /> 自動で採用</span>}
                      {!who && s.autoHire && s.target === "task" ? <span className="tag mono"><Ic icon={UserRoundSearch} size={12} /> 担当は人事が雇います</span> : who ? <span className="task-assignee"><Avatar employee={who} size={18} />{who.name}{s.target === "project" ? "（マネージャー）" : ""}<DeptLabel employee={who} /></span> : <span className="task-error">担当がいません</span>}
                      {s.enabled && <span>次回 {fmtTime(s.nextRunAt)}</span>}
                      {s.lastRunAt && <span className="muted">前回 {fmtTime(s.lastRunAt)}</span>}
                    </div>
                  </div>
                  <div className="row">
                    <button className="btn small primary" onClick={() => runScheduleNow(s.id)} disabled={!who && !(s.autoHire && s.target === "task")}><Ic icon={Play} size={11} /> 今すぐ実行</button>
                    <button className="btn small" onClick={() => setChanging(changing === s.id ? null : s.id)}><Ic icon={PenLine} size={11} /> 変更を伝える</button>
                    <button className="btn small" onClick={() => setEditing(s)}>編集</button>
                    <button className="btn small ghost" onClick={() => remove(s)} aria-label="削除"><Ic icon={Trash} size={13} /></button>
                  </div>
                </div>
                <div className="task-prompt">{s.prompt}</div>
                {s.target === "project" && s.planMode === "fixed" && <SchedulePlan schedule={s} onOpenProject={onOpenProject} />}
                {(s.autoReschedule || (s.rescheduleLog?.length ?? 0) > 0) && <RescheduleLog schedule={s} onOpenLog={onOpenLog} />}
                {changing === s.id && <ScheduleChangeBox schedule={s} onClose={() => setChanging(null)} onOpenProject={onOpenProject} />}
                {s.lastError && <div className="task-error"><Ic icon={Warning} size={13} /> {s.lastError}</div>}
                {history.length > 0 && !ranOnce && s.enabled && <span className="muted small">まだ実行していません（次回 {fmtTime(s.nextRunAt)}）。下は計画の確認の記録です。</span>}
                {history.length > 0 && (
                  <ul className="mini-list">
                    {history.map((h) => {
                      const plan = "planFor" in h && h.planFor;
                      return (
                        <li key={h.id} className="clickable" onClick={() => (h.kind === "project" ? onOpenProject(h.id) : h.runId && onOpenLog(h.runId))}>
                          <span>
                            {plan ? <span className="tag review">計画の確認</span> : <span className="tag">実行</span>}{" "}
                            {plan ? h.title.replace(/^計画の確認:\s*/, "").replace(/（定期タスク）$/, "") : h.title}
                          </span>
                          <span className="muted small">{fmtTime(h.at)}</span>
                          <span className={`tag ${h.status === "done" ? "success" : h.status === "failed" ? "error" : h.status === "running" ? "running" : h.status === "review" ? "review" : ""}`}>
                            {plan
                              ? h.status === "done"
                                ? h.id === currentPlanId ? "OK・いま使っている計画" : "OK・前の計画"
                                : h.status === "review" ? "確認待ち" : PROJECT_STATUS[h.status as keyof typeof PROJECT_STATUS]
                              : h.kind === "project"
                                ? PROJECT_STATUS[h.status as keyof typeof PROJECT_STATUS]
                                : { todo: "待機中", running: "実行中", done: "完了", failed: "失敗" }[h.status as "todo"]}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      )}
      {editing && <ScheduleForm initial={editing} onClose={() => setEditing(null)} onOpenProject={onOpenProject} />}
    </div>
  );
}

/** 計画を確認して決める定期タスク: 計画の状態（作成中・確認待ち・OK）と、OK した計画のタスク */
function SchedulePlan({ schedule: s, onOpenProject }: { schedule: Schedule; onOpenProject: (id: string) => void }) {
  const { state, planSchedule } = useStore();
  const [open, setOpen] = useState(false);
  const planProject = s.planProjectId ? state.data.projects.find((p) => p.id === s.planProjectId) : undefined;
  const inProgress = planProject && ["staffing", "planning", "review"].includes(planProject.status);
  const person = (id: string | null) => state.data.employees.find((e) => e.id === id);
  return (
    <div className="schedule-plan">
      {inProgress ? (
        <>
          <span className={`tag ${planProject!.status === "review" ? "review" : "running"}`}>
            {planProject!.status === "review" ? "計画の確認待ち" : "計画を作成中"}
          </span>
          <button className="link-btn" onClick={() => onOpenProject(planProject!.id)}>
            {planProject!.status === "review" ? "計画を確認する" : "プロジェクトを開く"}
          </button>
          {s.approvedPlan && <span className="muted small">（OK するまでは、前の計画で実行します）</span>}
        </>
      ) : s.approvedPlan ? (
        <>
          <span className="tag success">計画 OK</span>
          <button className="link-btn" onClick={() => setOpen(!open)}>{s.approvedPlan.items.length} 件のタスク{open ? "を閉じる" : "を見る"}</button>
          <button className="link-btn" onClick={() => setOpen(!open)}>{open ? "計画を閉じる" : "計画を立て直す"}</button>
        </>
      ) : (
        <>
          <span className="tag error">計画がまだありません</span>
          <button className="link-btn" onClick={() => void planSchedule(s).then((id) => id && onOpenProject(id))}>マネージャーに計画を立ててもらう</button>
        </>
      )}
      {open && s.approvedPlan && (
        <div className="schedule-replan">
          <ReplanBox label="この計画を立て直してもらう" onSubmit={(fb) => planSchedule(s, fb).then((id) => id && onOpenProject(id))} />
        </div>
      )}
      {open && s.approvedPlan && (
        <ol className="schedule-plan-items">
          {s.approvedPlan.items.map((it) => {
            const who = person(it.assigneeId);
            return (
              <li key={it.key}>
                <span>{it.title}</span>
                {who ? <span className="task-assignee"><Avatar employee={who} size={16} />{who.name}</span> : <span className="task-error">担当がいません</span>}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

/** 繰り返しを、同じ日の決め方ごとにまとめたチップで出す（多いときは、はじめの 3 つと「ほか N 件」） */
function FrequencyChips({ schedule }: { schedule: Schedule }) {
  const [all, setAll] = useState(false);
  const groups = groupFrequencies(frequenciesOf(schedule));
  const shown = all ? groups : groups.slice(0, 3);
  return (
    <span className="freq-chips" title={describeSchedule(schedule)}>
      {shown.map((g) => (
        <span key={g} className="tag mono"><Ic icon={Repeat} size={12} /> {g}</span>
      ))}
      {groups.length > 3 && (
        <button className="link-btn" onClick={() => setAll(!all)}>{all ? "閉じる" : `ほか ${groups.length - 3} 件`}</button>
      )}
    </span>
  );
}

/** 定期タスクに変更を伝える（次からの回の内容に足す。いま動いている回にも伝えられる） */
function ScheduleChangeBox({ schedule: s, onClose, onOpenProject }: { schedule: Schedule; onClose: () => void; onOpenProject: (id: string) => void }) {
  const { state, changeSchedule } = useStore();
  const [text, setText] = useState("");
  const [now, setNow] = useState(true);
  const runningProjects = state.data.projects.filter((p) => p.scheduleId === s.id && !p.planFor && p.status === "running");
  const runningTasks = state.data.tasks.filter((t) => t.scheduleId === s.id && !t.superseded && (t.status === "running" || t.status === "todo"));
  const hasCurrent = runningProjects.length + runningTasks.length > 0;
  const fixed = s.target === "project" && s.planMode === "fixed" && !!s.approvedPlan;
  const send = async () => {
    const id = await changeSchedule(s.id, text, hasCurrent && now);
    onClose();
    if (id) onOpenProject(id);
  };
  return (
    <div className="replan-box">
      <b>変更を伝える</b>
      <ExpandableTextarea
        minRows={3}
        value={text}
        autoFocus
        onChange={(e) => setText(e.target.value)}
        placeholder={"例: 記事の長さは 2000 字くらいにして。見出し画像は横長にしてほしい。"}
      />
      <ul className="change-effects">
        <li>次からの回は、{s.target === "project" ? "目標" : "頼む内容"}にこの変更を足して実行します。</li>
        {fixed && <li>決まった計画で動いているので、マネージャーが変更に合わせて計画を立て直します。確認して OK するまでは、今の計画で動きます。</li>}
      </ul>
      {hasCurrent && (
        <label className="switch">
          <input type="checkbox" checked={now} onChange={(e) => setNow(e.target.checked)} />
          <span>
            いま動いている回にも伝える
            <span className="muted small">
              （{[...runningProjects.map((p) => p.title), ...runningTasks.map((t) => t.title)].join("、")}）
            </span>
          </span>
        </label>
      )}
      <div className="row">
        <button className="btn primary" onClick={send} disabled={!text.trim()}>伝える <Ic icon={Send} size={12} /></button>
        <button className="btn" onClick={onClose}>やめる</button>
      </div>
    </div>
  );
}

/** 時刻の自動変更: オンであることと、自動で変えた記録（いちばん新しいものは元に戻せる） */
function RescheduleLog({ schedule: s, onOpenLog }: { schedule: Schedule; onOpenLog: (id: string) => void }) {
  const { dispatch } = useStore();
  const [all, setAll] = useState(false);
  const log = [...(s.rescheduleLog ?? [])].reverse();
  const shown = all ? log : log.slice(0, 1);
  return (
    <div className="reschedule-log">
      <div className="row">
        {s.autoReschedule ? (
          <span className="tag mono"><Ic icon={WandSparkles} size={11} /> 時刻の自動変更 オン</span>
        ) : (
          <span className="tag">時刻の自動変更 オフ</span>
        )}
        {log.length === 0 && <span className="muted small">まだ時刻は変わっていません。</span>}
        {log.length > 1 && <button className="link-btn" onClick={() => setAll(!all)}>{all ? "閉じる" : `記録をすべて見る（${log.length} 件）`}</button>}
      </div>
      {shown.map((e, i) => (
        <div key={e.at} className="reschedule-entry">
          <span className="muted small">{fmtTime(e.at)}</span>
          <span className="small">
            {groupFrequencies(e.before).join(" / ")} <b>→</b> {groupFrequencies(e.after).join(" / ")}
          </span>
          {e.reason && <span className="muted small">理由: {e.reason}</span>}
          <button className="link-btn" onClick={() => onOpenLog(e.runId)}>ログ</button>
          {i === 0 && (
            <button
              className="link-btn"
              onClick={async () => {
                if (await confirmAsk(`時刻を「${groupFrequencies(e.before).join(" / ")}」に戻しますか？`))
                  dispatch({ type: "upsertSchedule", schedule: undoReschedule(s) });
              }}
            >
              元に戻す
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
