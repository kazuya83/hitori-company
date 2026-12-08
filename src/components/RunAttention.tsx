import { useState } from "react";
import { Check, ChevronLeft, Ic, MessageCircleQuestionMark, Send, ShieldCheck, SkipForward } from "../icons";
import { formatAnswers, type Question } from "../questions";
import { useStore } from "../store";
import { attentionOfRun, type Attention } from "../attention";
import Avatar from "./Avatar";
import type { AppData, Employee, Run } from "../types";
import { confirmAsk } from "../ui";
import ExpandableTextarea from "./ExpandableTextarea";

/** 質問に 1 問ずつ答える */
export function QuestionPanel({
  who, about, questions, onSubmit, blocked, onDismiss,
}: {
  who: string;
  /** 何についての質問か（マネージャーがメンバーの代わりに聞くときなど） */
  about?: string;
  questions: Question[];
  onSubmit: (text: string) => Promise<void> | void;
  /** 今は送れない理由（作業中など） */
  blocked?: string;
  /** 答えずに、この質問を閉じる */
  onDismiss?: () => void;
}) {
  const [i, setI] = useState(0);
  const [answers, setAnswers] = useState<string[]>(() => questions.map(() => ""));
  const [sending, setSending] = useState(false);
  const done = i >= questions.length;
  const q = questions[Math.min(i, questions.length - 1)];
  const setAnswer = (v: string) => setAnswers((a) => a.map((x, k) => (k === i ? v : x)));
  const next = () => setI((x) => x + 1);
  const send = async () => {
    const text = formatAnswers(questions, answers);
    if (!text) return;
    setSending(true);
    try {
      await onSubmit(text);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="qa-panel">
      <div className="qa-head">
        <Ic icon={MessageCircleQuestionMark} size={15} />
        <b>{who} さんからの質問</b>
        {about && <span className="muted small qa-about">{about}</span>}
        <span className="muted small">{done ? "答えの確認" : `${i + 1} / ${questions.length}`}</span>
        <div className="qa-dots">
          {questions.map((_, k) => (
            <button key={k} type="button" className={`qa-dot ${k === i ? "current" : ""} ${answers[k].trim() ? "answered" : ""}`} onClick={() => setI(k)} aria-label={`${k + 1} 問目`} />
          ))}
        </div>
      </div>
      {!done ? (
        <>
          <div className="qa-question">{q.question}</div>
          {q.options.length > 0 && (
            <div className="qa-options">
              {q.options.map((o) => (
                <button
                  key={o}
                  type="button"
                  className={`qa-option ${answers[i] === o ? "selected" : ""}`}
                  onClick={() => {
                    setAnswer(o);
                    next();
                  }}
                >
                  {answers[i] === o && <Ic icon={Check} size={13} />}
                  {o}
                </button>
              ))}
            </div>
          )}
          <ExpandableTextarea
            minRows={2}
            value={q.options.includes(answers[i]) ? "" : answers[i]}
            onChange={(e) => setAnswer(e.target.value)}
            placeholder={q.options.length ? "ほかの答え・補足（自由に書けます）" : "答えを書く"}
            onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) next(); }}
          />
          <div className="row">
            <button className="btn" disabled={i === 0} onClick={() => setI(i - 1)}><Ic icon={ChevronLeft} size={13} /> 前へ</button>
            <button className="btn ghost" onClick={next}><Ic icon={SkipForward} size={13} /> {answers[i].trim() ? "次へ" : "答えずに次へ"}</button>
          </div>
        </>
      ) : (
        <>
          <ul className="qa-summary">
            {questions.map((x, k) => (
              <li key={k} onClick={() => setI(k)}>
                <span className="muted small">Q{k + 1}. {x.question}</span>
                <span>{answers[k].trim() || <span className="muted">（答えない）</span>}</span>
              </li>
            ))}
          </ul>
          <div className="row">
            <button className="btn" onClick={() => setI(questions.length - 1)}><Ic icon={ChevronLeft} size={13} /> 戻る</button>
            <button className="btn primary" disabled={sending || !!blocked || !answers.some((a) => a.trim())} onClick={send}>
              {who} さんに答えを送る <Ic icon={Send} size={13} />
            </button>
            {blocked && <span className="hint">{blocked}</span>}
            {onDismiss && <button className="link-btn" onClick={onDismiss} title="答えずに、この質問を閉じます">答えない</button>}
          </div>
        </>
      )}
    </div>
  );
}

/** 質問・許可を出している人（プロジェクトのものは、そのプロジェクトのマネージャーがまとめて聞く） */
function askerOf(data: AppData, run: Run): { asker?: Employee; about?: string } {
  const member = data.employees.find((e) => e.id === run.employeeId);
  const project = run.projectId ? data.projects.find((p) => p.id === run.projectId) : undefined;
  const manager = project ? data.employees.find((e) => e.id === project.managerId) : undefined;
  if (manager && run.kind === "task" && manager.id !== member?.id)
    return { asker: manager, about: `${member?.name ?? ""} さんの「${run.taskTitle}」について` };
  return { asker: member };
}

/** 許可して続ける指示 */
const allowText = (run: Run) => `さきほど許可されずにできなかった操作（${run.denials!.join(" / ")}）を許可しました。止まったところから続けてください。`;
const allowConfirm = (runs: Run[], data: AppData) =>
  `次の操作を許可して続けてもらいますか？\n\n${runs
    .map((r) => `【${data.employees.find((e) => e.id === r.employeeId)?.name ?? ""}・${r.taskTitle}】\n${r.denials!.map((d) => `・${d}`).join("\n")}`)
    .join("\n\n")}\n\n続きは「すべて許可」で動きます（確認なしでコマンドの実行や、作業フォルダの外の読み書きもできます）。担当が別の仕事中なら、手が空いてから続けます。`;

