//! Agent Office のバックエンド。
//! - アプリの状態（社員・タスク・実行履歴）を JSON で保存・読み込みする
//! - エージェントの CLI（Claude Code・Codex・Gemini・Cursor）を子プロセスで動かし、
//!   出力を 1 行ずつ画面へ送りつつ、実行ごとのログファイルに書く

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::{self, File, OpenOptions};
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread;
use tauri::{AppHandle, Emitter, Manager, State};

#[cfg(windows)]
use std::os::windows::process::CommandExt;
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// 実行中の子プロセス（run id → プロセス）
#[derive(Default)]
struct Running(Mutex<HashMap<String, RunHandle>>);

struct RunHandle {
    child: Arc<Mutex<Child>>,
    cancelled: Arc<Mutex<bool>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct StartRunArgs {
    run_id: String,
    /// 設定のコマンド（空なら default_command）
    command: String,
    default_command: String,
    workdir: String,
    args: Vec<String>,
    /// 標準入力で渡す指示（引数で渡す CLI では None）
    stdin: Option<String>,
    /// ログの先頭に残す依頼の文
    prompt: String,
    /// 子プロセスから外す環境変数（API キーを使わずサブスクリプションで動かすため）
    #[serde(default)]
    env_remove: Vec<String>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct RunLine {
    run_id: String,
    line: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct RunExit {
    run_id: String,
    code: Option<i32>,
    cancelled: bool,
}

fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

fn logs_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = data_dir(app)?.join("logs");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

/// run id はファイル名に使うので、英数字とハイフンだけを許す
fn check_id(id: &str) -> Result<(), String> {
    if id.is_empty() || id.len() > 64 || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err(format!("不正な ID です: {id}"));
    }
    Ok(())
}

#[tauri::command]
fn data_location(app: AppHandle) -> Result<String, String> {
    Ok(data_dir(&app)?.to_string_lossy().into_owned())
}

/// 作業フォルダの既定の置き場所（ホームの下の AgentOffice）
#[tauri::command]
fn default_workspace() -> Result<String, String> {
    let home = home_dir().ok_or("ホームのフォルダがわかりません")?;
    Ok(home.join("AgentOffice").to_string_lossy().into_owned())
}

/// フォルダを作る（なければ。途中のフォルダもまとめて作る）
#[tauri::command]
fn ensure_dir(path: String) -> Result<(), String> {
    let p = PathBuf::from(path.trim());
    if !p.is_absolute() {
        return Err(format!("フォルダの場所が正しくありません: {}", p.display()));
    }
    fs::create_dir_all(&p).map_err(|e| format!("フォルダを作れません（{}）: {e}", p.display()))
}

#[tauri::command]
fn load_state(app: AppHandle) -> Result<Option<String>, String> {
    let path = data_dir(&app)?.join("state.json");
    if !path.exists() {
        return Ok(None);
    }
    fs::read_to_string(path).map(Some).map_err(|e| e.to_string())
}

#[tauri::command]
fn save_state(app: AppHandle, json: String) -> Result<(), String> {
    let dir = data_dir(&app)?;
    let tmp = dir.join("state.json.tmp");
    fs::write(&tmp, json).map_err(|e| e.to_string())?;
    fs::rename(&tmp, dir.join("state.json")).map_err(|e| e.to_string())
}

#[tauri::command]
fn read_run_log(app: AppHandle, run_id: String) -> Result<String, String> {
    check_id(&run_id)?;
    let path = logs_dir(&app)?.join(format!("{run_id}.jsonl"));
    if !path.exists() {
        return Ok(String::new());
    }
    fs::read_to_string(path).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_run_logs(app: AppHandle, run_ids: Vec<String>) -> Result<(), String> {
    let dir = logs_dir(&app)?;
    for id in run_ids {
        check_id(&id)?;
        let _ = fs::remove_file(dir.join(format!("{id}.jsonl")));
    }
    Ok(())
}

// ---------- エージェントのコマンドの場所と PATH ----------

/// GUI から起動したアプリは、ターミナルの PATH を受け継がない（特に macOS）。
/// ログインシェルから PATH を 1 回だけ取ってきて、子プロセスに渡す。
fn login_path() -> Option<String> {
    static PATH_CACHE: OnceLock<Option<String>> = OnceLock::new();
    PATH_CACHE
        .get_or_init(|| {
            #[cfg(unix)]
            {
                let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
                let out = Command::new(shell)
                    .args(["-ilc", "printf '__AO__%s__AO__' \"$PATH\""])
                    .stdin(Stdio::null())
                    .stderr(Stdio::null())
                    .output()
                    .ok()?;
                let s = String::from_utf8_lossy(&out.stdout);
                let start = s.find("__AO__")? + 6;
                let end = s[start..].find("__AO__")? + start;
                let p = s[start..end].to_string();
                if p.is_empty() { None } else { Some(p) }
            }
            #[cfg(windows)]
            {
                win_env::registry_path()
            }
            #[cfg(not(any(unix, windows)))]
            {
                None
            }
        })
        .clone()
}

/// Windows の、レジストリにある今の PATH（システム → ユーザーの順）。
/// エクスプローラーから起動したアプリは、ログインしたときの古い PATH しか持っていないので、
/// あとから入れた CLI（npm -g など）も見つけられるように、レジストリから読み直す
#[cfg(windows)]
mod win_env {
    use std::ffi::c_void;
    type Hkey = isize;
    const HKEY_CURRENT_USER: Hkey = 0x8000_0001u32 as i32 as isize;
    const HKEY_LOCAL_MACHINE: Hkey = 0x8000_0002u32 as i32 as isize;
    /// REG_SZ を受け取る（REG_EXPAND_SZ は %VAR% を展開して REG_SZ として返る）
    const RRF_RT_REG_SZ: u32 = 0x0000_0002;
    #[link(name = "advapi32")]
    extern "system" {
        fn RegGetValueW(hkey: Hkey, sub_key: *const u16, value: *const u16, flags: u32, ty: *mut u32, data: *mut c_void, cb: *mut u32) -> i32;
    }
    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }
    fn read(root: Hkey, sub_key: &str, name: &str) -> Option<String> {
        let (k, v) = (wide(sub_key), wide(name));
        unsafe {
            let mut cb: u32 = 0;
            if RegGetValueW(root, k.as_ptr(), v.as_ptr(), RRF_RT_REG_SZ, std::ptr::null_mut(), std::ptr::null_mut(), &mut cb) != 0 {
                return None;
            }
            // 展開で長くなることがあるので、少し大きめに取る
            let mut buf = vec![0u16; cb as usize / 2 + 1024];
            let mut cb = (buf.len() * 2) as u32;
            if RegGetValueW(root, k.as_ptr(), v.as_ptr(), RRF_RT_REG_SZ, std::ptr::null_mut(), buf.as_mut_ptr() as *mut c_void, &mut cb) != 0 {
                return None;
            }
            let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
            Some(String::from_utf16_lossy(&buf[..len]))
        }
    }
    pub fn registry_path() -> Option<String> {
        let parts: Vec<String> = [
            read(HKEY_LOCAL_MACHINE, "SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment", "Path"),
            read(HKEY_CURRENT_USER, "Environment", "Path"),
        ]
        .into_iter()
        .flatten()
        .filter(|p| !p.trim().is_empty())
        .collect();
        if parts.is_empty() { None } else { Some(parts.join(";")) }
    }
}

fn merged_path() -> Option<String> {
    let current = std::env::var("PATH").unwrap_or_default();
    match login_path() {
        Some(lp) if !current.is_empty() => Some(format!("{lp}{}{current}", if cfg!(windows) { ";" } else { ":" })),
        Some(lp) => Some(lp),
        None => None,
    }
}

fn home_dir() -> Option<PathBuf> {
    std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from)
}

/// 探すときに付けてみる拡張子（Windows は .exe・.cmd など。名前に拡張子が付いていればそのまま）
fn command_exts(name: &str) -> Vec<String> {
    if !cfg!(windows) {
        return vec![String::new()];
    }
    let lower = name.to_ascii_lowercase();
    if [".exe", ".cmd", ".bat", ".com"].iter().any(|e| lower.ends_with(e)) {
        return vec![String::new()];
    }
    // npm は拡張子なしの sh のスクリプトも置くが、Windows では起動できないので探さない
    vec![".exe".into(), ".cmd".into(), ".bat".into(), ".com".into()]
}

fn find_in_dirs<I: IntoIterator<Item = PathBuf>>(name: &str, dirs: I) -> Option<PathBuf> {
    let exts = command_exts(name);
    for dir in dirs {
        for ext in &exts {
            let candidate = dir.join(format!("{name}{ext}"));
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

fn find_in_path(name: &str, path: &str) -> Option<PathBuf> {
    find_in_dirs(name, std::env::split_paths(path))
}

/// PATH に無いときに探す、よくあるインストール先
fn fallback_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    let env = |k: &str| std::env::var_os(k).map(PathBuf::from);
    if let Some(home) = home_dir() {
        dirs.push(home.join(".local").join("bin"));
        if !cfg!(windows) {
            dirs.push(home.join(".claude").join("local"));
        }
    }
    if cfg!(windows) {
        if let Some(d) = env("APPDATA") {
            dirs.push(d.join("npm"));
        }
        if let Some(d) = env("LOCALAPPDATA") {
            dirs.push(d.join("cursor-agent"));
            dirs.push(d.join("Volta").join("bin"));
            dirs.push(d.join("Programs").join("Git").join("cmd"));
            dirs.push(d.join("Microsoft").join("WinGet").join("Links"));
        }
        if let Some(home) = home_dir() {
            dirs.push(home.join("scoop").join("shims"));
        }
        for pf in ["ProgramFiles", "ProgramW6432", "ProgramFiles(x86)"] {
            if let Some(d) = env(pf) {
                dirs.push(d.join("Git").join("cmd"));
                dirs.push(d.join("GitHub CLI"));
                dirs.push(d.join("nodejs"));
            }
        }
    } else {
        dirs.push(PathBuf::from("/opt/homebrew/bin"));
        dirs.push(PathBuf::from("/usr/local/bin"));
    }
    dirs
}

/// 設定のコマンドから、実際に起動するファイルを決める
fn resolve_command(configured: &str, default_name: &str) -> Result<PathBuf, String> {
    let configured = configured.trim().trim_matches('"');
    let name = if configured.is_empty() { default_name } else { configured };
    let as_path = Path::new(name);
    if as_path.components().count() > 1 || as_path.is_absolute() {
        if as_path.is_file() {
            return Ok(as_path.to_path_buf());
        }
        // Windows で拡張子を省いて書いたとき（C:\tools\claude など）
        if let (Some(dir), Some(file)) = (as_path.parent(), as_path.file_name().and_then(|f| f.to_str())) {
            if let Some(found) = find_in_dirs(file, [dir.to_path_buf()]) {
                return Ok(found);
            }
        }
        return Err(format!("コマンドが見つかりません: {name}"));
    }
    if let Some(p) = merged_path().or_else(|| std::env::var("PATH").ok()) {
        if let Some(found) = find_in_path(name, &p) {
            return Ok(found);
        }
    }
    if let Some(found) = find_in_dirs(name, fallback_dirs()) {
        return Ok(found);
    }
    Err(format!("{name} コマンドが見つかりません。CLI を入れるか、設定の「エージェント」で場所を指定してください。"))
}

/// Windows の .cmd・.bat（npm などが作る起動用のスクリプト）なら、中で起動している本体を読み取る。
/// .cmd をそのまま起動すると、改行などを含む引数（Cursor CLI に渡す指示など）を Rust が安全に渡せず、
/// 起動に失敗する。本体（node とスクリプト、または .exe）を直接起動すれば、そのまま渡せる。
/// 返すのは（起動するファイル, 先頭に足す引数）。読み取れなければ None
fn unwrap_cmd_shim(program: &Path) -> Option<(PathBuf, Vec<String>)> {
    let ext = program.extension()?.to_str()?.to_ascii_lowercase();
    if ext != "cmd" && ext != "bat" {
        return None;
    }
    let dir = program.parent()?;
    let text = String::from_utf8_lossy(&fs::read(program).ok()?).into_owned();
    parse_cmd_shim(&text, dir)
}

fn parse_cmd_shim(text: &str, dir: &Path) -> Option<(PathBuf, Vec<String>)> {
    let expand = |s: &str| -> PathBuf {
        let mut t = s.to_string();
        for v in ["%~dp0\\", "%dp0%\\", "%~dp0", "%dp0%"] {
            t = t.replace(v, "");
        }
        let p = PathBuf::from(t.replace('/', "\\"));
        if p.is_absolute() { p } else { dir.join(p) }
    };
    // 引数をまとめて渡している行（%* を含む）だけを見る。後ろの行ほど本番の起動（前は node.exe があるかの確かめなど）
    for line in text.lines().rev() {
        if !line.contains("%*") {
            continue;
        }
        // "..." で囲んだ部分を取り出す
        let quoted: Vec<&str> = line.split('"').skip(1).step_by(2).collect();
        let lower = |s: &str| s.to_ascii_lowercase();
        if let Some(script) = quoted.iter().find(|q| {
            let l = lower(q);
            (l.ends_with(".js") || l.ends_with(".mjs") || l.ends_with(".cjs")) && (l.contains("dp0") || Path::new(q).is_absolute())
        }) {
            let script = expand(script);
            // node: スクリプトのそばの node.exe → PATH の node
            let local_node = dir.join("node.exe");
            let node = if local_node.is_file() {
                local_node
            } else {
                resolve_command("", "node").ok()?
            };
            return Some((node, vec![script.to_string_lossy().into_owned()]));
        }
        if let Some(exe) = quoted.iter().find(|q| lower(q).ends_with(".exe") && lower(q).contains("dp0")) {
            return Some((expand(exe), vec![]));
        }
    }
    None
}

fn base_command(program: &Path) -> Command {
    let mut cmd = Command::new(program);
    if let Some(p) = merged_path() {
        cmd.env("PATH", p);
    }
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        // 止めるときにツールの子プロセスもまとめて止められるよう、別のプロセスグループにする
        cmd.process_group(0);
    }
    cmd
}

/// エージェントの CLI を起動するコマンド（Windows の .cmd は、中の本体を直接起動する）
fn shim_aware_command(program: &Path) -> Command {
    if cfg!(windows) {
        if let Some((real, pre)) = unwrap_cmd_shim(program) {
            if real.is_file() {
                let mut cmd = base_command(&real);
                cmd.args(pre);
                return cmd;
            }
        }
    }
    base_command(program)
}

#[tauri::command]
async fn detect_agent(command: String, default_command: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let program = resolve_command(&command, &default_command)?;
        let out = shim_aware_command(&program)
            .arg("--version")
            .stdin(Stdio::null())
            .output()
            .map_err(|e| format!("{}: {e}", program.display()))?;
        if !out.status.success() {
            return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
        }
        Ok(format!("{} ({})", String::from_utf8_lossy(&out.stdout).trim(), program.display()))
    })
    .await
    .map_err(|e| e.to_string())?
}

