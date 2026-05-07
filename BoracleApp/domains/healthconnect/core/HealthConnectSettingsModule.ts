/**
 * HealthConnectSettingsModule - Opens Health Connect app directly via intent.
 */
import { Linking, Platform } from 'react-native';

export async function openHealthConnectSettings(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;

  const deepLinks = [
    'healthconnect://settings',
    'intent://settings#Intent;scheme=healthconnect;package=com.google.android.apps.healthdata;end',
  ];

  for (const url of deepLinks) {
    try {
      const supported = await Linking.canOpenURL(url);
      if (supported) {
        await Linking.openURL(url);
        return true;
      }
    } catch (_) {}
  }

  // Fallback: open HC app main screen
  try {
    await Linking.openURL('healthconnect://');
    return true;
  } catch (_) {}

  // Last fallback: Play Store
  try {
    const storeUrl = 'market://details?id=com.google.android.apps.healthdata';
    await Linking.openURL(storeUrl);
    return true;
  } catch (_) {}

  return false;
}

export async function isHealthConnectInstalled(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  try {
    return await Linking.canOpenURL('healthconnect://');
  } catch {
    return false;
  }
}
