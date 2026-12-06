import { confirmDialog } from "@rya-ui/solid";
import { createEffect, createSignal, onCleanup, type Accessor } from "solid-js";
import { nav, type Page } from "../../app/nav";
import { createStore } from "solid-js/store";
import { t } from "../../i18n";

export function useEditGuard(page: Page, dirty: Accessor<boolean>) {
  createEffect(() => {
    if (!dirty()) return;
    onCleanup(
      nav.guard(page, () =>
        confirmDialog({
          title: t("settings.discardTitle"),
          message: t("settings.discardMessage"),
          confirmLabel: t("common.discard"),
          tone: "danger",
        }),
      ),
    );
  });
}

export function createEditorDraft<T extends object>(page: Page, initial: T) {
  const [draft, setDraft] = createStore(initial);
  const [saved, setSaved] = createSignal(JSON.stringify(initial));
  const commit = () => setSaved(JSON.stringify(draft));
  useEditGuard(page, () => JSON.stringify(draft) !== saved());
  return [draft, setDraft, commit] as const;
}
