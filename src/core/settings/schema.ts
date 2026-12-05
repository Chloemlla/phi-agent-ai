// Settings information architecture. This module is UI-free: the desktop rail
// and the mobile drill-down list both render this schema, and the scope field
// decides which sections a shell may show at all.

export type SettingsScope = "desktop" | "mobile";
export type SettingsSectionId =
  | "general"
  | "providers"
  | "image-gateway"
  | "image"
  | "decision-gateway"
  | "decision"
  | "auxiliary"
  | "memory";
export type SettingsGroupId = "preferences" | "models" | "data";

export interface SettingsSectionSpec {
  id: SettingsSectionId;
  group: SettingsGroupId;
  label: string;
  description: string;
  /** Sections apply to both shells unless a future feature is end-specific. */
  scope: "all" | SettingsScope;
}

export interface SettingsGroupSpec {
  id: SettingsGroupId;
  label: string;
}

export const SETTINGS_GROUPS: readonly SettingsGroupSpec[] = [
  { id: "preferences", label: "Preferences" },
  { id: "models", label: "Models" },
  { id: "data", label: "Data" },
];

export const SETTINGS_SECTIONS: readonly SettingsSectionSpec[] = [
  {
    id: "general",
    group: "preferences",
    label: "General",
    description: "Workspace, appearance, language and chat input.",
    scope: "all",
  },
  {
    id: "providers",
    group: "models",
    label: "Model providers",
    description: "Endpoints, credentials and the models each provider offers.",
    scope: "all",
  },
  {
    id: "image-gateway",
    group: "models",
    label: "Image gateway",
    description:
      "Endpoints and models available to image generation. Providers here are separate from the chat gateway.",
    scope: "all",
  },
  {
    id: "image",
    group: "models",
    label: "Image generation",
    description: "Let the agent generate images with a model you choose.",
    scope: "all",
  },
  {
    id: "decision-gateway",
    group: "models",
    label: "Decision gateway",
    description:
      "Endpoints and models available to the decision model. Providers here are separate from the chat gateway.",
    scope: "all",
  },
  {
    id: "decision",
    group: "models",
    label: "Decision model",
    description: "Typed judgments for approval triage and long tool output.",
    scope: "all",
  },
  {
    id: "auxiliary",
    group: "models",
    label: "Auxiliary models",
    description: "Small model calls for titles, memory upkeep and summaries.",
    scope: "all",
  },
  {
    id: "memory",
    group: "data",
    label: "Memory",
    description: "Inspect, search and prune what the agent remembers.",
    scope: "all",
  },
];

export function settingsSectionsFor(scope: SettingsScope): SettingsSectionSpec[] {
  return SETTINGS_SECTIONS.filter((section) => section.scope === "all" || section.scope === scope);
}

export function settingsGroupsFor(scope: SettingsScope): SettingsGroupSpec[] {
  const visible = new Set(settingsSectionsFor(scope).map((section) => section.group));
  return SETTINGS_GROUPS.filter((group) => visible.has(group.id));
}

export function settingsSection(id: SettingsSectionId): SettingsSectionSpec {
  const found = SETTINGS_SECTIONS.find((section) => section.id === id);
  if (!found) throw new Error(`Unknown settings section: ${id}`);
  return found;
}
