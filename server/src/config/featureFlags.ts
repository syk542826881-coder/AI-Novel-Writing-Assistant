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

/**
 * Runtime feature flags. Values are read on access so process-level tests
 * can change env between createApp() calls without module cache tricks.
 */
export const featureFlags = {
  get worldWizardEnabled(): boolean {
    return isEnabled(process.env.WORLD_WIZARD_ENABLED, true);
  },
  get worldVisEnabled(): boolean {
    return isEnabled(process.env.WORLD_VIS_ENABLED, true);
  },
  get worldGraphEnabled(): boolean {
    return isEnabled(process.env.WORLD_GRAPH_ENABLED, false);
  },
  /**
   * Drama V1 product entry gate for existing production /api/drama routes.
   * Default OFF. Enable with DRAMA_V1_ENABLED=true for local development.
   * Does not implement Phase 1 Creative Workflow; it only mounts the pre-migration API surface.
   */
  get dramaV1Enabled(): boolean {
    return isTruthyFlag(process.env.DRAMA_V1_ENABLED);
  },
};
