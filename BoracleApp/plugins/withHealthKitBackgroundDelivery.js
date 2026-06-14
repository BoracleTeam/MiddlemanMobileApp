/**
 * withHealthKitBackgroundDelivery.js
 *
 * Config plugin to add HealthKit background delivery entitlements and BGTaskScheduler
 * identifiers for Apple-compliant background updates.
 *
 * Entitlements:
 * - com.apple.developer.healthkit
 * - com.apple.developer.healthkit.background-delivery
 *
 * BGTaskScheduler identifiers declared in Info.plist:
 * - com.boracle.healthkit.sync.processing  (BGProcessingTask - full sync, ~minutes)
 * - com.boracle.healthkit.sync.refresh     (BGAppRefreshTask - lightweight, ~30s)
 *
 * Reference:
 * https://developer.apple.com/documentation/healthkit/hkhealthstore/enablebackgrounddelivery(for:frequency:withcompletion:)
 * https://developer.apple.com/documentation/backgroundtasks/bgtaskscheduler
 */
const { withEntitlementsPlist, withInfoPlist } = require('expo/config-plugins');

module.exports = function withHealthKitBackgroundDelivery(config) {
  config = withEntitlementsPlist(config, (cfg) => {
    cfg.modResults['com.apple.developer.healthkit'] = true;
    cfg.modResults['com.apple.developer.healthkit.background-delivery'] = true;
    return cfg;
  });

  config = withInfoPlist(config, (cfg) => {
    // Ensure UIBackgroundModes includes modes required by BGTaskScheduler.
    const modes = cfg.modResults.UIBackgroundModes || [];
    cfg.modResults.UIBackgroundModes = [...new Set([...modes, 'fetch', 'processing'])];

    // Declare BGTaskScheduler identifiers (required by iOS before tasks can be scheduled)
    const existing = cfg.modResults.BGTaskSchedulerPermittedIdentifiers || [];
    const needed = [
      'com.boracle.healthkit.sync.processing',
      'com.boracle.healthkit.sync.refresh',
    ];
    const merged = [...new Set([...existing, ...needed])];
    cfg.modResults.BGTaskSchedulerPermittedIdentifiers = merged;

    return cfg;
  });

  return config;
};
