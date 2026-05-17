/**
 * ActionLogger.ts
 *
 * Hộp đen ghi lại mọi hành động của user và hệ thống.
 * Uses AsyncStorage instead of native SQLite.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'critical';
export type LogCategory = 'user_action' | 'system' | 'performance' | 'error' | 'network';

export interface LogEntry {
  id: string;
  timestamp: number;
  level: LogLevel;
  category: LogCategory;
  action: string;
  data?: Record<string, any>;
  duration?: number;
  error?: { message: string; stack?: string };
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

const LOG_STORAGE_KEY = 'action_logs_v1';
const MAX_LOCAL_LOGS = 500;

function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
}

function sanitize(data: Record<string, any> | undefined): Record<string, any> | undefined {
  if (!data) return undefined;
  const sanitized = { ...data };
  const sensitiveFields = ['password', 'token', 'secret', 'auth', 'apiKey', 'ssn', 'creditCard'];
  for (const key of Object.keys(sanitized)) {
    if (sensitiveFields.some(s => key.toLowerCase().includes(s))) {
      sanitized[key] = '[REDACTED]';
    }
  }
  return sanitized;
}

export class ActionLogger {
  private logs: LogEntry[] = [];
  private maxLogs = MAX_LOCAL_LOGS;
  private initialized = false;

  async init(): Promise<void> {
    if (this.initialized) return;
    try {
      const data = await AsyncStorage.getItem(LOG_STORAGE_KEY);
      if (data) {
        this.logs = JSON.parse(data);
      }
      this.initialized = true;
    } catch (e) {
      console.error('[ActionLogger] Failed to load logs:', e);
      this.initialized = true;
    }
  }

  private async _persist(): Promise<void> {
    try {
      const trimmed = this.logs.slice(-this.maxLogs);
      await AsyncStorage.setItem(LOG_STORAGE_KEY, JSON.stringify(trimmed));
    } catch (e) {
      console.warn('[ActionLogger] Failed to persist logs:', e);
    }
  }

  async logUserAction(action: string, data?: Record<string, any>): Promise<void> {
    await this.init();
    const entry: LogEntry = {
      id: generateId(),
      timestamp: Date.now(),
      level: 'info',
      category: 'user_action',
      action,
      data: sanitize(data),
    };
    this.logs.push(entry);
    this._trim();
    this._persist();
  }

  async logSystemAction(action: string, data?: Record<string, any>): Promise<void> {
    await this.init();
    const entry: LogEntry = {
      id: generateId(),
      timestamp: Date.now(),
      level: 'info',
      category: 'system',
      action,
      data: sanitize(data),
    };
    this.logs.push(entry);
    this._trim();
    this._persist();
  }

  async logError(action: string, error: Error, context?: Record<string, any>): Promise<void> {
    await this.init();
    const entry: LogEntry = {
      id: generateId(),
      timestamp: Date.now(),
      level: 'error',
      category: 'error',
      action,
      data: sanitize(context),
      error: { message: error.message, stack: error.stack },
    };
    this.logs.push(entry);
    this._trim();
    this._persist();
  }

  async logPerformance(action: string, durationMs: number, data?: Record<string, any>): Promise<void> {
    await this.init();
    const entry: LogEntry = {
      id: generateId(),
      timestamp: Date.now(),
      level: 'debug',
      category: 'performance',
      action,
      data: sanitize(data),
      duration: durationMs,
    };
    this.logs.push(entry);
    this._trim();
    this._persist();
  }

  async logNetwork(action: string, data?: Record<string, any>): Promise<void> {
    await this.init();
    const entry: LogEntry = {
      id: generateId(),
      timestamp: Date.now(),
      level: 'info',
      category: 'network',
      action,
      data: sanitize(data),
    };
    this.logs.push(entry);
    this._trim();
    this._persist();
  }

  getRecentLogs(limit = 20): LogEntry[] {
    return this.logs.slice(-limit);
  }

  getLogsByLevel(level: LogLevel): LogEntry[] {
    return this.logs.filter(log => log.level === level);
  }

  getLogsByCategory(category: LogCategory): LogEntry[] {
    return this.logs.filter(log => log.category === category);
  }

  getErrorLogs(): LogEntry[] {
    return this.logs.filter(log => log.level === 'error');
  }

  getFilteredLogs(filter: LogFilter): LogEntry[] {
    let result = [...this.logs];
    if (filter.level) result = result.filter(log => log.level === filter.level);
    if (filter.category) result = result.filter(log => log.category === filter.category);
    if (filter.action) result = result.filter(log => log.action.includes(filter.action));
    if (filter.fromTimestamp) result = result.filter(log => log.timestamp >= filter.fromTimestamp!);
    if (filter.toTimestamp) result = result.filter(log => log.timestamp <= filter.toTimestamp!);
    if (filter.limit) result = result.slice(-filter.limit);
    return result;
  }

  getStats(): LogStats {
    const byLevel: Record<LogLevel, number> = { debug: 0, info: 0, warn: 0, error: 0, critical: 0 };
    const byCategory: Record<LogCategory, number> = { user_action: 0, system: 0, performance: 0, error: 0, network: 0 };
    let recentErrors = 0;
    const oneDayAgo = Date.now() - 24 * 60 * 60 * 1000;

    for (const log of this.logs) {
      byLevel[log.level]++;
      byCategory[log.category]++;
      if (log.level === 'error' && log.timestamp > oneDayAgo) recentErrors++;
    }

    return {
      totalLogs: this.logs.length,
      byLevel,
      byCategory,
      recentErrors,
      oldestLog: this.logs[0]?.timestamp ?? 0,
      newestLog: this.logs[this.logs.length - 1]?.timestamp ?? 0,
    };
  }

  clearLogs(): void {
    this.logs = [];
    AsyncStorage.removeItem(LOG_STORAGE_KEY);
  }

  private _trim(): void {
    if (this.logs.length > this.maxLogs) {
      this.logs = this.logs.slice(-this.maxLogs);
    }
  }
}

export const actionLogger = new ActionLogger();
export default actionLogger;
