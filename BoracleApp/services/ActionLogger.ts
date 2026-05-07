/**
 * ActionLogger.ts
 *
 * Hộp đen ghi lại mọi hành động của user và hệ thống.
 *
 * Features:
 * 1. Ghi lại user actions (click, toggle, navigate)
 * 2. Ghi lại system actions (sync, connect, error)
 * 3. Ghi lại performance metrics
 * 4. Lưu local và upload khi có mạng
 *
 * Usage:
 * ```typescript
 * import { actionLogger } from '@/services/ActionLogger';
 *
 * // Log user action
 * actionLogger.logUserAction('device:connect', { deviceId: 'XX:XX' });
 *
 * // Log system action
 * actionLogger.logSystemAction('sync:start', { records: 50 });
 *
 * // Log performance
 * actionLogger.logPerformance('ble:read', 150); // 150ms
 *
 * // View recent logs
 * const logs = actionLogger.getRecentLogs(20);
 * ```
 */

import { Platform } from 'react-native';
import { offlineQueue } from './OfflineQueueManager';
import { systemServicesStore } from '@/shared/storage/SystemServicesStore';

// ─── Types ────────────────────────────────────────────────────────────────────

export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'critical';
export type LogCategory = 'user_action' | 'system' | 'performance' | 'error' | 'network';

export interface LogEntry {
  id: string;
  timestamp: number;
  level: LogLevel;
  category: LogCategory;
  action: string;
  data?: Record<string, any>;
  duration?: number; // ms, for performance logs
  error?: {
    message: string;
    stack?: string;
  };
  metadata?: {
    deviceId?: string;
    userId?: string;
    sessionId?: string;
    appVersion?: string;
    os?: string;
    [key: string]: any;
  };
}

export interface LogFilter {
  level?: LogLevel;
  category?: LogCategory;
  action?: string;
  fromTimestamp?: number;
  toTimestamp?: number;
  limit?: number;
}

export interface LogStats {
  totalLogs: number;
  byLevel: Record<LogLevel, number>;
  byCategory: Record<LogCategory, number>;
  recentErrors: number;
  oldestLog: number;
  newestLog: number;
}

// ─── Event Types for Action Logger ────────────────────────────────────────────

type LogCallback = (entry: LogEntry) => void;

// ─── Constants ────────────────────────────────────────────────────────────────

const MAX_LOCAL_LOGS = 1000;

// ─── Action Logger ────────────────────────────────────────────────────────────

class ActionLogger {
  private logs: LogEntry[] = [];
  private listeners: Set<LogCallback> = new Set();
  private sessionId: string;
  private isEnabled: boolean = true;
  private savedIds: Set<string> = new Set();

  constructor() {
    this.sessionId = this._generateSessionId();
    this._loadFromStorage();
  }

  /**
   * Log a user action
   */
  logUserAction(action: string, data?: Record<string, any>): void {
    this._log({
      level: 'info',
      category: 'user_action',
      action,
      data,
    });
  }

  /**
   * Log a system action
   */
  logSystemAction(action: string, data?: Record<string, any>): void {
    this._log({
      level: 'info',
      category: 'system',
      action,
      data,
    });
  }

  /**
   * Log performance metric
   */
  logPerformance(action: string, durationMs: number, data?: Record<string, any>): void {
    this._log({
      level: 'info',
      category: 'performance',
      action,
      data,
      duration: durationMs,
    });
  }

  /**
   * Log an error
   */
  logError(action: string, error: Error | string, data?: Record<string, any>): void {
    const errorObj = typeof error === 'string'
      ? { message: error }
      : { message: error.message, stack: error.stack };

    this._log({
      level: 'error',
      category: 'error',
      action,
      data,
      error: errorObj,
    });
  }

  /**
   * Log a warning
   */
  logWarning(action: string, message: string, data?: Record<string, any>): void {
    this._log({
      level: 'warn',
      category: 'system',
      action,
      data: { ...data, message },
    });
  }

  /**
   * Log critical event
   */
  logCritical(action: string, data?: Record<string, any>): void {
    this._log({
      level: 'critical',
      category: 'error',
      action,
      data,
    });
  }

  /**
   * Log network request/response
   */
  logNetwork(action: string, request: any, response?: any, durationMs?: number): void {
    this._log({
      level: response?.error ? 'error' : 'info',
      category: 'network',
      action,
      data: {
        request: this._sanitizeForLog(request),
        response: this._sanitizeForLog(response),
      },
      duration: durationMs,
    });
  }

