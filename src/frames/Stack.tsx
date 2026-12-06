// Horizontal scroll-snap view stack for the stack frame.
//
// Each view is a snap stop (.stack-view) holding an inner .stack-view-content
// wrapper so scroll-driven parallax transforms never feed back into snap
// geometry. Swiping back settles through `scrollsnapchange` (with an
// IntersectionObserver fallback) and updates `nav.settleAt(depth)`.

import {
  For,
  createEffect,
  createSignal,
  on,
  onCleanup,
  onMount,
  untrack,
  type JSX,
} from "solid-js";
import { env } from "../app/env";
import { nav, type Page } from "../app/nav";

export interface StackProps {
  root: () => JSX.Element;
  renderPage: (page: Page) => JSX.Element;
}

export function Stack(props: StackProps) {
  let scroller!: HTMLDivElement;
  const [rendered, setRendered] = createSignal<readonly Page[]>(nav.pages());
  const [activeDepth, setActiveDepth] = createSignal<number>(nav.pages().length);
  let pruneTimer: number | undefined;
  let scrollingTo: number | null = null;

  const locked = () => nav.pages().some(nav.isGuarded);

  function syncInert(depth: number) {
    setActiveDepth(depth);
    const children = Array.from(scroller.children) as HTMLElement[];
    children.forEach((child, index) => {
      child.inert = index !== depth;
    });
  }

  function restoreFocus(depth: number) {
    const targetView = scroller.children[depth] as HTMLElement | undefined;
    if (!targetView) return;
    if (depth === 0) {
      if (
        scroller.contains(document.activeElement) &&
        !targetView.contains(document.activeElement)
      ) {
        targetView
          .querySelector<HTMLElement>(".stack-view-content")
          ?.focus({ preventScroll: true });
      }
      return;
    }
    const backBtn = targetView.querySelector<HTMLElement>("[data-stack-back]");
    const content = targetView.querySelector<HTMLElement>(".stack-view-content");
    (backBtn ?? content)?.focus({ preventScroll: true });
  }

  function commitSnap(target: Element | null) {
    if (!target) return;
    const depth = Array.from(scroller.children).indexOf(target);
    if (depth < 0) return;
    if (depth < nav.pages().length && locked()) {
      scroller.scrollTo({ left: nav.pages().length * scroller.clientWidth, behavior: "instant" });
      return;
    }

    window.clearTimeout(pruneTimer);
    scrollingTo = null;
    syncInert(depth);

    if (depth < nav.pages().length) {
      nav.settleAt(depth);
    }
    if (rendered().length > nav.pages().length && depth <= nav.pages().length) {
      setRendered(nav.pages());
    }
    restoreFocus(depth);
  }

  onMount(() => {
    const initialDepth = nav.pages().length;
    if (initialDepth > 0) {
      scroller.scrollTo({ left: initialDepth * scroller.clientWidth, behavior: "instant" });
    }
    syncInert(initialDepth);

    const hasSnapEvents = "onscrollsnapchange" in HTMLElement.prototype;
    if (hasSnapEvents) {
      const onSnap = (event: Event) => {
        const snapEvent = event as Event & { snapTargetInline?: Element | null };
        commitSnap(snapEvent.snapTargetInline ?? null);
      };
      scroller.addEventListener("scrollsnapchange", onSnap);
      onCleanup(() => scroller.removeEventListener("scrollsnapchange", onSnap));
    } else if (typeof IntersectionObserver !== "undefined") {
      const observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.intersectionRatio >= 0.99) commitSnap(entry.target);
          }
        },
        { root: scroller, threshold: [0.99, 1] },
      );
      const observeAll = () => {
        for (const child of Array.from(scroller.children)) observer.observe(child);
      };
      observeAll();
      const mutation = new MutationObserver(observeAll);
      mutation.observe(scroller, { childList: true });
      onCleanup(() => {
        observer.disconnect();
        mutation.disconnect();
      });
    }

    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(() => {
        const target = scrollingTo ?? activeDepth();
        scroller.scrollTo({ left: target * scroller.clientWidth, behavior: "instant" });
      });
      ro.observe(scroller);
      onCleanup(() => ro.disconnect());
    }

    onCleanup(() => window.clearTimeout(pruneTimer));
  });

  createEffect(
    on(
      nav.pages,
      (next, prev) => {
        const prevLen = prev?.length ?? 0;
        const nextLen = next.length;
        window.clearTimeout(pruneTimer);

        if (nextLen > prevLen) {
          setRendered(next);
          scrollingTo = nextLen;
          requestAnimationFrame(() => {
            const multiStep = nextLen - prevLen > 1;
            const reduced = env.motion() === "reduced";
            scroller.scrollTo({
              left: nextLen * scroller.clientWidth,
              behavior: multiStep || reduced ? "instant" : "auto",
            });
            syncInert(nextLen);
            if (multiStep || reduced) {
              scrollingTo = null;
              restoreFocus(nextLen);
            }
          });
        } else if (nextLen < prevLen) {
          const currentIdx =
            scroller.clientWidth > 0
              ? Math.round(scroller.scrollLeft / scroller.clientWidth)
              : nextLen;
          const reduced = env.motion() === "reduced";
          const multiStep = prevLen - nextLen > 1;
          if (currentIdx === nextLen || reduced || multiStep) {
            setRendered(next);
            scrollingTo = null;
            scroller.scrollTo({ left: nextLen * scroller.clientWidth, behavior: "instant" });
            syncInert(nextLen);
            restoreFocus(nextLen);
          } else {
            scrollingTo = nextLen;
            scroller.scrollTo({ left: nextLen * scroller.clientWidth, behavior: "auto" });
            pruneTimer = window.setTimeout(() => {
              setRendered(nav.pages());
              syncInert(nav.pages().length);
              scrollingTo = null;
            }, 420);
          }
        } else {
          setRendered(next);
          syncInert(nextLen);
        }
      },
      { defer: true },
    ),
  );

  return (
    <div
      ref={scroller}
      class="stack-scroller"
      data-locked={locked() || undefined}
      data-depth={nav.pages().length}
    >
      <div class="stack-view" data-root="true">
        <div class="stack-view-content" tabIndex={-1}>
          {props.root()}
        </div>
      </div>

      <For each={rendered()}>
        {(page) => {
          // Retain the outgoing DOM for its exit animation after scene disposal.
          const content = untrack(() => props.renderPage(page));
          return (
            <div class="stack-view">
              <div class="stack-view-content stack-view-pushed" tabIndex={-1}>
                {content}
              </div>
            </div>
          );
        }}
      </For>
    </div>
  );
}
