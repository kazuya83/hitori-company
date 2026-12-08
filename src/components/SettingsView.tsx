import { useEffect, useState } from "react";
import { Check, Folder, FolderOpen, GitBranch, Ic, Plus, RefreshCw, ShieldCheck, Trash, Users, Warning } from "../icons";
import { useWorkspaceRoot } from "../useWorkspaceRoot";
import { MEMBERS_DIR, PROJECTS_DIR } from "../workspace";
import { inspectRepo, type GitRun } from "../gitOps";
import { newId } from "../store";
import { confirmAsk } from "../ui";
import type { PermissionMode, Repository } from "../types";
import { PERMISSION_LABELS, PERMISSION_MODES } from "../permissions";
import { AGENT_IDS, AGENTS } from "../agents";
import { backend } from "../backend";
import { MAX_AUTO_RESUME } from "../resume";
import { useStore } from "../store";
import type { AgentId, AgentSettings } from "../types";

function AgentRow({ id }: { id: AgentId }) {
  const { state, dispatch } = useStore();
  const saved = state.data.settings.agents[id];
  const info = AGENTS[id];
  const [draft, setDraft] = useState<AgentSettings>(saved);
  const [check, setCheck] = useState<{ ok: boolean; text: string } | null>(null);
  const [checking, setChecking] = useState(false);
  const dirty = draft.command !== saved.command || draft.model !== saved.model;
  const users = state.data.employees.filter((e) => e.agent === id).length;

  const update = (next: AgentSettings) =>
    dispatch({ type: "settings", settings: { agents: { ...state.data.settings.agents, [id]: next } } });

  const test = async () => {
    setChecking(true);
    setCheck(null);
    try {
      setCheck({ ok: true, text: await backend.detectAgent(draft.command, info.defaultCmd) });
    } catch (e) {
      setCheck({ ok: false, text: String(e) });
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className={`agent-row ${saved.enabled ? "" : "off"}`}>
      <div className="agent-head">
        <label className="switch">
          <input type="checkbox" checked={saved.enabled} onChange={(e) => update({ ...saved, enabled: e.target.checked })} />
          <span>
            <b>{info.label}</b> <span className="muted small">{info.vendor}</span>
          </span>
        </label>
        {users > 0 && <span className="tag">{users} 人が使用中</span>}
      </div>
      {saved.enabled && (
        <div className="agent-body">
          <div className="two-col">
            <label>
              コマンドの場所
              <input value={draft.command} onChange={(e) => setDraft({ ...draft, command: e.target.value })} placeholder={`空なら ${info.defaultCmd}`} />
            </label>
            <label>
              既定のモデル
              <input list={`models-${id}`} value={draft.model} onChange={(e) => setDraft({ ...draft, model: e.target.value })} placeholder="空なら CLI の既定" />
              <datalist id={`models-${id}`}>
                {info.modelHints.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </label>
          </div>
          <div className="row">
            <button className="btn" onClick={test} disabled={checking}>{checking ? "確認中…" : "確かめる"}</button>
            <button className="btn primary" disabled={!dirty} onClick={() => update({ ...saved, command: draft.command.trim(), model: draft.model.trim() })}>
              保存
            </button>
          </div>
          {check && <div className={check.ok ? "ok-box" : "task-error"}><Ic icon={check.ok ? Check : Warning} size={13} /> {check.text}</div>}
          <p className="hint">{info.loginHint}</p>
        </div>
      )}
    </div>
  );
}

function ConcurrencySection() {
  const { state, dispatch } = useStore();
  const n = state.data.settings.maxConcurrentPerEmployee;
  return (
    <section className="card form-fields">
      <h3><Ic icon={Users} size={15} /> 同時に進められる仕事の数（1 人あたり）</h3>
      <div className="seg concurrency">
        {[1, 2, 3, 4, 5].map((k) => (
          <button key={k} className={n === k ? "active" : ""} onClick={() => dispatch({ type: "settings", settings: { maxConcurrentPerEmployee: k } })}>
            {k} 件
          </button>
        ))}
      </div>
      <p className="hint">
        同じ人に、この数までの仕事を同時に任せます（プロジェクトのタスク・ひとりで頼んだ仕事・マネージャーの計画や最終報告・人事の相談）。
        別の人どうしの仕事は、この数に関係なく同時に進みます。
      </p>
      {n > 1 && (
        <div className="task-wait">
          <Ic icon={Warning} size={13} /> 同じ作業フォルダで同時に作業すると、同じファイルを書き換えてぶつかることがあります。
          プロジェクトでは、マネージャーが独立したタスクだけを並べるようにお願いしていますが、気になるときは 1 件にしてください。
        </div>
      )}
    </section>
  );
}

function PermissionSection() {
  const { state, dispatch } = useStore();
  const mode = state.data.settings.defaultPermissionMode;
  return (
    <section className="card form-fields">
      <h3><Ic icon={ShieldCheck} size={15} /> 社員を作るときの権限</h3>
      <label>
        最初から入る権限
        <select value={mode} onChange={(e) => dispatch({ type: "settings", settings: { defaultPermissionMode: e.target.value as PermissionMode } })}>
          {PERMISSION_MODES.map((k) => (
            <option key={k} value={k}>{PERMISSION_LABELS[k]}</option>
          ))}
        </select>
      </label>
      <p className="hint">
        社員を採用する画面・人事の候補・自動の採用で、最初からこの権限が入ります（社員ごとに、あとから変えられます）。今いる社員の権限は変わりません。
      </p>
      {mode === "bypassPermissions" && (
        <div className="task-wait"><Ic icon={Warning} size={13} /> 「すべて許可」は、確認なしでコマンドの実行や、作業フォルダの外の読み書きもできます。</div>
      )}
      {mode === "default" && (
        <div className="task-wait"><Ic icon={Warning} size={13} /> 画面からは途中で許可を出せないため、「毎回確認」だと確認が要る操作で止まります（止まった操作は「許可して続ける」で続けられます）。</div>
      )}
      {mode === "plan" && (
        <div className="task-wait"><Ic icon={Warning} size={13} /> 「計画だけ」の社員はファイルを変えません。プロジェクトのタスクでは「ファイルの編集は自動で許可」で動きます。</div>
      )}
    </section>
  );
}

function ResumeSection() {
  const { state, dispatch } = useStore();
  return (
    <section className="card form-fields">
      <h3><Ic icon={RefreshCw} size={15} /> アプリが途中で閉じたとき</h3>
      <label className="switch">
        <input type="checkbox" checked={state.data.settings.autoResume} onChange={(e) => dispatch({ type: "settings", settings: { autoResume: e.target.checked } })} />
        <span>アプリが終了して中断した作業を、次に起動したとき自動で再開する</span>
      </label>
      <p className="hint">
        アプリを終了したときや、途中で落ちたときに動いていた作業を、次に起動したとき続けます（同じタスクがくり返し中断するときは、{MAX_AUTO_RESUME} 回までにして、あとは画面で選んでもらいます）。
        オフのときは、起動したときに画面の上に中断した作業の一覧が出るので、「再開」を押して続けられます。
        タスクは会話が残っていれば中断したところから続け、残っていなければ最初からやり直します。計画・最終報告・採用の相談は最初からやり直します。
      </p>
    </section>
  );
}

function WorkspaceSection() {
  const { state, dispatch } = useStore();
  const root = useWorkspaceRoot();
  const configured = state.data.settings.workspaceRoot;
  const [draft, setDraft] = useState(configured);
  const [error, setError] = useState<string | null>(null);
  const save = (value: string) => {
    setDraft(value);
    dispatch({ type: "settings", settings: { workspaceRoot: value.trim() } });
  };
  const open = async () => {
    setError(null);
    try {
      await backend.ensureDir(root);
      await backend.revealFolder(root);
    } catch (e) {
      setError(String(e instanceof Error ? e.message : e));
    }
  };
  return (
    <section className="card form-fields">
      <h3><Ic icon={Folder} size={15} /> 作業フォルダの置き場所</h3>
      <p className="hint">
        社員とプロジェクトの作業フォルダは、この下に自動で作ります。社員を採用するときに、作業フォルダを決めなくてよくなります。
      </p>
      <div className="input-row">
        <input value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={() => draft !== configured && save(draft)} placeholder={`空なら ${root}`} />
        <button className="btn" onClick={async () => { const p = await backend.pickFolder(); if (p) save(p); }}>選ぶ…</button>
        <button className="btn" onClick={open}><Ic icon={FolderOpen} size={13} /> 開く</button>
      </div>
      <ul className="workspace-tree">
        <li><code>{root}/{MEMBERS_DIR}/社員の名前/</code> — 社員に 1 人で頼んだ仕事</li>
        <li><code>{root}/{PROJECTS_DIR}/プロジェクト名-ID/</code> — プロジェクトの共有フォルダ（git なら専用のブランチの作業フォルダ）</li>
      </ul>
      <p className="hint">社員の編集で作業フォルダを指定した社員は、そのフォルダで働きます。置き場所を変えても、すでにあるプロジェクトのフォルダはそのままです。</p>
      {error && <div className="task-error"><Ic icon={Warning} size={13} /> {error}</div>}
    </section>
  );
}

function RepositoriesSection() {
  const { state, dispatch } = useStore();
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run: GitRun = (cwd, args) => backend.git(cwd, args);

  const add = async () => {
    setError(null);
    const path = await backend.pickFolder();
    if (!path) return;
    setAdding(true);
    try {
      const info = await inspectRepo(run, path);
      if (state.data.repositories.some((r) => r.path === info.root)) throw new Error("このリポジトリは、もう登録してあります");
      dispatch({ type: "upsertRepository", repository: { id: newId(), name: info.name, path: info.root, baseBranch: info.baseBranch, createdAt: Date.now() } });
    } catch (e) {
      setError(String(e instanceof Error ? e.message : e));
    } finally {
      setAdding(false);
    }
  };
  const remove = async (r: Repository) => {
    if (await confirmAsk(`「${r.name}」の登録を外しますか？（リポジトリのフォルダ・作ったブランチ・作業フォルダはそのまま残ります）`))
      dispatch({ type: "deleteRepository", id: r.id });
  };

  return (
    <section className="card">
      <h3><Ic icon={GitBranch} size={15} /> リポジトリ</h3>
      <p className="hint">
        git で管理したいリポジトリ（フォルダ）を登録します。プロジェクトでリポジトリを選ぶと、プロジェクトごとに専用の作業フォルダとブランチを作るので、
        同じリポジトリで複数のプロジェクトを同時に進められます。
      </p>
      <div className="repo-list">
        {state.data.repositories.map((r) => (
          <div key={r.id} className="repo-row">
            <Ic icon={GitBranch} size={16} />
            <div className="repo-main">
              <b>{r.name}</b>
              <span className="muted small">{r.path}</span>
            </div>
            <label className="repo-base">
              ベースのブランチ
              <input
                value={r.baseBranch}
                onChange={(e) => dispatch({ type: "upsertRepository", repository: { ...r, baseBranch: e.target.value.trim() } })}
              />
            </label>
            <button className="btn small ghost" onClick={() => remove(r)} aria-label="登録を外す"><Ic icon={Trash} size={13} /></button>
          </div>
        ))}
      </div>
      {error && <div className="task-error"><Ic icon={Warning} size={13} /> {error}</div>}
      <div className="row" style={{ marginTop: 10 }}>
        <button className="btn" onClick={add} disabled={adding}><Ic icon={Plus} size={13} /> {adding ? "確かめています…" : "リポジトリを登録する…"}</button>
      </div>
    </section>
  );
}

export default function SettingsView() {
  const { state, dispatch } = useStore();
  const [location, setLocation] = useState("");
  useEffect(() => {
    backend.dataLocation().then(setLocation).catch(() => undefined);
  }, []);

  return (
    <div className="page">
      <header className="page-head"><h1>設定</h1></header>
      <section className="card">
        <h3>エージェント</h3>
        <p className="hint">
          Claude Code（最初の設定）・Codex CLI・Gemini CLI・Cursor CLI から選んで動かします。使える契約や料金は、それぞれのサービスの決まりに従います。
          ここで一度決めておけば、社員は「使うエージェント」を選ぶだけです。
        </p>
        <label className="switch subscription">
          <input
            type="checkbox"
            checked={state.data.settings.subscriptionOnly}
            onChange={(e) => dispatch({ type: "settings", settings: { subscriptionOnly: e.target.checked } })}
          />
          <span>
            サブスクリプションで動かす（API キーの環境変数を使わない）
            <span className="muted small"> — ANTHROPIC_API_KEY や OPENAI_API_KEY などが入っていても、エージェントには渡しません</span>
          </span>
        </label>
        <div className="agent-list">
          {AGENT_IDS.map((id) => (
            <AgentRow key={id} id={id} />
          ))}
        </div>
      </section>
      <PermissionSection />
      <ConcurrencySection />
      <ResumeSection />
      <WorkspaceSection />
      <RepositoriesSection />
      <section className="card">
        <h3>データの保存先</h3>
        <p><code>{location}</code></p>
        <p className="hint">社員・タスク・実行の履歴は state.json に、実行ごとのログは logs フォルダに保存されます。このパソコンの中だけに置かれます。</p>
      </section>
    </div>
  );
}
