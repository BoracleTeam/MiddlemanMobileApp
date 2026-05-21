/**
 * HealthConnectTypes.ts
 * Shared types for Health Connect integration.
 * 
 * Note: Data is read from native Health Connect SDK and stored in Room DB.
 * This file only contains TypeScript types for UI components.
 */

export type HealthConnectMetric =
  // Vitals
  | { type: "HEART_RATE"; value: number; unit: string; timestamp: number; source?: string }
  | { type: "RESTING_HEART_RATE"; value: number; unit: string; timestamp: number; source?: string }
  | { type: "BLOOD_PRESSURE"; value: number; unit: string; timestamp: number; source?: string; systolicValue?: number; diastolicValue?: number }
  | { type: "OXYGEN_SATURATION"; value: number; unit: string; timestamp: number; source?: string }
  | { type: "BODY_TEMPERATURE"; value: number; unit: string; timestamp: number; source?: string }
  | { type: "RESPIRATORY_RATE"; value: number; unit: string; timestamp: number; source?: string }
  // Body Measurement
  | { type: "WEIGHT"; value: number; unit: string; timestamp: number; source?: string }
  | { type: "HEIGHT"; value: number; unit: string; timestamp: number; source?: string }
  | { type: "BODY_FAT"; value: number; unit: string; timestamp: number; source?: string }
  | { type: "BASAL_METABOLIC_RATE"; value: number; unit: string; timestamp: number; source?: string }
  // Activity
  | { type: "STEPS"; value: number; unit: string; timestamp: number; source?: string }
  | { type: "DISTANCE"; value: number; unit: string; timestamp: number; source?: string }
  | { type: "ACTIVE_CALORIES"; value: number; unit: string; timestamp: number; source?: string }
  | { type: "FLOORS_CLIMBED"; value: number; unit: string; timestamp: number; source?: string }
  // Sleep
  | { type: "SLEEP"; value: number; unit: string; timestamp: number; source?: string; sleepStage?: string }
  // Nutrition
  | { type: "HYDRATION"; value: number; unit: string; timestamp: number; source?: string };

export type SyncStatus = "idle" | "syncing" | "success" | "error";
