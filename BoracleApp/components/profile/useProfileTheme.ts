import { useMemo } from 'react';
import { useColorScheme } from '@/hooks/use-color-scheme';

export function useProfileTheme() {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';

  return useMemo(() => ({
    isDark,
    pageBackground: isDark ? '#0b1220' : '#f0f4f8',
    cardBackground: isDark ? 'rgba(30, 41, 59, 0.6)' : 'rgba(255, 255, 255, 0.8)',
    cardBorder: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(255, 255, 255, 0.5)',
    shadowColor: isDark ? '#000000' : '#cbd5e1',
    heroBackground: isDark ? 'rgba(16, 35, 58, 0.7)' : 'rgba(229, 242, 250, 0.9)',
    heroBorder: isDark ? 'rgba(31, 59, 88, 0.8)' : 'rgba(255, 255, 255, 0.9)',
    avatarBackground: isDark ? '#0f172a' : '#ffffff',
    avatarBorder: isDark ? '#38bdf8' : '#0ea5e9',
    textPrimary: isDark ? '#f8fafc' : '#0f172a',
    textSecondary: isDark ? '#94a3b8' : '#475569',
    textMuted: isDark ? '#64748b' : '#94a3b8',
    inputBackground: isDark ? 'rgba(15, 23, 42, 0.6)' : 'rgba(241, 245, 249, 0.8)',
    chipBackground: isDark ? 'rgba(30, 41, 59, 0.8)' : '#ffffff',
    chipBorder: isDark ? 'rgba(255, 255, 255, 0.1)' : 'rgba(15, 23, 42, 0.05)',
    chipActiveBackground: isDark ? 'rgba(14, 165, 233, 0.2)' : '#e0f2fe',
    chipActiveBorder: isDark ? '#0ea5e9' : '#38bdf8',
    divider: isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(0, 0, 0, 0.06)',
    switchOffTrack: isDark ? '#334155' : '#94a3b8',
    switchOffThumb: isDark ? '#cbd5e1' : '#ffffff',
    primaryButton: '#0ea5e9',
    dangerColor: '#ef4444',
    errorColor: '#ef4444',
    successColor: '#10b981',
    warningColor: '#f59e0b',
  }), [isDark]);
}
