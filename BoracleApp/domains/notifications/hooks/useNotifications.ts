import { useCallback, useEffect, useRef, useState } from 'react';
import {
  NotificationItem,
  NotificationType,
  NotificationsResponse,
  API_TYPE_TO_APP,
  ApiNotificationType,
} from '../models';
import {
  fetchNotifications,
  fetchUnreadCount,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  deleteNotification,
} from '../notificationService';

const PAGE_SIZE = 20;

/**
 * Normalize notification type from API format to app format
 * API returns: "HEALTH", "DEVICE", "REMINDER", "SYSTEM"
 * App expects: "Health", "Device", "Reminder", "System"
 */
function normalizeNotificationType(apiType: string): NotificationType {
  // Check if it's a valid API type and map it
  const upperType = apiType.toUpperCase() as ApiNotificationType;
  if (upperType in API_TYPE_TO_APP) {
    return API_TYPE_TO_APP[upperType];
  }
  // Fallback for unknown types
  console.warn('[useNotifications] Unknown notification type:', apiType);
  return 'System';
}

/**
 * Normalize a list of notifications from API response
 */
function normalizeNotifications(notifications: NotificationItem[]): NotificationItem[] {
  return notifications.map((n) => ({
    ...n,
    type: normalizeNotificationType(n.type as unknown as string),
  }));
}

export interface UseNotificationsOptions {
  /** Initial type filter */
  initialType?: NotificationType | 'All';
  /** Auto-fetch on mount (default: true) */
  autoFetch?: boolean;
}

export interface UseNotificationsReturn {
  // Data
  notifications: NotificationItem[];
  allNotifications: NotificationItem[];
  selectedType: NotificationType | 'All';
  counts: Record<NotificationType | 'All', number>;
  unreadCount: number;

  // Loading states
  isLoading: boolean;
  isRefreshing: boolean;
  isLoadingMore: boolean;
  hasMore: boolean;

  // Error state
  error: string | null;

  // Pagination
  page: number;
  totalPages: number;
  totalElements: number;

  // Actions
  setSelectedType: (type: NotificationType | 'All') => void;
  markAsRead: (id: number) => Promise<void>;
  markAllAsRead: () => Promise<void>;
  deleteNotification: (id: number) => Promise<void>;
  refresh: () => Promise<void>;
  loadMore: () => Promise<void>;
  clearError: () => void;
  addNotification: (notification: Omit<NotificationItem, 'id' | 'timestamp' | 'isRead'>) => void;
}

