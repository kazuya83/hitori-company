// エージェントからの質問（1 問 1 答で答える）。
// エージェントには、最後に ```questions のコードブロックで、決まった形の JSON を書いてもらう

export interface Question {
  question: string;
  /** 選択肢（なければ自由に答える） */
  options: string[];
}

/** エージェントへのお願い（タスク・最終報告の指示の最後に付ける） */
export const QUESTIONS_INSTRUCTION = `依頼した人に確認したいこと・決めてほしいこと・選んでほしい次のアクションがあるときは、報告の最後に、次の形のコードブロックで書いてください（1 問ずつ。選択肢があれば options に 2〜4 個。なければ options は空）。ないときは書かないでください。
\`\`\`questions
[{"question": "質問の文", "options": ["選択肢1", "選択肢2"]}]
\`\`\``;

const BLOCK = /```questions[^\n]*\n([\s\S]*?)```/g;

/** 返事から質問を読み取り、質問のブロックを取り除いた文も返す */
export function parseQuestions(text: string): { questions: Question[]; cleaned: string } {
  const questions: Question[] = [];
  const cleaned = text.replace(BLOCK, (_, body: string) => {
    try {
      const json = JSON.parse(body.trim());
      const list = Array.isArray(json) ? json : Array.isArray(json?.questions) ? json.questions : [];
      for (const q of list) {
        const question = String(q?.question ?? "").trim();
        if (!question) continue;
        const options = Array.isArray(q?.options) ? q.options.map((o: unknown) => String(o).trim()).filter(Boolean).slice(0, 6) : [];
        questions.push({ question, options });
      }
    } catch {
      /* 読めないブロックはそのまま消す */
    }
    return "";
  });
  return { questions: questions.slice(0, 10), cleaned: cleaned.replace(/\n{3,}/g, "\n\n").trim() };
}

/** 質問のブロックを取り除いた文（表示用） */
export const withoutQuestions = (text: string) => parseQuestions(text.replace(/```schedule[^\n]*\n[\s\S]*?```/g, "")).cleaned;

/** 答えを、エージェントに送る文にまとめる */
export function formatAnswers(questions: Question[], answers: string[]): string {
  const lines = questions
    .map((q, i) => (answers[i]?.trim() ? `- Q: ${q.question}\n  A: ${answers[i].trim()}` : ""))
    .filter(Boolean);
  return lines.length ? `質問への答えです。\n${lines.join("\n")}` : "";
}
