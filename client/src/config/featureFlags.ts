function isTruthyFlag(rawValue: string | undefined): boolean {
  if (!rawValue) {
    return false;
  }
  const normalized = rawValue.trim().toLowerCase();
  return ["1", "true", "on", "yes"].includes(normalized);
}

function isEnabled(rawValue: string | undefined, defaultValue: boolean): boolean {
  if (!rawValue) {
    return defaultValue;
  }
  const normalized = rawValue.trim().toLowerCase();
  if (["1", "true", "on", "yes"].includes(normalized)) {
    return true;
  }
  if (["0", "false", "off", "no"].includes(normalized)) {
    return false;
  }
  return defaultValue;
}

export const featureFlags = {
  worldWizardEnabled: isEnabled(import.meta.env.VITE_WORLD_WIZARD_ENABLED, true),
  worldVisEnabled: isEnabled(import.meta.env.VITE_WORLD_VIS_ENABLED, true),
  /**
   * Drama V1 product entry (existing production /drama workspace).
   * Default OFF. Enable with VITE_DRAMA_V1_ENABLED=true for local development.
   * This is a migration boundary flag, not a Phase 1 Creative Workflow completion signal.
   */
  dramaV1Enabled: isTruthyFlag(import.meta.env.VITE_DRAMA_V1_ENABLED),
};