export function useNotifications(options: UseNotificationsOptions = {}): UseNotificationsReturn {
  const { initialType = 'All', autoFetch = true } = options;

  // Core state
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [selectedType, setSelectedType] = useState<NotificationType | 'All'>(initialType);
  const [unreadCount, setUnreadCount] = useState(0);

  // Loading states
  const [isLoading, setIsLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);

  // Pagination state
  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [totalElements, setTotalElements] = useState(0);

  // Error state
  const [error, setError] = useState<string | null>(null);

  // Track mounted state to avoid state updates after unmount
  const isMountedRef = useRef(true);
  // Track current type to re-fetch when type changes
  const currentTypeRef = useRef<NotificationType | 'All'>(initialType);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Fetch notifications from API
  const fetchFromApi = useCallback(
    async (pageNum: number, type: NotificationType | 'All', isRefresh = false) => {
      try {
        const response: NotificationsResponse = await fetchNotifications(pageNum, PAGE_SIZE, type);

        if (!isMountedRef.current) return;

        // Normalize notification types from API format to app format
        const normalizedNotifications = normalizeNotifications(response.content);

        if (pageNum === 0) {
          // Fresh fetch or refresh
          setNotifications(normalizedNotifications);
        } else {
          // Load more - append to existing
          setNotifications((prev) => [...prev, ...normalizedNotifications]);
        }

        setTotalPages(response.totalPages);
        setTotalElements(response.totalElements);
        setError(null);
      } catch (err) {
        if (!isMountedRef.current) return;
        const message = err instanceof Error ? err.message : 'Failed to fetch notifications';
        setError(message);
        console.error('[useNotifications] fetch error:', err);
      }
    },
    []
  );

  // Fetch unread count from API
  const fetchUnreadFromApi = useCallback(async () => {
    try {
      const count = await fetchUnreadCount();
      if (!isMountedRef.current) return;
      setUnreadCount(count);
    } catch (err) {
      console.error('[useNotifications] unread count error:', err);
      // Don't set error for unread count failure, just log it
    }
  }, []);

  // Initial load and type change
  useEffect(() => {
    if (!autoFetch) return;

    const loadInitial = async () => {
      setIsLoading(true);
      currentTypeRef.current = selectedType;
      await fetchFromApi(0, selectedType);
      await fetchUnreadFromApi();
      if (isMountedRef.current) {
        setIsLoading(false);
        setPage(0);
      }
    };

    loadInitial();
  }, [selectedType, autoFetch, fetchFromApi, fetchUnreadFromApi]);

  // Compute counts from all loaded notifications (for current type filter)
  // Note: counts shown in tabs should reflect total from API, not just loaded items
  const counts = notifications.reduce(
    (acc, n) => {
      acc['All'] = (acc['All'] || 0) + 1;
      // Normalize type to valid NotificationType before using as key
      const normalizedType = normalizeNotificationType(n.type as unknown as string);
      acc[normalizedType] = (acc[normalizedType] || 0) + 1;
      return acc;
    },
    {} as Record<NotificationType | 'All', number>
  );

  const hasMore = page < totalPages - 1;

  const handleSetSelectedType = useCallback((type: NotificationType | 'All') => {
    if (type === selectedType) return;
    setSelectedType(type);
    setPage(0);
    setNotifications([]);
  }, [selectedType]);

  const markAsRead = useCallback(
    async (id: number) => {
      // Optimistic update
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, isRead: true } : n))
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));

      try {
        await markNotificationAsRead(id);
      } catch (err) {
        console.error('[useNotifications] mark as read error:', err);
        // Revert optimistic update would require knowing previous state
        // For now, just refetch unread count
        fetchUnreadFromApi();
      }
    },
    [fetchUnreadFromApi]
  );

  const markAllAsRead = useCallback(async () => {
    // Optimistic update
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    setUnreadCount(0);

    try {
      await markAllNotificationsAsRead();
    } catch (err) {
      console.error('[useNotifications] mark all as read error:', err);
      fetchUnreadFromApi();
    }
  }, [fetchUnreadFromApi]);

  const deleteNotificationFn = useCallback(
    async (id: number) => {
      // Store notification to check if it was unread for count update
      const deletedNotif = notifications.find((n) => n.id === id);
      const wasUnread = deletedNotif && !deletedNotif.isRead;

      // Optimistic update
      setNotifications((prev) => prev.filter((n) => n.id !== id));
      if (wasUnread) {
        setUnreadCount((prev) => Math.max(0, prev - 1));
      }

      try {
        await deleteNotification(id);
      } catch (err) {
        console.error('[useNotifications] delete error:', err);
        // Revert would need to re-fetch - skip for now
      }
    },
    [notifications]
  );

  const refresh = useCallback(async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    currentTypeRef.current = selectedType;
    await fetchFromApi(0, selectedType, true);
    await fetchUnreadFromApi();
    if (isMountedRef.current) {
      setIsRefreshing(false);
      setPage(0);
    }
  }, [isRefreshing, selectedType, fetchFromApi, fetchUnreadFromApi]);

  const loadMore = useCallback(async () => {
    if (isLoadingMore || !hasMore) return;
    setIsLoadingMore(true);
    const nextPage = page + 1;
    await fetchFromApi(nextPage, selectedType);
    if (isMountedRef.current) {
      setPage(nextPage);
      setIsLoadingMore(false);
    }
  }, [isLoadingMore, hasMore, page, selectedType, fetchFromApi]);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  // Add a new notification (for device connection events)
  const addNotification = useCallback((notification: Omit<NotificationItem, 'id' | 'timestamp' | 'isRead'>) => {
    const newNotification: NotificationItem = {
      ...notification,
      id: Date.now(), // Temporary ID
      timestamp: new Date().toISOString(),
      isRead: false,
    };
    setNotifications((prev) => [newNotification, ...prev]);
    setUnreadCount((prev) => prev + 1);
  }, []);

  return {
    notifications,
    allNotifications: notifications,
    selectedType,
    counts,
    unreadCount,
    isLoading,
    isRefreshing,
    isLoadingMore,
    hasMore,
    error,
    page,
    totalPages,
    totalElements,
    setSelectedType: handleSetSelectedType,
    markAsRead,
    markAllAsRead,
    deleteNotification: deleteNotificationFn,
    refresh,
    loadMore,
    clearError,
    addNotification,
  };
}
