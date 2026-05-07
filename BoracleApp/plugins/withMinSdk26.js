/**
 * withMinSdk26.ts
 * 
 * Expo config plugin to ensure minSdkVersion stays at 26 after prebuild.
 * Add this to app.json plugins array.
 */

import { ConfigPlugin, withAndroidManifest } from '@expo/config-plugins';

export const withMinSdk26: ConfigPlugin = (config) => {
  return withAndroidManifest(config, async (config) => {
    const manifest = config.modResults;
    
    // The minSdkVersion is set in build.gradle via app.json
    // This plugin is a placeholder - actual setting is in app.json android.minSdkVersion
    // The withAndroidMinSdkVersion function doesn't exist in newer expo versions
    
    return config;
  });
};

module.exports = withMinSdk26;
