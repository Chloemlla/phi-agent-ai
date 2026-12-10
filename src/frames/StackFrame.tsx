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
import { ownsHorizontalGesture } from "./touchOwnership";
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

    // Own horizontal drawer drags once their direction is clear. Native
    // inertia has distance-dependent duration; mixing it with a JS settle
    // races on Android. Vertical transcript scrolling remains native.
    let gesture: {
      x: number;
      y: number;
      left: number;
      lastX: number;
      lastTime: number;
      velocityX: number;
      dragging: boolean;
    } | null = null;
    const touchStart = (event: TouchEvent) => {
      motion.cancel();
      gesture = null;
      if (drawerLocked() || event.touches.length !== 1) return;
      const target = event.target as HTMLElement;
      // A gesture starting in horizontal content belongs to that surface for
      // its entire lifetime, including at either scroll boundary.
      if (ownsHorizontalGesture(target, scroller)) return;
      if (target.closest('input, textarea, button, a, [role="slider"], .composer-additions'))
        return;
      const touch = event.touches[0];
      gesture = {
        x: touch.clientX,
        y: touch.clientY,
        left: scroller.scrollLeft,
        lastX: touch.clientX,
        lastTime: performance.now(),
        velocityX: 0,
        dragging: false,
      };
    };
    const touchMove = (event: TouchEvent) => {
      if (!gesture || event.touches.length !== 1) return;
      const dx = event.touches[0].clientX - gesture.x;
      const dy = event.touches[0].clientY - gesture.y;
      const touch = event.touches[0];
      const now = performance.now();
      const elapsed = now - gesture.lastTime;
      if (elapsed > 0) {
        const instantVelocity = (touch.clientX - gesture.lastX) / elapsed;
        gesture.velocityX = gesture.velocityX * 0.35 + instantVelocity * 0.65;
      }
      gesture.lastX = touch.clientX;
      gesture.lastTime = now;
      if (!gesture.dragging) {
        if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 5) {
          gesture = null;
          return;
        }
        if (Math.abs(dx) <= 4) return;
        if (!event.cancelable) {
          gesture = null;
          return;
        }
        gesture.dragging = true;
        scroller.style.scrollSnapType = "none";
      }
      event.preventDefault();
      scroller.scrollLeft = Math.max(0, Math.min(drawerPane.offsetWidth, gesture.left - dx));
      onScroll();
    };
    const touchEnd = () => {
      const current = gesture;
      gesture = null;
      if (!current?.dragging) return;
      const width = drawerPane.offsetWidth;
      const delta = current.left - scroller.scrollLeft;
      const velocityX = performance.now() - current.lastTime < 100 ? current.velocityX : 0;
      const threshold = Math.min(48, width * 0.16);
      const opening =
        Math.abs(velocityX) > 0.3 && Math.abs(delta) > 8
          ? velocityX > 0
          : Math.abs(delta) > threshold
            ? delta > 0
            : scroller.scrollLeft < width / 2;
      // Keep snapping disabled until the settle finishes; restoring it here
      // races a native snap against our bounded animation on Android.
      motion.to(
        opening ? 0 : drawerPane.offsetWidth,
        env.motion() === "reduced" ? 0 : opening ? ENTER_MS : EXIT_MS,
        () => {
          scroller.style.scrollSnapType = "";
        },
      );
    };
    scroller.addEventListener("touchstart", touchStart, { passive: true });
    scroller.addEventListener("touchmove", touchMove, { passive: false });
    scroller.addEventListener("touchend", touchEnd);
    scroller.addEventListener("touchcancel", touchEnd);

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
      scroller.removeEventListener("touchstart", touchStart);
      scroller.removeEventListener("touchmove", touchMove);
      scroller.removeEventListener("touchend", touchEnd);
      scroller.removeEventListener("touchcancel", touchEnd);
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
