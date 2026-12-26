import type { ComponentProps } from "react";

/** 켜고 끄는 스위치. 무엇의 스위치인지 aria-label이나 aria-labelledby로 준다. blocked는 저장하는 동안이다. 모습은 그대로이고 눌러도 바뀌지 않는다(design/blocks/dispatch-schedule.md). */
export function Switch({ checked, blocked = false, onChange, className, ...props }: Omit<ComponentProps<"button">, "onChange" | "onClick" | "type" | "role"> & { checked: boolean; blocked?: boolean; onChange: (checked: boolean) => void }) {
  return <button type="button" {...props} role="switch" className={["control-switch", className].filter(Boolean).join(" ")} aria-checked={checked} aria-disabled={blocked || undefined} onClick={blocked ? undefined : () => onChange(!checked)} />;
}
