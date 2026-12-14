English | [日本語](README.ja.md)

# Hitori Company (ひとりカンパニー)

This is the source code of Hitori Company, a desktop app that lets you hire AI agents (Claude Code, Codex CLI, Gemini CLI, and Cursor CLI) as "employees", assign them work, and keep track of what they do, their logs, and their usage.
It is built with Tauri v2, React, and TypeScript. It runs on **Mac and Windows** (Windows from v0.1.1).

- Website (download the app here): https://kazuya83.github.io/hitori-company-releases/
- Contact: the author on X ([https://x.com/himatsukuri_kob](https://x.com/himatsukuri_kob))

The app's screens and messages are in Japanese.

## This source and the distributed app

- The v0.1.1 .dmg (Mac) and .exe (Windows) distributed on the website were built from the v0.1.1 source in this repository. The Windows version is built with GitHub Actions (`.github/workflows/windows.yml`).

- The v0.1.0 .dmg distributed on the website was built from the same source as this repository (original commit `2a25e97`).
- The only differences between this repository and that commit are `README.md`, `README.ja.md`, `LICENSE`, `src-tauri/._target` (an unneeded file created by macOS; not included here), and `.gitignore` (`._*` added).

## What you may do (LICENSE)

You may view the source code, and build it on your own computer for your own use. You may not distribute modified versions, redistribute it, or sell it. See [LICENSE](LICENSE) for details.
The distributed app (.dmg) is covered by the [LICENSE in the distribution repository](https://github.com/kazuya83/hitori-company-releases).

## Old name still left

The app is named Hitori Company, but in v0.1.1 its previous name, "Agent Office", still appears in the source and inside the app. We plan to fix this in a future version.

- Some text inside the app (such as the message shown when the app fails to start and the pull request body) and comments in the source
- The executable name: `agent-office`
- The default working folder: `~/AgentOffice`
- Project branch names: `agent-office/date-ID`

## Features

- **Office**: A 3D office seen from above, where each employee sits at a desk as a round photo icon. More desk islands appear as you add employees. A working employee's desk and laptop light up, and a speech bubble shows what they are doing right now (for example, `Edit: src/App.tsx`). The icon's border color shows their status (green = free, blue = working, red = stuck). Running projects are listed above the office, each with its status (planning, in progress, and so on), the number of finished tasks and a progress bar, who is doing what, and how many items need your attention (click to open the project). Click an employee to give them work or stop their work. When an employee or manager has a question or is waiting for permission, a "question" or "permission needed" bubble appears; click it to answer or allow one item at a time. You can also click the person's face. (On the project screen, you can jump to the right place from "needs your attention" at the top.)
- **Office look and size**: Choose a theme (Natural, Modern, Cafe, Japanese Modern, Night) at the top right of the office view. Add a desk island (4 seats) with "+ Add island" (islands are also added automatically when seats run out).
- **Departments**: Create departments such as "Development" or "Note posting" and assign employees. Members of the same department sit together on one island, with the department's color and name on the floor. A manager in a department assigns tasks to its members.
- **Hand-off between departments**: When you request a project, you can choose a department to hand off to when it is done (for example, the iOS app team builds an app, then the YouTube team makes and posts a video about it). When the project ends, the next department's project is created automatically, together with the previous department's final report. It usually works in the same working folder, so it can use what was made. Hand-offs can be chained and can also be set on recurring projects.
- **Git**: Register git repositories under Settings > Repositories, then choose per project whether to use git and which repository to work in. A project with a repository runs in its own working folder (git worktree) and branch, so several projects can run in the same repository at once. It commits automatically after each task (you can turn this off), and from the project screen you can commit, pull in the base branch, push, open a pull request (`gh`), merge into the base, and clean up the working folder. If you set a default repository for a department, it is preselected when you make a request to that department's manager.
- **Employees**: Register and edit name, role, standing instructions, working folder, agent, model, permissions, and photo. Choose a photo from the 50 included (people who do not exist, made with AI) or use your own image. Photos and names already used by another employee cannot be used again (HR's suggestions and automatic hiring also avoid duplicates).
- **Managers**: Make an employee a manager and give them a goal. The manager splits it into tasks based on the employees' roles and decides who does what and in what order (work starts after you approve the plan; you can also choose "start now"; with "ask for a new plan", you can explain what is wrong and what you want, and the manager re-plans based on the previous plan and your feedback). When everything is done, the manager writes a final report. The Projects screen shows the plan, progress, hand-offs, and final report.
- **Automatic schedule changes**: For a recurring task, if you turn on "the agent may analyze and change the run time", the time is changed when the employee (or, for a project, the manager's final report) decides on a new time based on what they learned (such as when posts are viewed). The change (old and new times, reason, and log) is recorded in the recurring task list, and you can undo it. When this is off, the time is not changed.
- **Changing a project midway**: Use "Tell about a change" to tell the manager about a change to a running project. Finished tasks stay as they are, tasks not yet started are skipped, and the manager re-plans the rest (you choose whether a task in progress continues or stops). For a recurring task, "Tell about a change" adds the change to the following runs (you can also tell the run in progress; for a recurring task with a fixed plan, the plan is redone and you are asked to check it).
- **Office life**: When a project task is done, the employee walks to the manager's desk to report. When the next task goes to someone else, they walk to that person's desk to hand it off. When there is no work for a while, employees take a break with coffee or their phone in the break area, and go back to their desks when work comes in.
- **Recurring tasks**: Automatically create a task for an employee or a project for a manager at set times (daily, on certain weekdays, or every N hours), such as "post to note every day at 7:00" or "make a YouTube video every day at 18:00". They run while the app is open; runs missed while it was closed run once the next time you open it (you can turn this off). For a recurring project, the manager first makes a plan; once you check and approve it on the project screen, that plan (tasks, assignees, order) runs at each scheduled time (you can also choose to re-plan every time; if someone in the plan is no longer there, only that run is re-planned and you are asked to check it). You can set any number of schedules (for example, weekdays at 9:00 and 18:00, weekends at 10:00), and you can also write them in words (in Japanese).
- **HR (hiring)**: Make an employee an HR employee and describe who you want. HR looks at your current team and the available agents and suggests 2 or 3 candidates with name, role, instructions, agent, and photo. Click "Hire" to add them.
- **Hand-off between tasks**: If you set a "previous task", the next employee starts automatically when the previous task is finished, with the previous employee's report added to the instructions as a hand-off. If the employee is busy, the task waits until they are free. If the previous task fails, it stops; once it is redone and finished, the rest continues.
- **Tasks**: A kanban board (To do / Running / Done / Failed or needs checking). Choose an assignee and press ▶ to run, ■ to stop. Drag cards to move them.
- **Managers collect questions and permissions**: Project members do not ask the requester directly. They decide unclear points in line with the goal and list "things to check" in their reports. The manager collects these and asks in the final report. Operations stopped for lack of permission show up as the manager's "permission requests"; if there are two or more, "Allow all and continue" allows them at once (if the employee is busy, they continue when free). On the project screen, items that need your attention are shown together at the bottom.
- **Automatic resume**: If work is interrupted because the app was closed or crashed, it resumes automatically the next time the app starts, and "Resumed automatically" appears at the top. A task continues from where it stopped if the conversation remains, and otherwise starts over. Plans, final reports, and hiring requests start over. If the same task is interrupted repeatedly, it is resumed up to 3 times; after that you choose with "Resume". If you turn off automatic resume in Settings, you choose what to resume from a list at startup.
- **Logs and history**: For each run, see the request, the employee's messages, tool operations, results, and final report. You can also send "additional instructions" in the same conversation.
- **Tokens and usage**: Token counts for 7, 14, or 30 days, by day, by employee, and by agent.

## Connecting AI agents

You can use four AI agents: Claude Code, Codex CLI, Gemini CLI, and Cursor CLI. None of them is bundled with this app, so install the one you use yourself and sign in to it on this Mac. Which plans you can use and what it costs are set by each service's own terms. AI usage fees are separate; this app does not bill you.

| Agent | Command | How to sign in |
|---|---|---|
| Claude Code | `claude` | Start `claude` in Terminal and sign in with `/login` |
| Codex CLI | `codex` | Run `codex login` in Terminal |
| Gemini CLI | `gemini` | Start `gemini` in Terminal and sign in with your Google account |
| Cursor CLI | `cursor-agent` | Run `cursor-agent login` in Terminal and sign in with your Cursor account |

- Under Settings > Agents, choose the CLIs to use and set the command path and default model once. Each employee only needs to pick which agent to use (you can also change the model per employee).
- If you turn on "サブスクリプションで動かす（API キーの環境変数を使わない）" (run without API key environment variables) in Settings, environment variables such as `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, and `CURSOR_API_KEY` are not passed to the agents. It is off by default.
- "Estimated cost" is the figure Claude Code reports as if calculated at API list prices. It is not an actual charge.

> Claude Code is a product of Anthropic, Codex CLI of OpenAI, Gemini CLI of Google, and Cursor CLI of Anysphere (Cursor). Hitori Company is made by an individual developer and is not affiliated with any of these four companies.

## How it works

- The app runs each agent's CLI in the employee's working folder as follows (instructions are passed on standard input; only Cursor takes them as an argument):

  | Agent | Command line |
  |---|---|
  | Claude Code | `claude -p --output-format stream-json --verbose [--model] [--permission-mode] [--allowedTools] [--resume]` |
  | Codex CLI | `codex exec [resume] --json --skip-git-repo-check -c sandbox_mode=… [-m] [ID] -` |
  | Gemini CLI | `gemini --output-format stream-json --skip-trust --approval-mode … [-m] [--resume]` |
  | Cursor CLI | `cursor-agent -p --output-format stream-json --trust --force｜--mode plan [--model] [--resume] <instructions>` |

- The output of each CLI (JSON lines) is converted to a common format and used for logs, office speech bubbles, and usage totals. The output is also saved to a log file for each run.
- Because permissions cannot be granted from the screen while a run is in progress, you choose permissions per employee (such as "allow file edits automatically"). The default permissions for new employees are set under Settings (this also applies to HR's candidates and automatic hiring).
- Data is stored only on this Mac (the location is shown in Settings):
  - Mac: `~/Library/Application Support/io.github.kazuya83.hitoricompany/`
  - Windows: `%APPDATA%\io.github.kazuya83.hitoricompany\`
  - `state.json` (employees, tasks, run history, settings) and `logs/<run ID>.jsonl` (logs)

## Building on your own computer

Requirements: a Mac or Windows PC, Node.js 20 or later, Rust (stable), and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/)

```sh
npm install
npm run tauri dev      # run as an app
npm run dev            # view the screens in a browser only (runs are simulated)
npm test               # frontend tests
cd src-tauri && cargo test                              # backend tests
cd src-tauri && cargo test -- --ignored live_run        # actually run claude once
cd src-tauri && cargo test -- --ignored live_cursor     # actually run cursor-agent once
```

```sh
npm run tauri build    # Mac: .app / .dmg, Windows: setup .exe and more (build on each OS)
```

- An app you build is for your own use. You may not distribute it (see [LICENSE](LICENSE)).
- To regenerate the icon, run `node scripts/make-icon.mjs app-icon.png && npx tauri icon app-icon.png`.
- The included employee photos are `src/assets/avatars/face0–49.jpg` (50 people; images of people who do not exist, made with Higgsfield).

## Contact

For bug reports and feedback, please contact the author on X: [https://x.com/himatsukuri_kob](https://x.com/himatsukuri_kob)
