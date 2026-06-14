/**
 * NativeModuleBridge.ts
 * 
 * Utility for safely accessing NativeModules in React Native/Expo.
 * 
 * Problem: Metro bundler attempts to freeze NativeModules properties during bundling,
 * which fails with "TypeError: property is not configurable" because NativeModules
 * properties are read-only and not configurable.
 * 
 * Solution: Use lazy require() inside getters to defer access until runtime,
 * when the native module is actually available.
 */

// Cache for native modules
const moduleCache: Record<string, any> = {};

interface NativeModuleInterface {
  BleModule?: any;
  BackgroundSyncModule?: any;
  HCSyncModule?: any;
  HealthDBModule?: any;
  BluetoothAdapter?: any;
  NativeBleService?: any;
  BoracleDBModule?: any; // iOS native SQLite (LocalPods)
  HealthKitObserverModule?: any; // HKObserverQuery + background delivery
}

/**
 * Get a native module by name with lazy loading.
 * Uses require() to avoid Metro bundler freeze issues.
 */
export function getNativeModule<T = any>(moduleName: keyof NativeModuleInterface): T | undefined {
  if (moduleCache[moduleName] !== undefined) {
    return moduleCache[moduleName];
  }
  
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { NativeModules } = require('react-native');
    const module = NativeModules[moduleName];
    moduleCache[moduleName] = module;
    return module;
  } catch (e) {
    console.warn(`[NativeModuleBridge] Failed to get module ${moduleName}:`, e);
    return undefined;
  }
}

/**
 * Get BleModule (for Android Room database operations)
 */
export function getBleModule() {
  return getNativeModule('BleModule');
}

/**
 * Get BackgroundSyncModule (for WorkManager)
 */
export function getBackgroundSyncModule() {
  return getNativeModule('BackgroundSyncModule');
}

/**
 * Get HCSyncModule (for Health Connect)
 */
export function getHCSyncModule() {
  return getNativeModule('HCSyncModule');
}

/**
 * Get HealthDBModule (for Room DB queries)
 */
export function getHealthDBModule() {
  return getNativeModule('HealthDBModule');
}

/**
 * Get BluetoothAdapter (for Bluetooth state)
 */
export function getBluetoothAdapter() {
  return getNativeModule('BluetoothAdapter');
}

/**
 * Get BoracleDBModule (iOS native SQLite — LocalPods)
 * Android uses BleModule for Room DB; iOS uses BoracleDBModule for SQLite.swift
 */
export function getBoracleDBModule() {
  return getNativeModule('BoracleDBModule');
}

/**
 * Clear the module cache (useful for testing)
 */
export function clearModuleCache() {
  Object.keys(moduleCache).forEach(key => delete moduleCache[key]);
}
