/**
 * Local Resolution Policy Engine
 *
 * Replicates the 5-rule conflict resolution pipeline from BoraclePlatform's
 * MetricResolutionPolicyService.java.
 *
 * When multiple sources report different values within the same 30-second
 * conflict window, this engine decides which value wins (mirrors BE logic).
 *
 * The 5 rules (in priority order):
 *  1. CriticalOverrideRule   (Order 10) — CRITICAL values always win
 *  2. SourcePriorityRule     (Order 20) — Higher-priority source wins
 *  3. DataQualityRule        (Order 30) — Higher confidence score wins
 *  4. AntiSpikeAndPersistenceRule (Order 40) — Reject spikes, keep stable readings
 *  5. RecencyRule            (Order 50) — More recent wins
 *
 * Reference:
 *  - BoraclePlatform/storage-service/.../MetricResolutionPolicyService.java
 *  - BoraclePlatform/storage-service/.../policy/ResolutionPolicyRuntimeService.java
 *  - BoraclePlatform/storage-service/.../policy/AntiSpikeAndPersistenceRule.java
 *  - BoraclePlatform/storage-service/.../policy/SourcePriorityRule.java
 *  - BoraclePlatform/storage-service/.../policy/CriticalOverrideRule.java
 */

// ─── Data Types ────────────────────────────────────────────────────────────────

export type SourceLabel =
  | 'MEDICAL_DEVICE'
  | 'CERTIFIED_WEARABLE'
  | 'BLE'
  | 'POLAR'
  | 'WAHOO'
  | 'WEARABLE'
  | 'HEALTH_KIT'
  | 'HEALTH_CONNECT'
  | 'MANUAL'
  | 'UNKNOWN';

export interface ResolutionPoint {
  value: number;
  timestamp: number;
  source: SourceLabel;
  confidenceScore: number | null;
  quality: string | null;
  metricKey: string;
}

// ─── Metric Key Normalization ─────────────────────────────────────────────────

/**
 * Converts PascalCase metric keys (used by mobile) to snake_case
 * for config lookup (BE-style keys).
 * Also handles snake_case → snake_case passthrough.
 */
function toSnakeCase(key: string): string {
  const lower = (key ?? '').toLowerCase().trim();
  const directMap: Record<string, string> = {
    heart_rate: 'heart_rate',
    resting_heart_rate: 'resting_heart_rate',
    walking_heart_rate_average: 'walking_heart_rate_average',
    heart_rate_variability_sdnn: 'heart_rate_variability_sdnn',
    hrv_rmssd: 'hrv_rmssd',
    hrv_sdnn: 'hrv_sdnn',
    spo2: 'spo2',
    oxygen_saturation: 'spo2',
    blood_pressure: 'blood_pressure',
    blood_pressure_systolic: 'systolic_bp',
    systolic_bp: 'systolic_bp',
    systolic: 'systolic_bp',
    blood_pressure_diastolic: 'diastolic_bp',
    diastolic_bp: 'diastolic_bp',
    diastolic: 'diastolic_bp',
    temperature: 'temperature',
    body_temperature: 'temperature',
    skin_temperature: 'temperature',
    blood_glucose: 'blood_glucose',
    weight: 'weight',
    height: 'height',
    body_mass_index: 'bmi',
    bmi: 'bmi',
    lean_body_mass: 'lean_body_mass',
    body_fat_percentage: 'body_fat_percentage',
    step_count: 'steps',
    steps: 'steps',
    respiration_rate: 'respiratory_rate',
    respiratory_rate: 'respiratory_rate',
    breathing_rate: 'respiratory_rate',
    active_energy_burned: 'active_energy_burned',
    exercise_energy: 'active_energy_burned',
    distance_walking_running: 'distance_walking_running',
    distance_cycling: 'distance_cycling',
    flights_climbed: 'flights_climbed',
    basal_energy_burned: 'basal_energy_burned',
    exercise_time: 'exercise_time',
    cycling_power: 'cycling_power',
    sleep_hours: 'sleep_hours',
    sleep_duration: 'sleep_duration',
    heart_rate_variability: 'heart_rate_variability_sdnn',
  };

  // PascalCase → snake_case conversion for unmapped keys
  if (!directMap[lower]) {
    return lower
      .replace(/([a-z])([A-Z])/g, '$1_$2')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
      .toLowerCase();
  }
  return directMap[lower];
}

