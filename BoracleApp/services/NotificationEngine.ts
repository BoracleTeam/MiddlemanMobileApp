/**
 * NotificationEngine.ts
 * Stub version
 */

export type NotificationPriority = 'low' | 'normal' | 'high' | 'urgent';
export type NotificationChannel = 'device' | 'sync' | 'alert' | 'system';
export type NotificationAction = { id: string; label: string; action: string };

export interface Notification {
  id: string;
  title: string;
  body: string;
  channel: NotificationChannel;
  priority: NotificationPriority;
  actions?: NotificationAction[];
  data?: any;
  timestamp: number;
}

export interface NotificationPayload {
  title: string;
  body: string;
  data?: Record<string, any>;
  channel?: NotificationChannel;
  priority?: NotificationPriority;
}

class NotificationEngineStub {
  async initialize(): Promise<void> {
    console.log('[NotificationEngine] Stub init');
  }

  async show(payload: NotificationPayload): Promise<string> {
    console.log('[NotificationEngine] show stub:', payload.title);
    return `stub-${Date.now()}`;
  }

  async cancel(id: string): Promise<void> {
    console.log('[NotificationEngine] cancel stub:', id);
  }

  async cancelAll(): Promise<void> {
    console.log('[NotificationEngine] cancelAll stub');
  }

  async getDelivered(): Promise<Notification[]> {
    return [];
  }

  onForeground(callback: (payload: NotificationPayload) => void): () => void {
    return () => {};
  }
}

export const notificationEngine = new NotificationEngineStub();

export const NOTIFICATION_TEMPLATES = {
  SYNC_COMPLETE: { title: 'Sync Complete', body: 'Your data has been synced.', channel: 'sync' as NotificationChannel },
  SYNC_FAILED: { title: 'Sync Failed', body: 'Failed to sync data. Please try again.', channel: 'sync' as NotificationChannel },
  LOW_BATTERY: { title: 'Low Battery', body: 'Device battery is low.', channel: 'device' as NotificationChannel },
  ABNORMAL_HEART_RATE: { title: 'Abnormal Heart Rate', body: 'Unusual heart rate detected.', channel: 'alert' as NotificationChannel },
} as const;
