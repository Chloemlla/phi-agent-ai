// Section panes shared by the desktop rail and the mobile drill-down. Panes
// mount on first visit and then stay mounted (hidden when inactive), so an
// in-progress provider draft survives section switches in both views.

import { Show, Suspense, lazy, type JSX } from "solid-js";
import type { SettingsSectionId } from "../../../core/settings/schema";
import type { Bootstrap } from "../../../types";
import { SettingsPaneLoading } from "./SettingsShared";

const GeneralPage = lazy(() =>
  import("../../../settings/GeneralPage").then((module) => ({ default: module.GeneralPage })),
);
const ProvidersPage = lazy(() =>
  import("../../../settings/ProvidersPage").then((module) => ({ default: module.ProvidersPage })),
);
const ImagePage = lazy(() =>
  import("../../../settings/ImagePage").then((module) => ({ default: module.ImagePage })),
);
const DecisionPage = lazy(() =>
  import("../../../settings/DecisionPage").then((module) => ({ default: module.DecisionPage })),
);
const AuxiliaryPage = lazy(() =>
  import("../../../settings/AuxiliaryPage").then((module) => ({ default: module.AuxiliaryPage })),
);
const MemoryPage = lazy(() =>
  import("../../../settings/MemoryPage").then((module) => ({ default: module.MemoryPage })),
);

interface SettingsSectionsProps {
  section: SettingsSectionId;
  visited: ReadonlySet<SettingsSectionId>;
  /** Hide every pane without unmounting them (mobile settings index). */
  hidden?: boolean;
  bootstrap: Bootstrap | null;
  onRefresh: () => Promise<void>;
  onProvidersDirty: (dirty: boolean) => void;
}

function Pane(props: { visible: boolean; children: JSX.Element }) {
  return (
    <div class="settings-pane" hidden={!props.visible}>
      <Suspense fallback={<SettingsPaneLoading />}>{props.children}</Suspense>
    </div>
  );
}

export function SettingsSections(props: SettingsSectionsProps) {
  const visible = (id: SettingsSectionId) => props.section === id;
  const boot = () => props.bootstrap;

  return (
    <div class="settings-panes" hidden={props.hidden}>
      <Show when={props.visited.has("general")}>
        <Pane visible={visible("general")}>
          <GeneralPage
            workspace={boot()?.workspace ?? ""}
            language={boot()?.language ?? "en"}
            preferences={boot()?.preferences ?? null}
            nodeId={boot()?.nodeId ?? ""}
            dataDir={boot()?.dataDir ?? ""}
            version={boot()?.version ?? ""}
            platform={boot()?.platform ?? ""}
            onRefresh={props.onRefresh}
          />
        </Pane>
      </Show>
      <Show when={props.visited.has("providers")}>
        <Pane visible={visible("providers")}>
          <ProvidersPage
            active={props.section === "providers" && !props.hidden}
            gateway="main"
            onDirtyChange={props.onProvidersDirty}
            onRefresh={props.onRefresh}
          />
        </Pane>
      </Show>
      <Show when={props.visited.has("image-gateway")}>
        <Pane visible={visible("image-gateway")}>
          <ProvidersPage
            active={props.section === "image-gateway" && !props.hidden}
            gateway="image"
            onDirtyChange={props.onProvidersDirty}
            onRefresh={props.onRefresh}
          />
        </Pane>
      </Show>
      <Show when={props.visited.has("image")}>
        <Pane visible={visible("image")}>
          <ImagePage active={props.section === "image" && !props.hidden} />
        </Pane>
      </Show>
      <Show when={props.visited.has("decision-gateway")}>
        <Pane visible={visible("decision-gateway")}>
          <ProvidersPage
            active={props.section === "decision-gateway" && !props.hidden}
            gateway="decision"
            onDirtyChange={props.onProvidersDirty}
            onRefresh={props.onRefresh}
          />
        </Pane>
      </Show>
      <Show when={props.visited.has("decision")}>
        <Pane visible={visible("decision")}>
          <DecisionPage active={props.section === "decision" && !props.hidden} />
        </Pane>
      </Show>
      <Show when={props.visited.has("auxiliary")}>
        <Pane visible={visible("auxiliary")}>
          <AuxiliaryPage providers={boot()?.providers ?? []} />
        </Pane>
      </Show>
      <Show when={props.visited.has("memory")}>
        <Pane visible={visible("memory")}>
          <MemoryPage onRefresh={props.onRefresh} />
        </Pane>
      </Show>
    </div>
  );
}
