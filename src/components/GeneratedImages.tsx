import { For, Show, createMemo } from "solid-js";
import { Spinner } from "@rya-ui/solid";
import type { ImageAsset } from "../types";
import type { ToolResultInfo } from "./artifact";
import { MessageImage } from "./MessageImage";
import { t } from "../i18n";

export function GeneratedImages(props: { result: ToolResultInfo | undefined; running: boolean }) {
  const content = createMemo(() => (props.result?.isError ? "" : (props.result?.content ?? "")));
  const assets = createMemo(() => {
    if (!content()) return [];
    try {
      const value = JSON.parse(content()) as { assets?: ImageAsset[] };
      return Array.isArray(value.assets)
        ? value.assets.filter((asset) => typeof asset.assetId === "string")
        : [];
    } catch {
      return [];
    }
  });
  return (
    <div class="generated-images">
      <Show
        when={assets().length > 0}
        fallback={
          <Show
            when={!props.result && props.running}
            fallback={<p role="status">{props.result?.content || t("common.noResultRecorded")}</p>}
          >
            <Spinner label={t("image.generating")} />
          </Show>
        }
      >
        <For each={assets()}>
          {(asset) => (
            <figure>
              <MessageImage
                assetId={asset.assetId}
                alt={asset.promptPreview || t("image.generated")}
              />
              <figcaption>{asset.model}</figcaption>
            </figure>
          )}
        </For>
      </Show>
    </div>
  );
}