/**
 * 実行の結果に、質問や「許可されずに断られた操作」があれば出す。
 * 質問の答え・許可は、同じ会話の続きとして送る（担当が作業中なら、手が空いてから送る）。
 * 最終報告の質問は、プロジェクトの続きとして頼む
 */
export default function RunAttention({ run, only }: { run: Run; only?: "question" | "denial" }) {
  const { state, dispatch, continueProject } = useStore();
  const emp = state.data.employees.find((e) => e.id === run.employeeId);
  const task = state.data.tasks.find((t) => t.id === run.taskId);
  const project = state.data.projects.find((p) => p.id === run.projectId);
  if (run.status === "running" || !emp) return null;
  const pending = attentionOfRun(state.data, run.id);
  const showQ = only !== "denial" && pending.some((x) => x.kind === "question");
  const showD = only !== "question" && pending.some((x) => x.kind === "denial");
  if (!showQ && !showD) return null;
  const { asker, about } = askerOf(state.data, run);
  const waitHint = task?.status === "running" ? `${emp.name} さんがこのタスクを進めているので、終わってから送ります。` : undefined;

  const answer = async (text: string) => {
    if (run.kind === "report" && project) await continueProject(project.id, text);
    else if (task) dispatch({ type: "queueFollowUp", taskId: task.id, text });
    dispatch({ type: "markAnswered", runId: run.id });
  };
  const allow = async () => {
    if (!task || !run.denials) return;
    if (!(await confirmAsk(allowConfirm([run], state.data)))) return;
    dispatch({ type: "queueFollowUp", taskId: task.id, text: allowText(run), mode: "bypassPermissions" });
    dispatch({ type: "markDenialsHandled", runId: run.id });
  };

  return (
    <div className="run-attention" id={`attention-${run.id}`}>
      {showD && (
        <div className="denials-box">
          <div className="qa-head">
            <Ic icon={ShieldCheck} size={15} />
            <b>{asker && asker.id !== emp.id ? `${asker.name} さんからの許可のお願い` : "許可されずにできなかった操作"}</b>
            {about && <span className="muted small qa-about">{about}</span>}
          </div>
          <ul>
            {run.denials!.map((d) => (
              <li key={d}><code>{d}</code></li>
            ))}
          </ul>
          <div className="row">
            <button className="btn primary" onClick={allow}>
              <Ic icon={ShieldCheck} size={13} /> 許可して続ける
            </button>
            <span className="hint">{waitHint ?? "同じ会話の続きで、止まったところから続けてもらいます。"}</span>
            <button className="link-btn" onClick={() => dispatch({ type: "markDenialsHandled", runId: run.id })} title="許可せずに、このお知らせを消します">許可しない</button>
          </div>
        </div>
      )}
      {showQ && (
        <QuestionPanel
          who={asker?.name ?? emp.name}
          about={about}
          questions={run.questions!}
          onSubmit={answer}
          blocked={waitHint}
          onDismiss={() => dispatch({ type: "markAnswered", runId: run.id })}
        />
      )}
    </div>
  );
}

/**
 * 対応が必要なことをまとめて出す。許可のお願いが 2 件以上あれば、1 回でまとめて許可できる
 */
export function AttentionList({ items, onOpenLog }: { items: Attention[]; onOpenLog?: (runId: string) => void }) {
  const { state, dispatch } = useStore();
  const denials = items.filter((a) => a.kind === "denial").map((a) => a.run);
  const grouped = denials.length >= 2;
  const runs = [...new Map(items.filter((a) => !grouped || a.kind === "question").map((a) => [a.run.id, a.run])).values()];
  const allowAll = async () => {
    if (!(await confirmAsk(allowConfirm(denials, state.data)))) return;
    for (const r of denials) {
      dispatch({ type: "queueFollowUp", taskId: r.taskId, text: allowText(r), mode: "bypassPermissions" });
      dispatch({ type: "markDenialsHandled", runId: r.id });
    }
  };
  const label = (r: Run) => {
    const who = state.data.employees.find((e) => e.id === r.employeeId);
    return (
      <div className="muted small attention-label">
        {who && <span className="task-assignee"><Avatar employee={who} size={18} />{who.name}</span>}
        <span>・{r.kind === "report" ? "最終報告" : r.taskTitle}</span>
        {onOpenLog && <button className="link-btn" onClick={() => onOpenLog(r.id)}>ログ</button>}
      </div>
    );
  };
  return (
    <>
      {grouped && (
        <div className="denials-box" id={`attention-group`}>
          <div className="qa-head">
            <Ic icon={ShieldCheck} size={15} />
            <b>許可のお願い（{denials.length} 件まとめて）</b>
          </div>
          {denials.map((r) => (
            <div key={r.id} id={`attention-${r.id}`} className="denial-group-item">
              {label(r)}
              <ul>
                {r.denials!.map((d) => (
                  <li key={d}><code>{d}</code></li>
                ))}
              </ul>
            </div>
          ))}
          <div className="row">
            <button className="btn primary" onClick={allowAll}>
              <Ic icon={ShieldCheck} size={13} /> まとめて許可して続ける
            </button>
            <span className="hint">それぞれの担当が、同じ会話の続きで止まったところから続けます（別の仕事中なら、手が空いてから）。</span>
            <button className="link-btn" onClick={() => denials.forEach((r) => dispatch({ type: "markDenialsHandled", runId: r.id }))}>
              許可しない
            </button>
          </div>
        </div>
      )}
      {runs.map((r) => (
        <div key={r.id} className="attention-item">
          {label(r)}
          <RunAttention run={r} only={grouped ? "question" : undefined} />
        </div>
      ))}
    </>
  );
}
