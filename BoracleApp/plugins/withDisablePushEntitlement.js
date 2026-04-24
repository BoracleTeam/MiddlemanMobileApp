const { withEntitlementsPlist, withInfoPlist } = require('expo/config-plugins');

function removeRemoteNotificationBackgroundMode(infoPlist) {
  const modes = infoPlist.UIBackgroundModes;
  if (!Array.isArray(modes)) return;
  infoPlist.UIBackgroundModes = modes.filter((mode) => mode !== 'remote-notification');
}

module.exports = function withDisablePushEntitlement(config) {
  const withInfo = withInfoPlist(config, (cfg) => {
    removeRemoteNotificationBackgroundMode(cfg.modResults);
    return cfg;
  });

  return withEntitlementsPlist(withInfo, (cfg) => {
    delete cfg.modResults['aps-environment'];
    delete cfg.modResults['com.apple.developer.aps-environment'];
    return cfg;
  });
};