fn write_log(file: &Arc<Mutex<File>>, line: &str) {
    if let Ok(mut f) = file.lock() {
        let _ = writeln!(f, "{line}");
    }
}

/// エージェントの起動コマンドを組み立てる（引数はフロントエンドが CLI ごとに作る）
fn build_run_command(args: &StartRunArgs) -> Result<(Command, PathBuf, PathBuf), String> {
    check_id(&args.run_id)?;
    let program = resolve_command(&args.command, &args.default_command)?;
    let workdir = PathBuf::from(args.workdir.trim());
    if !workdir.is_dir() {
        return Err(format!("作業フォルダがありません: {}", workdir.display()));
    }
    let mut cmd = shim_aware_command(&program);
    cmd.current_dir(&workdir).args(&args.args);
    for k in &args.env_remove {
        cmd.env_remove(k);
    }
    let stdin = if args.stdin.is_some() { Stdio::piped() } else { Stdio::null() };
    cmd.stdin(stdin).stdout(Stdio::piped()).stderr(Stdio::piped());
    Ok((cmd, program, workdir))
}

#[tauri::command]
fn start_run(app: AppHandle, running: State<'_, Running>, args: StartRunArgs) -> Result<(), String> {
    let (mut cmd, program, workdir) = build_run_command(&args)?;

    let log_path = logs_dir(&app)?.join(format!("{}.jsonl", args.run_id));
    let log = Arc::new(Mutex::new(
        OpenOptions::new().create(true).append(true).open(&log_path).map_err(|e| e.to_string())?,
    ));
    let header = serde_json::json!({ "type": "agent_office_prompt", "text": args.prompt, "workdir": workdir.to_string_lossy() });
    write_log(&log, &header.to_string());

    let mut child = cmd.spawn().map_err(|e| format!("{} を起動できません: {e}", program.display()))?;

    // プロンプトは標準入力で渡す（Windows の .cmd でも引数の書き方に悩まずに済む）
    if let (Some(mut stdin), Some(text)) = (child.stdin.take(), args.stdin.clone()) {
        let prompt = text;
        thread::spawn(move || {
            let _ = stdin.write_all(prompt.as_bytes());
        });
    }
    let stdout = child.stdout.take().ok_or("stdout を取れません")?;
    let stderr = child.stderr.take().ok_or("stderr を取れません")?;

    let child = Arc::new(Mutex::new(child));
    let cancelled = Arc::new(Mutex::new(false));
    running.0.lock().unwrap().insert(
        args.run_id.clone(),
        RunHandle { child: child.clone(), cancelled: cancelled.clone() },
    );

    // stderr
    {
        let app = app.clone();
        let log = log.clone();
        let run_id = args.run_id.clone();
        thread::spawn(move || {
            for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                let wrapped = serde_json::json!({ "type": "stderr", "text": line }).to_string();
                write_log(&log, &wrapped);
                let _ = app.emit("run-line", RunLine { run_id: run_id.clone(), line: wrapped });
            }
        });
    }

    // stdout → 終わったら終了を知らせる
    let run_id = args.run_id.clone();
    thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if line.trim().is_empty() {
                continue;
            }
            write_log(&log, &line);
            let _ = app.emit("run-line", RunLine { run_id: run_id.clone(), line });
        }
        let code = child.lock().ok().and_then(|mut c| c.wait().ok()).and_then(|s| s.code());
        let was_cancelled = *cancelled.lock().unwrap();
        if let Some(state) = app.try_state::<Running>() {
            state.0.lock().unwrap().remove(&run_id);
        }
        let _ = app.emit("run-exit", RunExit { run_id, code, cancelled: was_cancelled });
    });

    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct GitOutput {
    code: i32,
    stdout: String,
    stderr: String,
}

