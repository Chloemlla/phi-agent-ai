// Memory page: inspect, search, add and permanently delete stored facts.
// Every operation goes through the node's memory commands; the page never
// touches the database directly.

import { For, Show, createSignal, onCleanup, onMount } from "solid-js";
import { Button, IconButton, Input, Select } from "@rya-ui/solid";
import {
  addMemory as addMemoryCommand,
  forgetMemories,
  getMemoryStats,
  listMemories,
  searchMemories,
} from "../bridge";
import { t, tArgs, tPlural, lang } from "../i18n";
import { errorText } from "../errors";
import { IconCheck, IconSearch, IconTrash } from "../components/Icons";
import { notify } from "../ui/notifications";
import type { MemoryRecord, MemoryStats } from "../types";

function scopeLabel(scope: MemoryRecord["scope"]): string {
  switch (scope) {
    case "user":
      return t("User");
    case "project":
      return t("Project");
    case "agent":
      return t("Agent");
    default:
      return t("Run");
  }
}

function trustLabel(trust: MemoryRecord["sourceTrust"]): string {
  switch (trust) {
    case "user":
      return t("From user");
    case "system":
      return t("From system");
    case "tool":
      return t("From tool");
    case "model":
      return t("From model");
    default:
      return t("From external");
  }
}

function stateLabel(state: MemoryRecord["state"]): string {
  switch (state) {
    case "active":
      return t("State active");
    case "invalidated":
      return t("State invalidated");
    default:
      return t("State superseded");
  }
}

const SEARCH_LIMIT = 50;

function formatTime(raw: string): string {
  const date = new Date(raw);
  return Number.isNaN(date.getTime())
    ? raw
    : date.toLocaleString(lang() === "zh-CN" ? "zh-CN" : "en-US");
}

