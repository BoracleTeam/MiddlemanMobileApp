import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable, Alert } from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useProfileTheme } from './useProfileTheme';

type DeveloperModeSectionProps = {
  language: 'vi' | 'en';
  version: string;
};

export function DeveloperModeSection({ language, version }: DeveloperModeSectionProps) {
  const ui = useProfileTheme();
  const [clickCount, setClickCount] = useState(0);
  
  const uiString = (vi: string, en: string) => language === 'vi' ? vi : en;
  const isUnlocked = clickCount >= 5;

  const handleTap = () => {
    if (clickCount < 5) {
      setClickCount(c => c + 1);
    }
  };

  const handleNuke = () => {
    Alert.alert(
      uiString('Xoá DB?', 'Nuke DB?'),
      uiString('Xoá sạch SQLite?', 'Clear entire SQLite?'),
      [{ text: 'Cancel', style: 'cancel'}, { text: 'Nuke', style: 'destructive' }]
    );
  };

  return (
    <View style={styles.wrapper}>
      {/* Footer text acts as trigger */}
      <Pressable onPress={handleTap} style={styles.footerNote}>
        <MaterialIcons name="code" size={14} color={ui.textMuted} />
        <Text style={[styles.footerText, { color: ui.textMuted }]}>
          {uiString('Phiên bản', 'Version')}: {version}
        </Text>
      </Pressable>

      {isUnlocked && (
        <View style={[styles.devCard, { backgroundColor: 'rgba(0, 0, 0, 0.85)', borderColor: ui.primaryButton }]}>
          <Text style={styles.devTitle}>🛠 DEVELOPER MODE</Text>
          
          <View style={styles.devActions}>
             <Pressable style={styles.devBtn}>
                <MaterialIcons name="terminal" size={16} color="#4ade80" />
                <Text style={styles.devBtnText}>Live Console</Text>
             </Pressable>
             
             <Pressable style={styles.devBtn} onPress={handleNuke}>
                <MaterialIcons name="delete-forever" size={16} color="#ef4444" />
                <Text style={[styles.devBtnText, { color: '#ef4444' }]}>Nuke Local DB</Text>
             </Pressable>
          </View>
          
          <View style={styles.devActions}>
             <Pressable style={styles.devBtn}>
                <MaterialIcons name="science" size={16} color="#38bdf8" />
                <Text style={[styles.devBtnText, { color: '#38bdf8' }]}>Mock Data (100 HR)</Text>
             </Pressable>
             
             <Pressable style={styles.devBtn}>
                <MaterialIcons name="wifi-off" size={16} color="#fbbf24" />
                <Text style={[styles.devBtnText, { color: '#fbbf24' }]}>Force Error API</Text>
             </Pressable>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    alignItems: 'center',
    gap: 12,
    marginVertical: 12,
  },
  footerNote: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    padding: 8,
  },
  footerText: {
    fontSize: 12,
    fontWeight: '600',
  },
  devCard: {
    width: '100%',
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    gap: 12,
    borderStyle: 'dashed',
  },
  devTitle: {
    color: '#4ade80',
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 1,
  },
  devActions: {
    flexDirection: 'row',
    gap: 12,
  },
  devBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  devBtnText: {
    color: '#4ade80',
    fontSize: 11,
    fontWeight: '700',
  },
});
