// Session rail. Rows carry a status dot, the title and a quiet overflow menu
// (rename, delete) that appears on hover or keyboard focus. A hover tooltip
// shows the details that no longer fit. On narrow windows and mobile shells
// the same element becomes a modal drawer.

import { For, Show, createEffect, createMemo, createSignal, onCleanup, type JSX } from "solid-js";
import {
  Button,
  IconButton,
  Input,
  Menu,
  Spinner,
  Tooltip,
  type IconButtonProps,
} from "@rya-ui/solid";
import { useChat } from "../core/chat/ChatProvider";
import { formatFullTime, formatRelative } from "../format";
import { t, tArgs } from "../i18n";
import { stateLabel } from "../status";
import type { SessionSummary } from "../types";
import { EmptyState } from "./EmptyState";
import {
  IconCheck,
  IconChevronLeft,
  IconCircleAlert,
  IconClock,
  IconClose,
  IconEllipsis,
  IconHash,
  IconMessageSquare,
  IconPencil,
  IconPlus,
  IconSearch,
  IconSettings,
  IconTrash,
} from "./Icons";
import { SideScrollbar } from "./SideScrollbar";

type SessionStatus = {
  tone: "live" | "ok" | "warn" | "danger" | "idle";
  label: string;
  spinning: boolean;
  icon: JSX.Element | null;
};

function statusOf(session: SessionSummary): SessionStatus {
  const state = session.lastRunState;
  if (!state) {
    return {
      tone: "idle",
      label: t("Draft"),
      spinning: false,
      icon: <IconMessageSquare size={13} />,
    };
  }
  switch (state) {
    case "Scheduled":
    case "Running":
      return { tone: "live", label: stateLabel(state), spinning: true, icon: null };
    case "WaitingApproval":
    case "AwaitingReconciliation":
      return {
        tone: "warn",
        label: stateLabel(state),
        spinning: false,
        icon: <IconCircleAlert size={13} />,
      };
    case "Succeeded":
      return {
        tone: "ok",
        label: stateLabel(state),
        spinning: false,
        icon: <IconCheck size={13} />,
      };
    case "Failed":
    case "Aborted":
      return {
        tone: "danger",
        label: stateLabel(state),
        spinning: false,
        icon: <IconCircleAlert size={13} />,
      };
    default:
      return {
        tone: "idle",
        label: stateLabel(state),
        spinning: false,
        icon: <IconMessageSquare size={13} />,
      };
  }
}

function SessionBubble(props: {
  session: SessionSummary;
  now: () => number;
  status: () => SessionStatus;
}) {
  const title = () => props.session.title || t("New session");
  return (
    <div class="session-tip">
      <span class="session-tip-title">{title()}</span>
      <span class="session-tip-row">
        <IconMessageSquare size={12} />
        <span>{tArgs("Messages: {n}", { n: props.session.messageCount })}</span>
      </span>
      <span class="session-tip-row">
        <IconClock size={12} />
        <span>{formatRelative(props.session.updatedAt, props.now())}</span>
        <span class="session-tip-exact">{formatFullTime(props.session.updatedAt)}</span>
      </span>
      <span class="session-tip-row">
        <span class="session-tip-dot" data-tone={props.status().tone} aria-hidden="true" />
        <span>{props.status().label}</span>
      </span>
      <span class="session-tip-row">
        <IconHash size={12} />
        <code>{props.session.id.slice(0, 12)}</code>
      </span>
    </div>
  );
}

interface SidebarProps {
  open: boolean;
  modal: boolean;
  settingsOpen: boolean;
  onToggle: () => void;
  onOpenSettings: () => void;
  onNavigate: () => void;
}

