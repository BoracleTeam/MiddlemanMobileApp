import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';

export interface SyncCardProps {
  icon: string;
  iconColor: string;
  title: string;
  subtitle: string;
  enabled: boolean;
  onToggle: (value: boolean) => void;
  loading: boolean;
  status?: string;
  interval?: string;
  onSyncNow?: () => void;
  theme: {
    cardBackground: string;
    cardBorder: string;
    divider: string;
    textPrimary: string;
    textSecondary: string;
    chipBg: string;
    success: string;
    danger: string;
    accent: string;
  };
}

export function SyncCard({
  icon,
  iconColor,
  title,
  subtitle,
  enabled,
  onToggle,
  loading,
  status,
  interval,
  onSyncNow,
  theme,
}: SyncCardProps) {
  return (
    <View style={[styles.card, { backgroundColor: theme.cardBackground, borderColor: theme.cardBorder }]}>
      <View style={styles.header}>
        <View style={[styles.iconContainer, { backgroundColor: iconColor + '20' }]}>
          <MaterialIcons name={icon as any} size={24} color={iconColor} />
        </View>
        <View style={styles.info}>
          <Text style={[styles.title, { color: theme.textPrimary }]}>{title}</Text>
          <Text style={[styles.subtitle, { color: theme.textSecondary }]}>{subtitle}</Text>
        </View>
        <Switch
          value={enabled}
          onValueChange={onToggle}
          disabled={loading}
          trackColor={{ false: theme.divider, true: iconColor + '60' }}
          thumbColor={enabled ? iconColor : theme.textSecondary}
          ios_backgroundColor={theme.divider}
        />
      </View>

      {(enabled || loading) && (
        <View style={[styles.footer, { borderTopColor: theme.divider }]}>
          <View style={styles.statusRow}>
            <View style={[styles.chip, { backgroundColor: enabled ? iconColor + '20' : theme.chipBg }]}>
              <View style={[styles.dot, { backgroundColor: enabled ? iconColor : theme.textSecondary }]} />
              <Text style={[styles.chipText, { color: enabled ? iconColor : theme.textSecondary }]}>
                {status || (enabled ? 'Active' : 'Inactive')}
              </Text>
            </View>
            {interval && (
              <View style={styles.intervalRow}>
                <MaterialIcons name="schedule" size={12} color={theme.textSecondary} />
                <Text style={[styles.interval, { color: theme.textSecondary }]}> {interval}</Text>
              </View>
            )}
          </View>
          {enabled && onSyncNow && (
            <Pressable
              style={[styles.syncBtn, { backgroundColor: iconColor }]}
              onPress={onSyncNow}
              disabled={loading}
            >
              {loading ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <>
                  <MaterialIcons name="sync" size={16} color="#fff" />
                  <Text style={styles.syncBtnText}>Sync Now</Text>
                </>
              )}
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconContainer: {
    width: 48,
    height: 48,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  info: {
    flex: 1,
    marginLeft: 14,
  },
  title: {
    fontSize: 16,
    fontWeight: '600',
  },
  subtitle: {
    fontSize: 13,
    marginTop: 2,
  },
  footer: {
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: 1,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    gap: 6,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '600',
  },
  intervalRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  interval: {
    fontSize: 12,
  },
  syncBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 10,
  },
  syncBtnText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
});
