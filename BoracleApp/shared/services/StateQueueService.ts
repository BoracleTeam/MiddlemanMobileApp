/**
 * StateQueueService
 *
 * Example usage of the State Squashing Queue in SyncHubContext.
 *
 * This demonstrates how to use queueStateUpdate for Profile, Settings, and Device updates.
 *
 * Usage:
 *   import { useStateQueue } from '@/shared/services/StateQueueService';
 *
 *   const { queueProfileUpdate, queueSettingsUpdate, queueDeviceUpdate } = useStateQueue();
 *
 *   // When offline, this will queue the update
 *   // When online, this will send immediately
 *   await queueProfileUpdate({ name: 'John', age: 30 });
 */

import { useCallback } from 'react';
import { useSyncHub, type StateQueueKey } from '@/shared/context/SyncHubContext';

/**
 * Hook for queueing state updates (Profile, Settings, Device).
 * Uses the State Squashing Queue from SyncHubContext.
 */
export function useStateQueue() {
  const { queueStateUpdate, networkStatus, getStateQueueSize } = useSyncHub();

  /**
   * Queue a Profile update.
   * When offline: stores in queue (overwrites older profile updates).
   * When online: sends immediately.
   */
  const queueProfileUpdate = useCallback(
    async (profileData: {
      displayName?: string;
      email?: string;
      phone?: string;
      avatar?: string;
      dateOfBirth?: string;
      gender?: string;
      // Add other profile fields as needed
    }) => {
      return queueStateUpdate('UPDATE_PROFILE', profileData);
    },
    [queueStateUpdate]
  );

  /**
   * Queue a Settings update.
   * When offline: stores in queue (overwrites older settings updates).
   * When online: sends immediately.
   */
  const queueSettingsUpdate = useCallback(
    async (settingsData: {
      language?: string;
      theme?: 'light' | 'dark' | 'system';
      notifications?: {
        enabled?: boolean;
        email?: boolean;
        push?: boolean;
      };
      units?: {
        metric?: boolean;
        timezone?: string;
      };
      // Add other settings as needed
    }) => {
      return queueStateUpdate('UPDATE_SETTINGS', settingsData);
    },
    [queueStateUpdate]
  );

  /**
   * Queue a Device status update.
   * When offline: stores in queue (overwrites older device updates).
   * When online: sends immediately.
   */
  const queueDeviceUpdate = useCallback(
    async (deviceData: {
      deviceId?: string;
      deviceName?: string;
      os?: string;
      osVersion?: string;
      appVersion?: string;
      lastSeen?: number;
      // Add other device fields as needed
    }) => {
      return queueStateUpdate('UPDATE_DEVICE', deviceData);
    },
    [queueStateUpdate]
  );

  return {
    queueProfileUpdate,
    queueSettingsUpdate,
    queueDeviceUpdate,
    networkStatus,
    pendingQueueSize: getStateQueueSize(),
  };
}

/**
 * Example: Using the queue in a Profile settings screen
 *
 * ```tsx
 * import { useStateQueue } from '@/shared/services/StateQueueService';
 *
 * function ProfileSettingsScreen() {
 *   const { queueProfileUpdate, networkStatus } = useStateQueue();
 *   const [name, setName] = useState('John');
 *
 *   const handleSave = async () => {
 *     const wasQueued = await queueProfileUpdate({ displayName: name });
 *
 *     if (wasQueued) {
 *       Alert.alert(
 *         'Đã lưu offline',
 *         'Thay đổi sẽ được đồng bộ khi có mạng.'
 *       );
 *     } else {
 *       Alert.alert('Đã lưu', 'Thay đổi đã được đồng bộ ngay.');
 *     }
 *   };
 *
 *   return (
 *     <View>
 *       <Text>Network: {networkStatus}</Text>
 *       <TextInput value={name} onChangeText={setName} />
 *       <Button title="Lưu" onPress={handleSave} />
 *     </View>
 *   );
 * }
 * ```
 */

/**
 * Example: Rapid updates (Squashing)
 *
 * If user changes profile 3 times while offline:
 * 1. queueProfileUpdate({ name: 'John' })   // queued at 10:00:00
 * 2. queueProfileUpdate({ name: 'Jane' })   // queued at 10:00:05 (SQUASHED!)
 * 3. queueProfileUpdate({ name: 'Bob' })    // queued at 10:00:10 (SQUASHED!)
 *
 * When online, only the LAST update { name: 'Bob' } at 10:00:10 is sent.
 * The server receives only 1 request instead of 3.
 */
