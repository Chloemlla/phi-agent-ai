// Mobile shell: a push drawer. The session list lives underneath; the chat
// stage (app bar + page) slides right to reveal it, rounding its corners and
// fading under a light scrim. A swipe from the left edge opens the drawer, a
// swipe on the stage closes it, and the stage follows the finger in between.
// Settings takes over the whole viewport with its own drill-down chrome.

import { Show, createSignal, onCleanup, type JSX } from "solid-js";
import { IconButton } from "@rya-ui/solid";
import { Sidebar } from "../components/Sidebar";
import { IconMenu, IconPlus } from "../components/Icons";
import { useChat } from "../core/chat/ChatProvider";
import { t } from "../i18n";

interface MobileShellProps {
  settingsOpen: boolean;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onOpenSettings: () => void;
  onCloseSidebar: () => void;
  children: JSX.Element;
}

// A swipe that starts within this band of the left edge opens the drawer.
// Android reserves roughly the innermost 24dp of each edge for the system
// back gesture; a wider band keeps a reachable strip outside it while the
// app still owns the gesture.
const EDGE = 48; // px from the left edge where an opening swipe may start
const SLOP = 8; // px of travel before a gesture commits to an axis

function drawerWidth(): number {
  return Math.min(window.innerWidth * 0.8, 340);
}

export function MobileShell(props: MobileShellProps) {
  const chat = useChat();
  // Drawer progress 0..1 while a finger drives it; null when settled.
  const [drag, setDrag] = createSignal<number | null>(null);

  let start: { x: number; y: number; t: number; from: number } | null = null;
  let axis: "x" | "y" | null = null;
  let lastX = 0;
  let lastT = 0;
  let velocity = 0;

  function onTouchStart(event: TouchEvent) {
    if (props.settingsOpen || event.touches.length !== 1) return;
    const touch = event.touches[0];
    const open = props.sidebarOpen;
    if (!open && touch.clientX > EDGE) return;
    start = { x: touch.clientX, y: touch.clientY, t: event.timeStamp, from: open ? 1 : 0 };
    axis = null;
    lastX = touch.clientX;
    lastT = event.timeStamp;
    velocity = 0;
  }

  function onTouchMove(event: TouchEvent) {
    if (!start) return;
    const touch = event.touches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (!axis) {
      if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return;
      axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      if (axis === "y") {
        start = null;
        return;
      }
    }
    const dt = Math.max(1, event.timeStamp - lastT);
    velocity = (touch.clientX - lastX) / dt;
    lastX = touch.clientX;
    lastT = event.timeStamp;
    const progress = Math.min(1, Math.max(0, start.from + dx / drawerWidth()));
    setDrag(progress);
    if (event.cancelable) event.preventDefault();
  }

  function onTouchEnd() {
    const progress = drag();
    const from = start?.from;
    start = null;
    axis = null;
    if (progress === null || from === undefined) return;
    setDrag(null);
    // A flick decides by direction; a slow drag by how far it travelled.
    const open = Math.abs(velocity) > 0.35 ? velocity > 0 : progress > 0.5;
    if (open !== props.sidebarOpen) props.onToggleSidebar();
  }

  let stageRef: HTMLDivElement | undefined;
  const bind = (element: HTMLDivElement) => {
    stageRef = element;
    element.addEventListener("touchstart", onTouchStart, { passive: true });
    element.addEventListener("touchmove", onTouchMove, { passive: false });
    element.addEventListener("touchend", onTouchEnd);
    element.addEventListener("touchcancel", onTouchEnd);
  };
  onCleanup(() => {
    stageRef?.removeEventListener("touchstart", onTouchStart);
    stageRef?.removeEventListener("touchmove", onTouchMove);
    stageRef?.removeEventListener("touchend", onTouchEnd);
    stageRef?.removeEventListener("touchcancel", onTouchEnd);
  });

  const progress = () => drag() ?? (props.sidebarOpen ? 1 : 0);

  return (
    <div
      classList={{
        app: true,
        mobile: true,
        "drawer-mode": true,
        "drawer-open": props.sidebarOpen,
        "drawer-dragging": drag() !== null,
        "drawer-engaged": drag() !== null || props.sidebarOpen,
      }}
      style={{ "--drawer-p": String(progress()) }}
    >
      <Show
        when={!props.settingsOpen}
        fallback={
          <div class="shell shell--settings">
            <main class="main">{props.children}</main>
          </div>
        }
      >
        <Sidebar
          open={props.sidebarOpen || drag() !== null}
          modal
          settingsOpen={props.settingsOpen}
          onToggle={props.onToggleSidebar}
          onOpenSettings={props.onOpenSettings}
          onNavigate={props.onCloseSidebar}
        />
        <div class="mobile-stage" ref={bind}>
          <header class="mobile-bar">
            <IconButton
              variant="ghost"
              class="mobile-menu"
              icon={<IconMenu size={20} />}
              label={props.sidebarOpen ? t("Close sidebar") : t("Expand sidebar")}
              title={props.sidebarOpen ? t("Close sidebar") : t("Expand sidebar")}
              aria-expanded={props.sidebarOpen}
              onClick={() => props.onToggleSidebar()}
            />
            <div class="brand">
              <span class="brand-name">Phi Agent</span>
            </div>
            <div class="mobile-bar-spacer" />
            <IconButton
              variant="ghost"
              class="mobile-new"
              icon={<IconPlus size={20} />}
              label={t("New session")}
              title={t("New session")}
              loading={chat.creatingSession()}
              onClick={() => void chat.newSession()}
            />
          </header>
          <div class="shell">
            <main class="main" inert={props.sidebarOpen ? true : undefined}>
              {props.children}
            </main>
          </div>
          <div
            class="mobile-scrim"
            aria-hidden="true"
            onClick={() => props.sidebarOpen && props.onCloseSidebar()}
          />
        </div>
      </Show>
    </div>
  );
}