export interface ResolutionContext {
  metricKey: string;
  currentWinner: ResolutionPoint;
  candidate: ResolutionPoint;
  previousStable: ResolutionPoint | null;
  recentSimilarCount: number;
  windowSeconds: number;
  lookbackSeconds: number;
  maxRelativeChange: number;
  minPersistentCount: number;
  sourcePriority: Record<string, number>;
}

export type ResolutionDecision =
  | { action: 'REPLACE'; reason: string }
  | { action: 'KEEP'; reason: string };

// ─── Policy Configuration ──────────────────────────────────────────────────────

export const LOCAL_RESOLUTION_CONFIG = {
  conflictWindowSeconds: 30,
  persistenceLookbackSeconds: 300,
  minPersistentCount: 2,

  /**
   * Per-metric anti-spike thresholds (% change from baseline before flagged as spike).
   * Values confirmed by BE config are marked (BE). Extra entries not in BE config
   * are marked (EXT) — conservative estimates for metrics not explicitly configured.
   *
   * BE source: ResolutionPolicyRuntimeService.java max-relative-change-by-metric
   */
  maxRelativeChangeByMetric: {
    // Confirmed by BE config
    heart_rate:     0.35, // BE
    spo2:           0.08, // BE
    systolic_bp:    0.30, // BE
    diastolic_bp:   0.30, // BE
    weight:         0.20, // BE
    // Extra entries (conservative estimates for unconfigured metrics)
    resting_heart_rate:           0.30, // EXT — less variable than active HR
    walking_heart_rate_average:   0.40, // EXT — more variable during activity
    temperature:                0.10, // EXT
    blood_glucose:              0.40, // EXT
    heart_rate_variability_sdnn: 0.50, // EXT
  } as Record<string, number>,

  defaultMaxRelativeChange: 1.0, // BE confirmed

  /**
   * Per-metric similarity tolerance (absolute bounds for counting "similar" points).
   * Used by BE's countRecentSimilarPoints to determine if a reading is consistent
   * with the user's baseline (within this ± band).
   *
   * Format: [minAbs, percentRatio]
   * Bounds: |value - candidate| <= max(minAbs, |candidate| * percentRatio)
   */
  similarityToleranceByMetric: {
    heart_rate:         [3.0,   0.10],
    spo2:               [1.0,   0.03],
    systolic_bp:        [5.0,   0.08],
    diastolic_bp:      [3.0,   0.08],
    temperature:        [0.5,   0.05],
    blood_glucose:      [10.0,  0.10],
    weight:             [0.3,   0.02],
    bmi:                [0.5,   0.05],
  } as Record<string, [number, number]>,

  defaultSimilarityTolerance: [0.5, 0.15] as [number, number],

  criticalThresholds: {
    heart_rate: { high: 140, low: 40 },
    spo2: { high: null, low: 90 },
    systolic_bp: { high: 180, low: 70 },
    diastolic_bp: { high: 120, low: null },
    temperature: { high: null, low: null },
  } as Record<string, { high: number | null; low: number | null }>,

  /**
   * Source priority scores. Higher = more trusted.
   * Mirrors BE ResolutionPolicyRuntimeService.getSourcePriority().
   *
   * Priority (high → low):
   *  MEDICAL_DEVICE      120 — ECG, hospital-grade
   *  CERTIFIED_WEARABLE 110 — FDA-cleared wearables
   *  BLE                 100 — Direct BLE connection (Polar H10, etc.)
   *  WEARABLE            90  — Other known wearables
   *  HEALTH_KIT          80  — Apple HealthKit
   *  HEALTH_CONNECT      70  — Google Health Connect
   *  MANUAL              40  — User-entered values
   *  UNKNOWN              0  — Unrecognized sources
   */
  sourcePriority: {
    MEDICAL_DEVICE: 120,
    CERTIFIED_WEARABLE: 110,
    POLAR: 100,
    WAHOO: 100,
    BLE: 100,
    WEARABLE: 90,
    HEALTH_KIT: 80,
    HEALTH_CONNECT: 70,
    MANUAL: 40,
    UNKNOWN: 0,
  } as Record<SourceLabel, number>,
};

// ─── Rule Implementations ──────────────────────────────────────────────────────

