import { useEffect, useState } from "react";
import { useStore, workspaceRoot } from "./store";

/** 作業フォルダの置き場所（設定になければ ~/AgentOffice）を画面で使う */
export function useWorkspaceRoot(): string {
  const { state } = useStore();
  const configured = state.data.settings.workspaceRoot;
  const [root, setRoot] = useState(configured.trim());
  useEffect(() => {
    let alive = true;
    void workspaceRoot(configured).then((r) => alive && setRoot(r));
    return () => {
      alive = false;
    };
  }, [configured]);
  return root;
}