/// git や gh のコマンドを 1 回動かす（リポジトリの登録・作業フォルダ・コミット・プッシュ・マージ・プルリクエストなど）
fn run_tool_blocking(tool: &str, cwd: &str, args: &[String]) -> Result<GitOutput, String> {
    let dir = PathBuf::from(cwd.trim());
    if !dir.is_dir() {
        return Err(format!("フォルダがありません: {}", dir.display()));
    }
    let program = resolve_command("", tool)?;
    let out = base_command(&program)
        .current_dir(&dir)
        .args(args)
        // 認証などで聞き返されて止まらないようにする
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GH_PROMPT_DISABLED", "1")
        .stdin(Stdio::null())
        .output()
        .map_err(|e| format!("{tool} を起動できません: {e}"))?;
    Ok(GitOutput {
        code: out.status.code().unwrap_or(-1),
        stdout: String::from_utf8_lossy(&out.stdout).into_owned(),
        stderr: String::from_utf8_lossy(&out.stderr).into_owned(),
    })
}

#[tauri::command]
async fn git(cwd: String, args: Vec<String>) -> Result<GitOutput, String> {
    tauri::async_runtime::spawn_blocking(move || run_tool_blocking("git", &cwd, &args))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn gh(cwd: String, args: Vec<String>) -> Result<GitOutput, String> {
    tauri::async_runtime::spawn_blocking(move || run_tool_blocking("gh", &cwd, &args))
        .await
        .map_err(|e| e.to_string())?
}

fn kill_tree(child: &mut Child) {
    let pid = child.id();
    #[cfg(windows)]
    {
        let _ = Command::new("taskkill")
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
    }
    #[cfg(unix)]
    {
        let _ = Command::new("kill").args(["-TERM", &format!("-{pid}")]).output();
    }
    let _ = child.kill();
}

#[tauri::command]
fn cancel_run(running: State<'_, Running>, run_id: String) -> Result<bool, String> {
    let map = running.0.lock().unwrap();
    let Some(handle) = map.get(&run_id) else { return Ok(false) };
    *handle.cancelled.lock().unwrap() = true;
    if let Ok(mut c) = handle.child.lock() {
        kill_tree(&mut c);
    }
    Ok(true)
}

#[tauri::command]
fn running_ids(running: State<'_, Running>) -> Vec<String> {
    running.0.lock().unwrap().keys().cloned().collect()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(Running::default())
        .setup(|app| {
            // メニューバーのアイコン（テンプレート画像＝白黒。明るい・暗いバーで macOS が色を変える）
            // クリックしたらメインのウィンドウを前に出す
            // 画像は 18px 版を使う（Tauri は 1px = 1pt で渡すので、36px の @2x だと 22pt に大きく出る）
            tauri::tray::TrayIconBuilder::with_id("main")
                .icon_templated(tauri::include_image!("icons/menubarTemplate.png"))
                .tooltip("ひとりカンパニー")
                .on_tray_icon_event(|tray, event| {
                    if let tauri::tray::TrayIconEvent::Click {
                        button: tauri::tray::MouseButton::Left,
                        button_state: tauri::tray::MouseButtonState::Up,
                        ..
                    } = event
                    {
                        if let Some(w) = tray.app_handle().get_webview_window("main") {
                            let _ = w.unminimize();
                            let _ = w.show();
                            let _ = w.set_focus();
                        }
                    }
                })
                .build(app)?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            data_location,
            default_workspace,
            ensure_dir,
            load_state,
            save_state,
            read_run_log,
            delete_run_logs,
            detect_agent,
            git,
            gh,
            start_run,
            cancel_run,
            running_ids
        ])
        .on_window_event(|window, event| {
            // ウィンドウを閉じたら、動いている社員を止める
            if let tauri::WindowEvent::Destroyed = event {
                if let Some(state) = window.app_handle().try_state::<Running>() {
                    for h in state.0.lock().unwrap().values() {
                        *h.cancelled.lock().unwrap() = true;
                        if let Ok(mut c) = h.child.lock() {
                            kill_tree(&mut c);
                        }
                    }
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("Agent Office を起動できませんでした");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(workdir: &str) -> StartRunArgs {
        StartRunArgs {
            run_id: "test-run".into(),
            command: "".into(),
            default_command: "claude".into(),
            workdir: workdir.into(),
            args: ["-p", "--output-format", "stream-json", "--verbose", "--model", "haiku", "--permission-mode", "plan"]
                .map(String::from)
                .to_vec(),
            stdin: Some("1+1 は？数字だけ答えて".into()),
            prompt: "1+1 は？数字だけ答えて".into(),
            env_remove: vec!["ANTHROPIC_API_KEY".into()],
        }
    }

    #[test]
    fn reads_npm_cmd_shim() {
        // npm（cmd-shim）が作る .cmd
        let npm = "@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n:start\r\nSETLOCAL\r\nCALL :find_dp0\r\n\r\nIF EXIST \"%dp0%\\node.exe\" (\r\n  SET \"_prog=%dp0%\\node.exe\"\r\n) ELSE (\r\n  SET \"_prog=node\"\r\n  SET PATHEXT=%PATHEXT:;.JS;=;%\r\n)\r\n\r\nendLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & \"%_prog%\"  \"%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js\" %*\r\n";
        let dir = std::env::temp_dir();
        if let Some((_node, pre)) = parse_cmd_shim(npm, &dir) {
            assert_eq!(pre.len(), 1);
            assert!(pre[0].ends_with("codex.js"), "{}", pre[0]);
            assert!(pre[0].contains("node_modules"));
        } else {
            // node が入っていない環境では読み取れない（それでよい）
            assert!(resolve_command("", "node").is_err());
        }
        // 本体の .exe を呼ぶだけの .cmd
        let exe = "@echo off\r\n\"%~dp0\\bin\\tool.exe\" %*\r\n";
        let (p, pre) = parse_cmd_shim(exe, &dir).expect("exe");
        assert!(pre.is_empty());
        assert!(p.to_string_lossy().ends_with("tool.exe"));
        // 読み取れないもの
        assert!(parse_cmd_shim("@echo off\r\necho hi\r\n", &dir).is_none());
    }

    #[test]
    fn runs_git() {
        let dir = std::env::temp_dir();
        let out = run_tool_blocking("git", &dir.to_string_lossy(), &["--version".to_string()]).expect("git");
        assert_eq!(out.code, 0);
        assert!(out.stdout.starts_with("git version"), "{}", out.stdout);
        assert!(run_tool_blocking("git", "/no/such/dir", &["status".to_string()]).is_err());
    }

    #[test]
    fn makes_dirs() {
        let base = std::env::temp_dir().join(format!("ao-ensure-{}", std::process::id()));
        let deep = base.join("社員").join("佐藤");
        ensure_dir(deep.to_string_lossy().into_owned()).expect("ensure");
        assert!(deep.is_dir());
        ensure_dir(deep.to_string_lossy().into_owned()).expect("2 回目も大丈夫");
        assert!(ensure_dir("relative/path".into()).is_err());
        let _ = fs::remove_dir_all(base);
        assert!(default_workspace().unwrap().ends_with("AgentOffice"));
    }

    #[test]
    fn rejects_bad_ids() {
        assert!(check_id("abc-123").is_ok());
        assert!(check_id("../etc").is_err());
        assert!(check_id("").is_err());
        assert!(check_id("a/b").is_err());
    }

    #[test]
    fn rejects_missing_workdir() {
        let err = build_run_command(&args("/no/such/dir/xyz")).err().unwrap_or_default();
        // コマンドが無い環境では「見つからない」、ある環境では「作業フォルダがない」になる
        assert!(err.contains("作業フォルダ") || err.contains("見つかりません"), "{err}");
    }

    #[test]
    fn rejects_bad_run_id() {
        let mut a = args(&std::env::temp_dir().to_string_lossy());
        a.run_id = "../x".into();
        assert!(build_run_command(&a).is_err());
    }

    #[test]
    fn removes_api_key_env() {
        let a = args(&std::env::temp_dir().to_string_lossy());
        if let Ok((cmd, _, _)) = build_run_command(&a) {
            let removed = cmd.get_envs().any(|(k, v)| k == "ANTHROPIC_API_KEY" && v.is_none());
            assert!(removed);
        }
    }

    /// 実際に claude を起動する（Claude Code が入っていてログイン済みのときだけ）:
    /// cargo test -- --ignored live_run
    #[test]
    #[ignore]
    fn live_run() {
        let dir = std::env::temp_dir();
        let (mut cmd, program, _) = build_run_command(&args(&dir.to_string_lossy())).expect("command");
        println!("program: {}", program.display());
        let mut child = cmd.spawn().expect("spawn");
        child.stdin.take().unwrap().write_all("1+1 は？数字だけ答えて".as_bytes()).unwrap();
        let out = child.wait_with_output().expect("wait");
        let stdout = String::from_utf8_lossy(&out.stdout);
        let last = stdout.lines().filter(|l| !l.trim().is_empty()).last().unwrap_or_default();
        let v: serde_json::Value = serde_json::from_str(last).expect("json");
        assert_eq!(v["type"], "result", "{last}");
        assert_eq!(v["is_error"], false, "{last}");
        println!("result: {} / cost {}", v["result"], v["total_cost_usd"]);
    }

    /// 実際に Cursor CLI を起動する（指示を引数で渡す形）: cargo test -- --ignored live_cursor
    #[test]
    #[ignore]
    fn live_cursor() {
        let dir = std::env::temp_dir();
        let a = StartRunArgs {
            run_id: "test-cursor".into(),
            command: "".into(),
            default_command: "cursor-agent".into(),
            workdir: dir.to_string_lossy().into_owned(),
            args: ["-p", "--output-format", "stream-json", "--trust", "--mode", "plan", "1+1 は？数字だけ答えて"].map(String::from).to_vec(),
            stdin: None,
            prompt: "1+1".into(),
            env_remove: vec!["CURSOR_API_KEY".into()],
        };
        let (mut cmd, program, _) = build_run_command(&a).expect("command");
        println!("program: {}", program.display());
        let out = cmd.output().expect("run");
        let stdout = String::from_utf8_lossy(&out.stdout);
        let last = stdout.lines().filter(|l| !l.trim().is_empty()).last().unwrap_or_default();
        let v: serde_json::Value = serde_json::from_str(last).expect("json");
        assert_eq!(v["type"], "result", "{last}");
        println!("result: {} / usage {}", v["result"], v["usage"]);
    }
}
