import { useEffect } from "preact/hooks";
import { frameActions } from "./frameActions.ts";
import { menu } from "./menuState.ts";

export function ContextMenu() {
  const open = menu.value;
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== "Escape") return;
      if (e.target instanceof Node && document.querySelector(".context-menu")?.contains(e.target)) return;
      menu.value = null;
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", close);
    };
  }, [open]);
  if (!open) return null;

  return (
    <div class="context-menu" style={{ left: `${Math.min(open.x, innerWidth - 230)}px`, top: `${Math.min(open.y, innerHeight - 300)}px` }}>
      <div class="menu-title">Output frame {open.index}</div>
      {frameActions(open.index).map((action) => (
        <button
          key={action.label}
          disabled={action.disabled}
          onClick={() => {
            menu.value = null;
            action.run();
          }}
        >
          <span>{action.label}</span>
          {action.shortcut && <kbd>{action.shortcut}</kbd>}
        </button>
      ))}
    </div>
  );
}
