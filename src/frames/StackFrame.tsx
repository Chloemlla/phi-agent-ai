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

const timelineSupported =
  typeof CSS !== "undefined" &&
  typeof CSS.supports === "function" &&
  CSS.supports("(animation-timeline: scroll()) and (animation-range: 0% 100%)");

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

  const drawerLocked = () => nav.pages().length > 0;

  function openDrawer() {
    if (drawerLocked()) return;
    scroller.scrollTo({ left: 0, behavior: env.motion() === "reduced" ? "instant" : "auto" });
  }

  function closeDrawer(instant = false) {
    const target = drawerPane.offsetWidth;
    scroller.scrollTo({
      left: target,
      behavior: instant || env.motion() === "reduced" ? "instant" : "auto",
    });
  }

  createEffect(() => {
    if (nav.pages().length > 0 && drawerOpen()) {
      closeDrawer(true);
    }
  });

  onMount(() => {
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

    if (!timelineSupported) {
      const onScroll = () => {
        const max = drawerPane.offsetWidth;
        const p = max > 0 ? Math.max(0, Math.min(1, 1 - scroller.scrollLeft / max)) : 0;
        rootEl.style.setProperty("--drawer-p", String(p));
      };
      scroller.addEventListener("scroll", onScroll, { passive: true });
      onCleanup(() => scroller.removeEventListener("scroll", onScroll));
    }

    let ro: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => {
        scroller.scrollTo({
          left: drawerOpen() ? 0 : drawerPane.offsetWidth,
          behavior: "instant",
        });
      });
      ro.observe(rootEl);
    }

    onCleanup(() => {
      observer?.disconnect();
      ro?.disconnect();
      releaseLayer?.();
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