export function MemoryPage(props: { onRefresh: () => Promise<void> }) {
  const [memories, setMemories] = createSignal<MemoryRecord[]>([]);
  const [stats, setStats] = createSignal<MemoryStats | null>(null);
  const [query, setQuery] = createSignal("");
  const [filtered, setFiltered] = createSignal(false);
  const [truncated, setTruncated] = createSignal(false);
  const [fact, setFact] = createSignal("");
  const [scope, setScope] = createSignal<"user" | "project">("project");
  const [loading, setLoading] = createSignal(true);
  const [busy, setBusy] = createSignal(false);
  const [notice, setNotice] = createSignal("");
  const [pendingDelete, setPendingDelete] = createSignal<string | null>(null);
  const [armedAt, setArmedAt] = createSignal(0);
  let deleteTimer: ReturnType<typeof setTimeout> | undefined;

  function disarmDelete() {
    if (deleteTimer !== undefined) {
      clearTimeout(deleteTimer);
      deleteTimer = undefined;
    }
    setPendingDelete(null);
  }

  function armDelete(id: string) {
    if (deleteTimer !== undefined) clearTimeout(deleteTimer);
    setPendingDelete(id);
    setArmedAt(Date.now());
    deleteTimer = setTimeout(() => {
      setPendingDelete(null);
      deleteTimer = undefined;
    }, 5000);
  }

  onCleanup(() => {
    if (deleteTimer !== undefined) clearTimeout(deleteTimer);
  });

  async function loadList() {
    // The search box drives BM25 search explicitly; loading the list must not
    // silently apply a substring filter from an unsubmitted query.
    const list = await listMemories(null);
    setMemories(list);
  }

  async function loadStats() {
    setStats(await getMemoryStats());
  }

  async function load() {
    await Promise.all([loadList(), loadStats()]);
  }

  async function runSearch(text: string) {
    const hits = await searchMemories(text, SEARCH_LIMIT);
    setMemories(hits.map((hit) => hit.record));
    setFiltered(true);
    setTruncated(hits.length >= SEARCH_LIMIT);
  }

  /// Reload whatever the page is currently showing: BM25 results stay BM25
  /// results, the unfiltered list stays a list.
  async function reload() {
    if (filtered() && query().trim()) {
      await runSearch(query().trim());
    } else {
      setFiltered(false);
      await loadList();
    }
    await loadStats();
  }

  onMount(async () => {
    try {
      await load();
    } catch (e) {
      notify(errorText(e), { tone: "danger" });
    } finally {
      setLoading(false);
    }
  });

  async function search(event: Event) {
    event.preventDefault();
    disarmDelete();
    setTruncated(false);
    const text = query().trim();
    if (!text) {
      setFiltered(false);
      await refresh();
      return;
    }
    setBusy(true);
    try {
      await runSearch(text);
    } catch (e) {
      notify(errorText(e), { tone: "danger" });
    } finally {
      setBusy(false);
    }
  }

  async function clearSearch() {
    disarmDelete();
    setQuery("");
    setFiltered(false);
    await refresh();
  }

  async function refresh() {
    try {
      setTruncated(false);
      await load();
    } catch (e) {
      notify(errorText(e), { tone: "danger" });
    }
  }

  async function addMemory(event: Event) {
    event.preventDefault();
    disarmDelete();
    const text = fact().trim();
    if (!text || busy()) return;
    setBusy(true);
    setNotice("");
    try {
      const outcome = await addMemoryCommand(text, scope());
      if (outcome.status === "admitted") {
        setNotice(t("Memory saved."));
      } else if (outcome.status === "duplicate") {
        setNotice(t("This fact is already stored."));
      } else {
        notify(outcome.message, { tone: "danger" });
      }
      if (outcome.status !== "rejected") setFact("");
      await reload();
      await props.onRefresh();
    } catch (e) {
      notify(errorText(e), { tone: "danger" });
    } finally {
      setBusy(false);
    }
  }

  async function forget(memory: MemoryRecord) {
    if (pendingDelete() !== memory.id) {
      armDelete(memory.id);
      setNotice(t("Click delete again to confirm permanent deletion."));
      return;
    }
    if (Date.now() - armedAt() < 400) {
      return; // An accidental double-click must not confirm.
    }
    disarmDelete();
    setBusy(true);
    setNotice("");
    try {
      const report = await forgetMemories([memory.id]);
      setNotice(
        tArgs("Deleted facts: {records} · source excerpts: {episodes}", {
          records: report.records,
          episodes: report.episodes,
        }),
      );
      await reload();
      await props.onRefresh();
    } catch (e) {
      notify(errorText(e), { tone: "danger" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div class="settings-page-head">
        <div>
          <h1>{t("Memory")}</h1>
          <p class="settings-subtitle">
            {t(
              "Facts the agent remembers across runs, stored in the local data directory. Deleting a fact erases it and its stored source excerpt from memory; past conversations are not rewritten.",
            )}
          </p>
        </div>
      </div>

      <Show when={stats()}>
        {(summary) => (
          <p class="hint">
            {[
              tPlural("{n} fact", "{n} facts", summary().total),
              tArgs("{n} active", { n: summary().active }),
              tPlural("{n} source excerpt", "{n} source excerpts", summary().episodes),
            ].join(" · ")}
          </p>
        )}
      </Show>

      <section class="settings-section">
        <form class="settings-actions memory-form" onSubmit={addMemory}>
          <Input
            class="settings-input"
            value={fact()}
            onInput={(event) => setFact(event.currentTarget.value)}
            placeholder={t("Add a stable fact the agent should remember")}
            aria-label={t("Add a stable fact the agent should remember")}
            maxLength={2000}
          />
          <div class="memory-scope">
            <Select
              aria-label={t("Scope")}
              value={scope()}
              items={[
                { value: "project", label: t("Project") },
                { value: "user", label: t("User") },
              ]}
              onValueChange={(value) => {
                if (value) setScope(value as "user" | "project");
              }}
            />
          </div>
          <Button variant="primary" type="submit" disabled={busy() || !fact().trim()}>
            {t("Add")}
          </Button>
        </form>

        <form class="settings-actions memory-form" onSubmit={search}>
          <Input
            class="settings-input"
            value={query()}
            onInput={(event) => setQuery(event.currentTarget.value)}
            placeholder={t("Search memories")}
            aria-label={t("Search memories")}
          />
          <Button variant="secondary" type="submit" disabled={busy()}>
            <IconSearch size={14} />
            {t("Search")}
          </Button>
          <Show when={filtered() || query()}>
            <Button variant="secondary" type="button" onClick={clearSearch} disabled={busy()}>
              {t("Clear")}
            </Button>
          </Show>
        </form>
      </section>

      <Show when={notice()}>
        <div class="settings-note" role="status">
          <IconCheck size={14} />
          {notice()}
        </div>
      </Show>

      <Show when={filtered() && truncated()}>
        <p class="hint">{t("Showing up to 50 matches.")}</p>
      </Show>

      <Show when={loading()}>
        <p class="hint">{t("Loading…")}</p>
      </Show>
      <Show when={!loading() && memories().length === 0}>
        <p class="hint">
          {filtered()
            ? t("No memories match this search.")
            : t("No memories yet. The agent can save facts with its memory tool.")}
        </p>
      </Show>

      <Show when={memories().length > 0}>
        <ul class="memory-list">
          <For each={memories()}>
            {(memory) => (
              <li classList={{ "memory-item": true, inactive: memory.state !== "active" }}>
                <div class="memory-fact">{memory.fact}</div>
                <div class="memory-meta">
                  <span class="memory-badge scope">{scopeLabel(memory.scope)}</span>
                  <span class="memory-badge">{trustLabel(memory.sourceTrust)}</span>
                  <Show when={memory.state !== "active"}>
                    <span class="memory-badge muted">{stateLabel(memory.state)}</span>
                  </Show>
                  <Show when={memory.redacted}>
                    <span class="memory-badge warn">{t("Redacted")}</span>
                  </Show>
                  <span>
                    {t("Confidence")} {Math.round(memory.confidence * 100)}%
                  </span>
                  <span>{formatTime(memory.recordedAt)}</span>
                </div>
                <IconButton
                  variant="ghost"
                  class="memory-forget"
                  classList={{
                    confirm: pendingDelete() === memory.id,
                  }}
                  icon={
                    <Show when={pendingDelete() === memory.id} fallback={<IconTrash size={14} />}>
                      <IconCheck size={14} />
                    </Show>
                  }
                  label={pendingDelete() === memory.id ? t("Confirm delete") : t("Delete")}
                  title={pendingDelete() === memory.id ? t("Confirm delete") : t("Delete")}
                  disabled={busy()}
                  onClick={() => forget(memory)}
                />
              </li>
            )}
          </For>
        </ul>
      </Show>
    </div>
  );
}
