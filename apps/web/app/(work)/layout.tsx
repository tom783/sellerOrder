import { Suspense, type ReactNode } from "react";
import { WorkShell } from "../_shell/work-shell.tsx";

export default function WorkLayout({ children }: { children: ReactNode }) {
  return <Suspense fallback={<p role="status">작업 화면을 여는 중입니다.</p>}><WorkShell>{children}</WorkShell></Suspense>;
}
