import { useStore } from "../store";

/** 使うリポジトリを選ぶ（「git を使わない」も選べる） */
export default function RepoSelect({ value, onChange, noneLabel = "git を使わない（社員ごとの作業フォルダで動く）" }: { value: string; onChange: (id: string) => void; noneLabel?: string }) {
  const { state } = useStore();
  const repos = state.data.repositories;
  return (
    <>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{noneLabel}</option>
        {repos.map((r) => (
          <option key={r.id} value={r.id}>{r.name}（{r.baseBranch} から新しいブランチを作る）</option>
        ))}
      </select>
      {repos.length === 0 && <span className="muted small">リポジトリは「設定」→「リポジトリ」で登録できます。</span>}
    </>
  );
}