function criticalOverrideRule(ctx: ResolutionContext): ResolutionDecision | null {
  // Normalize metricKey to snake_case for config lookup
  const snakeMetric = toSnakeCase(ctx.metricKey);
  const thresholds = LOCAL_RESOLUTION_CONFIG.criticalThresholds[snakeMetric];
  if (!thresholds) return null;

  const currentVal = ctx.currentWinner.value;
  const candidateVal = ctx.candidate.value;

  const currentCritical =
    (thresholds.high !== null && currentVal >= thresholds.high) ||
    (thresholds.low !== null && currentVal <= thresholds.low);

  const candidateCritical =
    (thresholds.high !== null && candidateVal >= thresholds.high) ||
    (thresholds.low !== null && candidateVal <= thresholds.low);

  if (currentCritical === candidateCritical) return null;

  if (candidateCritical) {
    return { action: 'REPLACE', reason: 'CRITICAL_OVERRIDE' };
  }
  return { action: 'KEEP', reason: 'CRITICAL_OVERRIDE' };
}

function sourcePriorityRule(ctx: ResolutionContext): ResolutionDecision | null {
  // When BOTH sides have non-null confidence scores, skip source priority
  // and let DataQualityRule decide (matches BE SourcePriorityRule lines 17-20)
  if (
    ctx.currentWinner.confidenceScore != null &&
    ctx.candidate.confidenceScore != null
  ) {
    return null;
  }

  const currentPriority =
    LOCAL_RESOLUTION_CONFIG.sourcePriority[ctx.currentWinner.source] ?? 0;
  const candidatePriority =
    LOCAL_RESOLUTION_CONFIG.sourcePriority[ctx.candidate.source] ?? 0;

  if (candidatePriority === currentPriority) return null;

  return candidatePriority > currentPriority
    ? { action: 'REPLACE', reason: 'SOURCE_PRIORITY' }
    : { action: 'KEEP', reason: 'SOURCE_PRIORITY' };
}

function dataQualityRule(ctx: ResolutionContext): ResolutionDecision | null {
  // Both must have non-null confidence scores to trigger this rule.
  // If both are null → defer (both treated as 0.5 by BE, equivalent to no opinion).
  if (
    ctx.currentWinner.confidenceScore == null &&
    ctx.candidate.confidenceScore == null
  ) {
    return null;
  }

  // BE DEFAULT_CONFIDENCE_SCORE = 0.5 — treat null as 0.5
  const currentScore  = ctx.currentWinner.confidenceScore ?? 0.5;
  const candidateScore = ctx.candidate.confidenceScore ?? 0.5;

  if (candidateScore === currentScore) return null;

  return candidateScore > currentScore
    ? { action: 'REPLACE', reason: 'DATA_QUALITY' }
    : { action: 'KEEP', reason: 'DATA_QUALITY' };
}

function antiSpikeAndPersistenceRule(ctx: ResolutionContext): ResolutionDecision | null {
  if (
    !ctx.previousStable ||
    !Number.isFinite(ctx.previousStable.value) ||
    !Number.isFinite(ctx.currentWinner.value) ||
    !Number.isFinite(ctx.candidate.value)
  ) {
    return null;
  }

  // Normalize metricKey to snake_case for config lookup
  const snakeMetric = toSnakeCase(ctx.metricKey);
  const maxRelChange =
    LOCAL_RESOLUTION_CONFIG.maxRelativeChangeByMetric[snakeMetric] ??
    LOCAL_RESOLUTION_CONFIG.defaultMaxRelativeChange;

  const baseline = ctx.previousStable.value;

  function relativeChange(value: number): number {
    const denominator = Math.max(Math.abs(baseline), 0.000001);
    return Math.abs(value - baseline) / denominator;
  }

  const currentDelta = relativeChange(ctx.currentWinner.value);
  const candidateDelta = relativeChange(ctx.candidate.value);

  const currentSpike = currentDelta > maxRelChange;
  const candidateSpike = candidateDelta > maxRelChange;

  if (currentSpike === candidateSpike) return null;

  // If candidate is a spike but we have enough persistent similar readings, keep it
  if (candidateSpike && ctx.recentSimilarCount >= LOCAL_RESOLUTION_CONFIG.minPersistentCount) {
    return { action: 'REPLACE', reason: 'PERSISTENCE_OVERRIDE' };
  }

  return candidateSpike
    ? { action: 'KEEP', reason: 'ANTI_SPIKE' }
    : { action: 'REPLACE', reason: 'ANTI_SPIKE' };
}