  /**
   * Subscribe to new logs
   */
  onLog(callback: LogCallback): () => void {
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }

  /**
   * Get recent logs
   */
  getRecentLogs(count: number = 50, filter?: LogFilter): LogEntry[] {
    let filtered = [...this.logs];

    if (filter) {
      if (filter.level) {
        filtered = filtered.filter(l => l.level === filter.level);
      }
      if (filter.category) {
        filtered = filtered.filter(l => l.category === filter.category);
      }
      if (filter.action) {
        filtered = filtered.filter(l => l.action.includes(filter.action!));
      }
      if (filter.fromTimestamp) {
        filtered = filtered.filter(l => l.timestamp >= filter.fromTimestamp!);
      }
      if (filter.toTimestamp) {
        filtered = filtered.filter(l => l.timestamp <= filter.toTimestamp!);
      }
    }

    return filtered.slice(-count);
  }

  /**
   * Get logs by category
   */
  getLogsByCategory(category: LogCategory, limit: number = 100): LogEntry[] {
    return this.logs.filter(l => l.category === category).slice(-limit);
  }

  /**
   * Get logs by level
   */
  getLogsByLevel(level: LogLevel, limit: number = 100): LogEntry[] {
    return this.logs.filter(l => l.level === level).slice(-limit);
  }

  /**
   * Get error logs
   */
  getErrorLogs(limit: number = 50): LogEntry[] {
    return this.logs
      .filter(l => l.level === 'error' || l.level === 'critical')
      .slice(-limit);
  }

  /**
   * Get performance logs
   */
  getPerformanceLogs(limit: number = 100): LogEntry[] {
    return this.logs
      .filter(l => l.category === 'performance')
      .slice(-limit);
  }

  /**
   * Get statistics
   */
  getStats(): LogStats {
    const byLevel: Record<LogLevel, number> = {
      debug: 0, info: 0, warn: 0, error: 0, critical: 0,
    };
    const byCategory: Record<LogCategory, number> = {
      user_action: 0, system: 0, performance: 0, error: 0, network: 0,
    };

    let recentErrors = 0;
    const oneDayAgo = Date.now() - 24 * 60 * 60 * 1000;

    this.logs.forEach(log => {
      byLevel[log.level]++;
      byCategory[log.category]++;

      if ((log.level === 'error' || log.level === 'critical') && log.timestamp > oneDayAgo) {
        recentErrors++;
      }
    });

    return {
      totalLogs: this.logs.length,
      byLevel,
      byCategory,
      recentErrors,
      oldestLog: this.logs[0]?.timestamp ?? 0,
      newestLog: this.logs[this.logs.length - 1]?.timestamp ?? 0,
    };
  }

  /**
   * Search logs
   */
  search(query: string, limit: number = 50): LogEntry[] {
    const lowerQuery = query.toLowerCase();
    return this.logs
      .filter(log =>
        log.action.toLowerCase().includes(lowerQuery) ||
        JSON.stringify(log.data || {}).toLowerCase().includes(lowerQuery) ||
        log.error?.message.toLowerCase().includes(lowerQuery)
      )
      .slice(-limit);
  }

  /**
   * Clear old logs
   */
  clearOldLogs(olderThanMs: number = 7 * 24 * 60 * 60 * 1000): number {
    const cutoff = Date.now() - olderThanMs;
    const beforeCount = this.logs.length;

    this.logs = this.logs.filter(log => log.timestamp >= cutoff);

    console.log(`[ActionLogger] Cleared ${beforeCount - this.logs.length} old logs`);
    this._saveToStorage();

    return beforeCount - this.logs.length;
  }

  /**
   * Clear all logs
   */
  clearAll(): void {
    this.logs = [];
    this.savedIds.clear();
    console.log('[ActionLogger] Cleared all logs');
  }

  /**
   * Enable/disable logging
   */
  setEnabled(enabled: boolean): void {
    this.isEnabled = enabled;
    console.log(`[ActionLogger] Logging ${enabled ? 'enabled' : 'disabled'}`);
  }

  /**
   * Get session ID
   */
  getSessionId(): string {
    return this.sessionId;
  }

  /**
   * Start new session
   */
  startNewSession(): void {
    this.sessionId = this._generateSessionId();
    console.log(`[ActionLogger] New session started: ${this.sessionId}`);
  }

  /**
   * Export logs as JSON
   */
  exportLogs(filter?: LogFilter): string {
    const logs = filter ? this.getRecentLogs(10000, filter) : this.logs;
    return JSON.stringify({
      sessionId: this.sessionId,
      exportedAt: new Date().toISOString(),
      count: logs.length,
      logs,
    }, null, 2);
  }

