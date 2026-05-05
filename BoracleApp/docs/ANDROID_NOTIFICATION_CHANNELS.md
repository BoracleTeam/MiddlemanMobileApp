# Android Notification Channel Configuration

## Overview

Android Notification Channels cho phép bạn cấu hình độ ưu tiên và hành vi của notifications theo từng loại. Điều này đặc biệt quan trọng cho các thông báo sức khỏe (HEALTH_ALERT) cần có độ ưu tiên cao nhất.

## Implementation

### 1. Channel Definitions

App đã được cấu hình với 4 notification channels trong `pushNotificationService.ts`:

| Channel ID | Name | Priority | Use Case |
|------------|------|----------|----------|
| `boracle_health_alerts` | Health Alerts | MAX (High) | Critical health alerts, heartbeat warnings |
| `boracle_device_alerts` | Device Alerts | HIGH | Device disconnection, sync issues |
| `boracle_reminders` | Reminders | DEFAULT | Regular reminders |
| `boracle_fcm_default` | Boracle Notifications | HIGH | General notifications |

### 2. Channel Configuration Details

```typescript
// Health Alerts Channel - HIGHEST PRIORITY
await ExpoNotifications.setNotificationChannelAsync('boracle_health_alerts', {
  name: 'Health Alerts',
  description: 'Critical health alerts and warnings',
  importance: ExpoNotifications.AndroidImportance.MAX,
  vibrationPattern: [0, 500, 200, 500, 200, 500], // Distinct vibration pattern
  sound: 'default',
  enableVibration: true,
  lockscreenVisibility: AndroidVisibility.PUBLIC,
  bypassDnd: true, // Bypass Do Not Disturb for critical alerts
  // Auto-dismiss disabled for critical alerts
});

// Device Alerts Channel
await ExpoNotifications.setNotificationChannelAsync('boracle_device_alerts', {
  name: 'Device Alerts',
  description: 'Device connection and sync alerts',
  importance: ExpoNotifications.AndroidImportance.HIGH,
  vibrationPattern: [0, 250, 250, 250],
  sound: 'default',
  enableVibration: true,
  lockscreenVisibility: AndroidVisibility.PUBLIC,
  bypassDnd: true,
});

// Reminders Channel
await ExpoNotifications.setNotificationChannelAsync('boracle_reminders', {
  name: 'Reminders',
  description: 'Regular reminders and updates',
  importance: ExpoNotifications.AndroidImportance.DEFAULT,
  vibrationPattern: [0, 250, 250, 250],
  sound: 'default',
  enableVibration: true,
  lockscreenVisibility: AndroidVisibility.PUBLIC,
});
```

### 3. Notification Priority Levels

```typescript
// In FCM payload, use the 'priority' field:
const PRIORITY_MAP = {
  'HEALTH': AndroidNotificationPriority.HIGH,
  'DEVICE': AndroidNotificationPriority.HIGH,
  'REMINDER': AndroidNotificationPriority.DEFAULT,
};
```

### 4. AndroidManifest.xml Configuration

Ensure these permissions are in your Android manifest:

```xml
<manifest>
  <!-- Notification permissions -->
  <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
  <uses-permission android:name="android.permission.VIBRATE" />
  <uses-permission android:name="android.permission.RECEIVE_BOOT_COMPLETED" />
  
  <!-- For background notification handling -->
  <uses-permission android:name="android.permission.WAKE_LOCK" />
  
  <application>
    <!-- FCM default notification channel -->
    <meta-data
      android:name="com.google.firebase.messaging.default_notification_channel_id"
      android:value="boracle_fcm_default" />
  </application>
</manifest>
```

### 5. Testing Notification Channels

To test the different channels, send FCM messages with different `notification_priority` values:

```json
// Health Alert (High Priority)
{
  "to": "<device_token>",
  "priority": "high",
  "data": {
    "type": "HEALTH",
    "screen": "HeartRateDetail",
    "params": "{\"recordId\": 123}"
  }
}

// Device Alert
{
  "to": "<device_token>",
  "priority": "high",
  "data": {
    "type": "DEVICE",
    "screen": "Devices"
  }
}

// Reminder (Normal Priority)
{
  "to": "<device_token>",
  "priority": "normal",
  "data": {
    "type": "REMINDER",
    "screen": "Notifications"
  }
}
```

### 6. Customizing Channel Settings at Runtime

Users can customize notification settings per channel:

```typescript
import * as ExpoNotifications from 'expo-notifications';

// Open notification settings for a specific channel
async function openChannelSettings(channelId: string) {
  await ExpoNotifications.presentLocalNotificationAsync({
    title: 'Notification Settings',
    body: `Configure ${channelId} notifications`,
    data: { channelId },
  });
}
```

## Backend FCM Payload Structure

The backend should send FCM notifications with this data structure:

```json
{
  "notification": {
    "title": "Heart Rate Alert",
    "body": "Your heart rate is above normal"
  },
  "data": {
    "type": "HEALTH",
    "screen": "HeartRateDetail",
    "params": "{\"recordId\": \"123\", \"value\": 120}",
    "deviceId": "device-123"
  },
  "android": {
    "notification_priority": "PRIORITY_HIGH",
    "channel_id": "boracle_health_alerts"
  }
}
```

## Important Notes

1. **Channel Creation**: Channels are created once and persist. If you update channel settings, users who have already configured notifications will need to reset them.

2. **Default Channel**: Always specify a default channel ID in AndroidManifest for fallback.

3. **Battery Optimization**: On some devices, aggressive battery optimization may delay notifications. Consider guiding users to whitelist your app.

4. **Testing**: Test on multiple Android versions (8.0+, 10+, 13+) as notification behavior varies.
