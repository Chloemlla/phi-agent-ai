// Stack frame (narrow viewport < 760px).
//
// Combines a push-pull drawer (native horizontal scroll-snap + scroll-driven
// stage scale/radius/veil + drawer parallax) with <Stack> for swipeable
// full-screen drill-down pages (settings index, sections, editors, artifacts).

import { type JSX, createEffect, createSignal, onCleanup, onMount } from "solid-js";
import { env } from "../app/env";
import { nav, type Page } from "../app/nav";
import { t } from "../i18n";
import { SessionList } from "../scenes/sessions/SessionList";
import { Stack } from "./Stack";
import { createScrollMotion, ENTER_MS, EXIT_MS } from "./scrollMotion";

export function StackFrame(props: {
  chat: JSX.Element;
  renderPage: (page: Page) => JSX.Element;
  drawerRef: (open: () => void) => void;
}) {
  let rootEl!: HTMLDivElement;
  let scroller!: HTMLDivElement;
  let drawerPane!: HTMLDivElement;
  let stageContent!: HTMLDivElement;
  const [drawerOpen, setDrawerOpen] = createSignal(false);
  let releaseLayer: (() => void) | null = null;
  let motion: ReturnType<typeof createScrollMotion>;

  const drawerLocked = () => nav.pages().length > 0;

  function openDrawer() {
    if (drawerLocked()) return;
    motion.to(0, env.motion() === "reduced" ? 0 : ENTER_MS);
  }

  function closeDrawer(instant = false) {
    const target = drawerPane.offsetWidth;
    motion.to(target, instant || env.motion() === "reduced" ? 0 : EXIT_MS);
  }

  createEffect(() => {
    if (nav.pages().length > 0 && drawerOpen()) {
      closeDrawer(true);
    }
  });

  onMount(() => {
    motion = createScrollMotion(scroller);
    scroller.scrollTo({ left: drawerPane.offsetWidth, behavior: "instant" });
    drawerPane.inert = true;
    stageContent.inert = false;

    let observer: IntersectionObserver | undefined;
    if (typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver(
        (entries) => {
          const ratio = entries[entries.length - 1].intersectionRatio;
          if (ratio > 0.92) {
            setDrawerOpen(true);
            drawerPane.inert = false;
            stageContent.inert = true;
            releaseLayer ??= nav.pushLayer(() => closeDrawer());
          } else if (ratio < 0.08) {
            setDrawerOpen(false);
            drawerPane.inert = true;
            stageContent.inert = false;
            releaseLayer?.();
            releaseLayer = null;
          }
        },
        { root: scroller, threshold: [0, 0.08, 0.92, 1] },
      );
      observer.observe(drawerPane);
    }

    // Drive geometry from the actual scroll offset. Android WebViews can
    // accept timeline CSS while failing to update an ancestor's timeline.
    const onScroll = () => {
      const max = drawerPane.offsetWidth;
      const p = max > 0 ? Math.max(0, Math.min(1, 1 - scroller.scrollLeft / max)) : 0;
      rootEl.style.setProperty("--drawer-p", String(p));
    };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    scroller.addEventListener("pointerdown", motion.cancel, { passive: true });
    onScroll();

    // Leave dragging to the browser. Only bound the settling time after a
    // horizontal gesture ends; vertical list scrolling is unaffected.
    let touch: { x: number; y: number; left: number; time: number } | undefined;
    let settleFrame = 0;
    const onTouchStart = (event: TouchEvent) => {
      cancelAnimationFrame(settleFrame);
      motion.cancel();
      const point = event.touches[0];
      touch =
        event.touches.length === 1 && !drawerLocked()
          ? {
              x: point.clientX,
              y: point.clientY,
              left: scroller.scrollLeft,
              time: performance.now(),
            }
          : undefined;
    };
    const onTouchEnd = (event: TouchEvent) => {
      const start = touch;
      touch = undefined;
      if (!start || event.touches.length || drawerLocked()) return;
      const point = event.changedTouches[0];
      if (!point) return;
      const dx = point.clientX - start.x;
      if (Math.abs(dx) < 8 || Math.abs(dx) <= Math.abs(point.clientY - start.y)) return;
      if (Math.abs(scroller.scrollLeft - start.left) < 1) return;
      const flick = Math.abs(dx) / Math.max(1, performance.now() - start.time) > 0.3;
      const open = flick ? dx > 0 : scroller.scrollLeft < drawerPane.offsetWidth / 2;
      settleFrame = requestAnimationFrame(() => {
        if (drawerLocked()) return;
        if (open) openDrawer();
        else closeDrawer();
      });
    };
    const onTouchCancel = () => {
      touch = undefined;
    };
    scroller.addEventListener("touchstart", onTouchStart, { passive: true });
    scroller.addEventListener("touchend", onTouchEnd, { passive: true });
    scroller.addEventListener("touchcancel", onTouchCancel, { passive: true });

    let ro: ResizeObserver | undefined;
    let width = rootEl.clientWidth;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => {
        if (width === rootEl.clientWidth) return;
        width = rootEl.clientWidth;
        motion.to(drawerOpen() ? 0 : drawerPane.offsetWidth, 0);
        onScroll();
      });
      ro.observe(rootEl);
    }

    onCleanup(() => {
      observer?.disconnect();
      ro?.disconnect();
      releaseLayer?.();
      motion.cancel();
      scroller.removeEventListener("scroll", onScroll);
      scroller.removeEventListener("pointerdown", motion.cancel);
      cancelAnimationFrame(settleFrame);
      scroller.removeEventListener("touchstart", onTouchStart);
      scroller.removeEventListener("touchend", onTouchEnd);
      scroller.removeEventListener("touchcancel", onTouchCancel);
    });
  });

  onMount(() => props.drawerRef(openDrawer));

  return (
    <div ref={rootEl} class="stack-frame">
      <div ref={scroller} class="drawer-scroller" data-locked={drawerLocked() || undefined}>
        <div ref={drawerPane} class="drawer-pane">
          <div class="drawer-inner">
            <SessionList onNavigate={() => closeDrawer()} />
          </div>
        </div>

        <div class="stage-pane">
          <div class="stage-card" data-drawer-closed={!drawerOpen() || undefined}>
            <div ref={stageContent} class="stage-content">
              <Stack root={() => props.chat} renderPage={props.renderPage} />
            </div>

            <button
              type="button"
              class="stage-veil"
              data-active={drawerOpen() || undefined}
              tabIndex={drawerOpen() ? 0 : -1}
              aria-hidden={!drawerOpen()}
              aria-label={t("sessions.closeDrawer")}
              onClick={() => closeDrawer()}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