function recencyRule(ctx: ResolutionContext): ResolutionDecision | null {
  // When all previous rules defer, BE compares timestamps: more recent wins.
  // This is the true RecencyRule (Order 50) — not just a default KEEP.
  const currentTs  = ctx.currentWinner.timestamp;
  const candidateTs = ctx.candidate.timestamp;

  if (candidateTs > currentTs) {
    return { action: 'REPLACE', reason: 'RECENCY' };
  }
  if (candidateTs < currentTs) {
    return { action: 'KEEP', reason: 'RECENCY' };
  }
  return null; // same timestamp — defer
}

// ─── Main Resolution Decision Function ────────────────────────────────────────

/**
 * Resolves a conflict between two data points within a time window.
 * Returns a decision indicating whether to REPLACE the current winner
 * with the candidate, or to KEEP the current winner.
 *
 * Rules are evaluated in order (same as BE):
 *  1. CriticalOverrideRule → decides immediately
 *  2. SourcePriorityRule  → decides if priorities differ
 *  3. DataQualityRule     → decides if confidence scores differ
 *  4. AntiSpikeAndPersistenceRule → decides if one is a spike
 *  5. RecencyRule (fallback) → defaults to KEEP
 */
export function resolveConflict(
  currentWinner: ResolutionPoint,
  candidate: ResolutionPoint,
  previousStable: ResolutionPoint | null,
  recentSimilarCount: number,
  metricKey: string,
): ResolutionDecision {
  const ctx: ResolutionContext = {
    metricKey,
    currentWinner,
    candidate,
    previousStable,
    recentSimilarCount,
    windowSeconds: LOCAL_RESOLUTION_CONFIG.conflictWindowSeconds,
    lookbackSeconds: LOCAL_RESOLUTION_CONFIG.persistenceLookbackSeconds,
    maxRelativeChange:
      LOCAL_RESOLUTION_CONFIG.maxRelativeChangeByMetric[metricKey] ??
      LOCAL_RESOLUTION_CONFIG.defaultMaxRelativeChange,
    minPersistentCount: LOCAL_RESOLUTION_CONFIG.minPersistentCount,
    sourcePriority: LOCAL_RESOLUTION_CONFIG.sourcePriority,
  };

  const rules = [
    { name: 'CriticalOverride', fn: criticalOverrideRule },
    { name: 'SourcePriority', fn: sourcePriorityRule },
    { name: 'DataQuality', fn: dataQualityRule },
    { name: 'AntiSpike', fn: antiSpikeAndPersistenceRule },
    { name: 'Recency', fn: recencyRule },
  ];

  for (const rule of rules) {
    const decision = rule.fn(ctx);
    if (decision) {
      return decision;
    }
  }

  // Default: keep current winner (RecencyRule fallback)
  return { action: 'KEEP', reason: 'RECENCY' };
}

/**
 * Counts how many points in the lookback window are "similar"
 * to the given value, using absolute ± tolerance bands.
 *
 * Mirrors BE's StorageService.countRecentSimilarPoints():
 *  |value - candidate| <= max(minAbsTolerance, |candidate| * toleranceRatio)
 *
 * Used by AntiSpikeAndPersistenceRule to determine if a spike
 * should be persisted based on prior consistency.
 */
export function countRecentSimilarPoints(
  values: ResolutionPoint[],
  metricKey: string,
  currentValue: number,
  _lookbackMs: number,
): number {
  // Normalize metricKey to snake_case for config lookup
  const snakeMetric = toSnakeCase(metricKey);
  const tolConfig =
    LOCAL_RESOLUTION_CONFIG.similarityToleranceByMetric[snakeMetric] ??
    LOCAL_RESOLUTION_CONFIG.defaultSimilarityTolerance;

  const [minAbs, percentRatio] = tolConfig;

  return values.filter((pt) => {
    if (!Number.isFinite(pt.value)) return false;
    const delta = Math.abs(pt.value - currentValue);
    // BE: max(minAbs, |candidate| * percentRatio)
    const tolerance = Math.max(minAbs, Math.abs(currentValue) * percentRatio);
    return delta <= tolerance;
  }).length;
}
