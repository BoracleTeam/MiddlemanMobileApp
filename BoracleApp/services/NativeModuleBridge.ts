/**
 * NativeModuleBridge.ts
 * 
 * Utility for safely accessing NativeModules in React Native/Expo.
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
  DataModule?: any;
}

/**
 * Get a native module by name with lazy loading.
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
 * Get DataModule (for Room DB CRUD operations)
 */
export function getDataModule() {
  return getNativeModule('DataModule');
}

/**
 * Clear the module cache (useful for testing)
 */
export function clearModuleCache() {
  Object.keys(moduleCache).forEach(key => delete moduleCache[key]);
}