  // ─── Private Methods ───────────────────────────────────────────────────────

  private _log(entry: Omit<LogEntry, 'id' | 'timestamp' | 'metadata'>): void {
    if (!this.isEnabled) return;

    const fullEntry: LogEntry = {
      id: `log_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      timestamp: Date.now(),
      level: entry.level,
      category: entry.category,
      action: entry.action,
      data: entry.data,
      duration: entry.duration,
      error: entry.error,
      metadata: {
        sessionId: this.sessionId,
        appVersion: this._getAppVersion(),
        os: Platform.OS,
      },
    };

    // Add to memory
    this.logs.push(fullEntry);

    // Trim if too many
    if (this.logs.length > MAX_LOCAL_LOGS) {
      this.logs = this.logs.slice(-MAX_LOCAL_LOGS);
    }

    // Save to storage periodically
    if (this.logs.length % 10 === 0) {
      this._saveToStorage();
    }

    // Notify listeners
    this.listeners.forEach(cb => cb(fullEntry));

    // Log to console in debug mode
    this._consoleLog(fullEntry);
  }

  private _consoleLog(entry: LogEntry): void {
    const prefix = `[${entry.category}] ${entry.action}`;
    const data = entry.data || {};

    switch (entry.level) {
      case 'critical':
        console.error(`🔴 CRITICAL: ${prefix}`, data);
        break;
      case 'error':
        console.error(`🔴 ERROR: ${prefix}`, data);
        break;
      case 'warn':
        console.warn(`🟡 WARN: ${prefix}`, data);
        break;
      case 'info':
        if (entry.category === 'performance') {
          console.log(`🔵 PERF: ${prefix} (${entry.duration}ms)`);
        } else {
          console.log(`🔵 INFO: ${prefix}`, data);
        }
        break;
      case 'debug':
        console.debug(`⚪ DEBUG: ${prefix}`, data);
        break;
    }
  }

  private _generateSessionId(): string {
    return `sess_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  private _getAppVersion(): string {
    // Would come from app config/package.json
    return '1.0.0';
  }

  private _sanitizeForLog(data: any): any {
    if (!data) return data;

    // Remove sensitive fields
    const sanitized = { ...data };
    const sensitiveFields = ['password', 'token', 'secret', 'auth', 'apiKey', 'ssn', 'creditCard'];

    for (const key of Object.keys(sanitized)) {
      if (sensitiveFields.some(s => key.toLowerCase().includes(s))) {
        sanitized[key] = '[REDACTED]';
      }
    }

    return sanitized;
  }

  private async _loadFromStorage(): Promise<void> {
    try {
      const dbLogs = await systemServicesStore.getRecentActionLogs(MAX_LOCAL_LOGS);
      this.logs = dbLogs.map(log => ({
        id: log.id,
        timestamp: log.timestamp,
        level: log.level as LogLevel,
        category: log.category as LogCategory,
        action: log.action,
        data: log.data ? JSON.parse(log.data) : undefined,
        duration: log.duration_ms,
        error: log.error_message ? { message: log.error_message } : undefined,
        metadata: {
          sessionId: log.session_id,
        },
      }));
      // Mark loaded logs as saved to avoid duplicate inserts
      this.savedIds = new Set(this.logs.map(log => log.id));
      console.log(`[ActionLogger] Loaded ${this.logs.length} logs from storage`);
    } catch (e) {
      console.error('[ActionLogger] Failed to load logs:', e);
    }
  }

  private async _saveToStorage(): Promise<void> {
    // Save to SQLite via SystemServicesStore - only unsaved logs
    const toSave = this.logs.filter(log => !this.savedIds.has(log.id));
    for (const log of toSave) {
      try {
        await systemServicesStore.saveActionLog({
          id: log.id,
          timestamp: log.timestamp,
          level: log.level,
          category: log.category,
          action: log.action,
          data: log.data,
          durationMs: log.duration,
          errorMessage: log.error?.message,
          sessionId: log.metadata?.sessionId,
        });
        this.savedIds.add(log.id);
      } catch (e) {
        // Ignore duplicate key errors - log already saved
        if (!String(e).includes('UNIQUE constraint')) {
          console.warn('[ActionLogger] _saveToStorage item failed:', e);
        }
      }
    }
  }
}

// ─── Export Singleton ─────────────────────────────────────────────────────────

export const actionLogger = new ActionLogger();

export default actionLogger;