export function Sidebar(props: SidebarProps) {
  const chat = useChat();
  let rootRef: HTMLElement | undefined;
  const [listEl, setListEl] = createSignal<HTMLElement | null>(null);
  const [editingId, setEditingId] = createSignal<string | null>(null);
  const [editValue, setEditValue] = createSignal("");
  let renameInput: HTMLInputElement | undefined;

  const [query, setQuery] = createSignal("");
  const allSessions = () => chat.boot()?.sessions ?? [];
  const sessions = createMemo(() => {
    const needle = query().trim().toLowerCase();
    if (!needle) return allSessions();
    return allSessions().filter((session) =>
      (session.title || t("New session")).toLowerCase().includes(needle),
    );
  });

  function startRename(session: SessionSummary) {
    setEditingId(session.id);
    setEditValue(session.title || "");
    queueMicrotask(() => {
      renameInput?.focus();
      renameInput?.select();
    });
  }

  function commitRename(session: SessionSummary) {
    if (editingId() !== session.id) return;
    const value = editValue().trim();
    setEditingId(null);
    if (value && value !== session.title) void chat.renameSession(session.id, value);
  }

  function cancelRename() {
    setEditingId(null);
  }

  // On phones/tablets the rail is a modal drawer: focus enters it, stays
  // inside, and returns to the trigger when it closes.
  createEffect(() => {
    if (!props.modal || !props.open) return;
    const root = rootRef;
    if (!root) return;
    const previous = document.activeElement as HTMLElement | null;
    const focusable = () =>
      Array.from(
        root.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.offsetParent !== null);
    queueMicrotask(() => focusable()[0]?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const items = focusable();
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    root.addEventListener("keydown", onKeyDown);
    onCleanup(() => {
      root.removeEventListener("keydown", onKeyDown);
      previous?.focus?.();
    });
  });

  const collapseLabel = () => (props.modal ? t("Close sidebar") : t("Collapse sidebar"));

  return (
    <aside
      ref={rootRef}
      classList={{
        sidebar: true,
        open: props.open,
        collapsed: !props.open && !props.modal,
        modal: props.modal,
      }}
      aria-label={t("Sessions")}
      aria-hidden={props.open ? undefined : "true"}
      inert={props.open ? undefined : true}
    >
      <div class="sidebar-inner">
        <Show when={props.modal}>
          <div class="side-search">
            <IconSearch size={18} class="side-search-icon" aria-hidden="true" />
            <Input
              type="search"
              size="lg"
              value={query()}
              placeholder={t("Search sessions…")}
              aria-label={t("Search sessions…")}
              onInput={(event) => setQuery(event.currentTarget.value)}
            />
          </div>
        </Show>
        <div class="side-head">
          <span class="side-label">{t("Sessions")}</span>
          <div class="side-head-actions">
            <IconButton
              variant="ghost"
              class="side-new"
              icon={<IconPlus size={16} />}
              label={chat.creatingSession() ? t("Creating session…") : t("New session")}
              title={chat.creatingSession() ? t("Creating session…") : t("New session")}
              loading={chat.creatingSession()}
              loadingLabel={t("Creating session…")}
              onClick={() => {
                props.onNavigate();
                void chat.newSession();
              }}
            />
            <Show when={!props.modal}>
              <IconButton
                variant="ghost"
                class="side-collapse"
                icon={
                  <Show when={props.modal} fallback={<IconChevronLeft size={16} />}>
                    <IconClose size={16} />
                  </Show>
                }
                label={collapseLabel()}
                title={collapseLabel()}
                onClick={() => props.onToggle()}
              />
            </Show>
          </div>
        </div>

        <div class="side-scroll-shell">
          <div class="session-list" ref={setListEl}>
            <Show when={sessions().length === 0 && query().trim() === ""}>
              <EmptyState
                icon={<IconMessageSquare size={20} />}
                title={t("No sessions")}
                description={t("Create a session to start a task.")}
              />
            </Show>
            <For each={sessions()}>
              {(session) => {
                const status = createMemo(() => statusOf(session));
                const active = () => session.id === chat.currentId();
                const deleting = () => chat.deletingSession() === session.id;
                const editing = () => editingId() === session.id;
                const title = () => session.title || t("New session");

                return (
                  <div
                    class="session-row"
                    classList={{
                      active: active(),
                      deleting: deleting(),
                      editing: editing(),
                    }}
                  >
                    <Show
                      when={editing()}
                      fallback={
                        <>
                          <Tooltip
                            content={
                              <SessionBubble
                                session={session}
                                now={() => chat.now()}
                                status={status}
                              />
                            }
                            placement="right-start"
                            openDelay={200}
                            class="session-tip-surface"
                          >
                            {(triggerProps) => (
                              <button
                                {...(triggerProps() as unknown as JSX.ButtonHTMLAttributes<HTMLButtonElement>)}
                                type="button"
                                class="session-select"
                                aria-current={active() ? "true" : undefined}
                                onClick={() => {
                                  props.onNavigate();
                                  void chat.selectSession(session.id);
                                }}
                              >
                                <span
                                  class="session-state-dot"
                                  data-tone={status().tone}
                                  title={status().label}
                                  aria-hidden="true"
                                />
                                <span class="session-title">{title()}</span>
                              </button>
                            )}
                          </Tooltip>
                          <Menu.Root positioning={{ placement: "bottom-end" }}>
                            <Menu.Trigger>
                              {(triggerProps) => (
                                <IconButton
                                  // rya-ui's dependency tree carries its own
                                  // solid-js type identity; cast across it.
                                  {...(triggerProps() as unknown as Partial<IconButtonProps>)}
                                  variant="ghost"
                                  class="session-more"
                                  icon={
                                    <Show when={deleting()} fallback={<IconEllipsis size={16} />}>
                                      <Spinner size="sm" />
                                    </Show>
                                  }
                                  label={tArgs("Session actions for {title}", { title: title() })}
                                  title={t("Session actions")}
                                  aria-haspopup="menu"
                                />
                              )}
                            </Menu.Trigger>
                            <Menu.Content class="session-menu" aria-label={t("Session actions")}>
                              <Menu.Item value="rename" onSelect={() => startRename(session)}>
                                <IconPencil size={15} />
                                <span>{t("Rename")}</span>
                              </Menu.Item>
                              <Menu.Separator />
                              <Menu.Item
                                value="delete"
                                variant="destructive"
                                disabled={
                                  deleting() ||
                                  ["Scheduled", "Running", "WaitingApproval"].includes(
                                    session.lastRunState ?? "",
                                  )
                                }
                                onSelect={() => {
                                  props.onNavigate();
                                  void chat.deleteSession(session.id);
                                }}
                              >
                                <IconTrash size={15} />
                                <span>{t("Delete session")}</span>
                              </Menu.Item>
                            </Menu.Content>
                          </Menu.Root>
                        </>
                      }
                    >
                      <Input
                        ref={(element) => (renameInput = element)}
                        size="sm"
                        class="session-rename"
                        value={editValue()}
                        aria-label={t("Rename session")}
                        onInput={(event) => setEditValue(event.currentTarget.value)}
                        onBlur={() => commitRename(session)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            event.currentTarget.blur();
                          } else if (event.key === "Escape") {
                            event.preventDefault();
                            cancelRename();
                          }
                        }}
                      />
                    </Show>
                  </div>
                );
              }}
            </For>
          </div>
          <SideScrollbar host={listEl} />
        </div>

        <div class="sidebar-foot">
          <Show
            when={props.modal}
            fallback={
              <Button
                variant="ghost"
                class="sidebar-settings"
                classList={{ active: props.settingsOpen }}
                aria-current={props.settingsOpen ? "page" : undefined}
                onClick={() => {
                  props.onNavigate();
                  props.onOpenSettings();
                }}
              >
                <IconSettings size={16} />
                <span>{t("Settings")}</span>
              </Button>
            }
          >
            <Button
              variant="ghost"
              class="side-profile"
              onClick={() => {
                props.onNavigate();
                props.onOpenSettings();
              }}
            >
              <span class="side-avatar" aria-hidden="true">
                φ
              </span>
              <span class="side-profile-name">Phi Agent</span>
              <IconSettings size={18} />
            </Button>
          </Show>
        </div>
      </div>
    </aside>
  );
}
