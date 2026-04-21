const { withAppDelegate, withDangerousMod } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

const PODS = [
  'FirebaseAuthInterop',
  'FirebaseAppCheckInterop',
  'FirebaseCoreInternal',
  'GoogleUtilities',
  'RecaptchaInterop',
];

function injectPodLines(contents) {
  if (PODS.every((pod) => contents.includes(`pod '${pod}', :modular_headers => true`))) {
    return contents;
  }

  const marker = '  use_expo_modules!';
  const insert = PODS.map((pod) => `  pod '${pod}', :modular_headers => true`).join('\n');

  if (!contents.includes(marker)) {
    throw new Error('Could not find "use_expo_modules!" in ios/Podfile to inject Firebase modular headers.');
  }

  return contents.replace(marker, `${marker}\n${insert}`);
}

function injectPostInstallFirebaseSwiftHeaderCopy(contents) {
  const patchMarker = "copy_line = \"ditto \\\"${DERIVED_SOURCES_DIR}/${PRODUCT_MODULE_NAME}-Swift.h\\\" \\\"${PODS_ROOT}/Headers/Public/FirebaseAuth/FirebaseAuth-Swift.h\\\"\"";
  if (contents.includes(patchMarker)) {
    return contents;
  }

  const postInstallMarker = '  post_install do |installer|';
  const patch = [
    '    installer.pods_project.targets.each do |target|',
    "      next unless target.name == 'FirebaseAuth'",
    '',
    '      target.shell_script_build_phases.each do |phase|',
    "        next unless phase.name == 'Copy generated compatibility header'",
    '',
    "        copy_line = \"ditto \\\"${DERIVED_SOURCES_DIR}/${PRODUCT_MODULE_NAME}-Swift.h\\\" \\\"${PODS_ROOT}/Headers/Public/FirebaseAuth/FirebaseAuth-Swift.h\\\"\"",
    '        unless phase.shell_script.include?(copy_line)',
    '          phase.shell_script = "#{phase.shell_script}\\n#{copy_line}\\n"',
    '        end',
    '      end',
    '    end',
    '',
    '    installer.pods_project.save',
  ].join('\n');

  if (!contents.includes(postInstallMarker)) {
    throw new Error('Could not find post_install block in ios/Podfile to patch FirebaseAuth Swift header copy.');
  }

  return contents.replace(postInstallMarker, `${postInstallMarker}\n${patch}`);
}

function patchAppDelegate(contents) {
  let patched = contents;

  if (patched.includes('import FirebaseCore') && !patched.includes('import FirebaseAuth')) {
    patched = patched.replace('import FirebaseCore', 'import FirebaseCore\nimport FirebaseAuth');
  }

  const goodGeneratedBlock = `// @generated begin @react-native-firebase/auth-openURL - expo prebuild (DO NOT MODIFY)\n    if url.host?.lowercased() == "firebaseauth" {\n      return Auth.auth().canHandle(url)\n    }\n// @generated end @react-native-firebase/auth-openURL`;

  patched = patched.replace(
    /\/\/ @generated begin @react-native-firebase\/auth-openURL - expo prebuild \(DO NOT MODIFY\)\n\s*if url\.host\?\.lowercased\(\) == "firebaseauth" \{\n[\s\S]*?return false\n\s*\}\n\/\/ @generated end @react-native-firebase\/auth-openURL\n?/g,
    '',
  );

  const goodBlockRegex = /\/\/ @generated begin @react-native-firebase\/auth-openURL - expo prebuild \(DO NOT MODIFY\)\n\s*if url\.host\?\.lowercased\(\) == "firebaseauth" \{\n\s*return Auth\.auth\(\)\.canHandle\(url\)\n\s*\}\n\/\/ @generated end @react-native-firebase\/auth-openURL/g;
  const goodMatches = patched.match(goodBlockRegex) || [];

  if (goodMatches.length === 0) {
    patched = patched.replace(
      '    return super.application(app, open: url, options: options) || RCTLinkingManager.application(app, open: url, options: options)',
      `${goodGeneratedBlock}\n    return super.application(app, open: url, options: options) || RCTLinkingManager.application(app, open: url, options: options)`,
    );
  } else if (goodMatches.length > 1) {
    let seen = false;
    patched = patched.replace(goodBlockRegex, (m) => {
      if (!seen) {
        seen = true;
        return m;
      }
      return '';
    });
  }

  return patched;
}

module.exports = function withFirebaseModularHeaders(config) {
  const withPodfilePatched = withDangerousMod(config, [
    'ios',
    async (config) => {
      const iosRoot = config.modRequest.platformProjectRoot;
      const podfilePath = path.join(iosRoot, 'Podfile');
      const podfile = fs.readFileSync(podfilePath, 'utf8');
      const patched = injectPostInstallFirebaseSwiftHeaderCopy(injectPodLines(podfile));
      if (patched !== podfile) {
        fs.writeFileSync(podfilePath, patched);
      }

      return config;
    },
  ]);

  return withAppDelegate(withPodfilePatched, (config) => {
    config.modResults.contents = patchAppDelegate(config.modResults.contents);
    return config;
  });
};
