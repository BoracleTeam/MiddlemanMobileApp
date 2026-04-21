import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Image } from 'expo-image';
import { useProfileTheme } from './useProfileTheme';

type UserHeaderProps = {
  userProfile: {
    fullName: string;
    email: string;
    role: string;
    avatarUri?: string;
    phoneNumber?: string;
    birthYear?: number;
    gender?: string;
    height?: number;
    weight?: number;
  } | null;
  syncStatusText: string;
  language: 'vi' | 'en';
  onEditAvatar: () => void;
  onEditProfile: () => void;
};

export function UserHeader({ userProfile, syncStatusText, language, onEditAvatar, onEditProfile }: UserHeaderProps) {
  const ui = useProfileTheme();
  const uiString = (vi: string, en: string) => (language === 'vi' ? vi : en);
  const avatarInitial = (userProfile?.fullName?.trim()?.charAt(0) || 'B').toUpperCase();
  const heroPalette = ui.isDark
    ? {
        heroBg: '#0d1b28',
        heroBorder: '#1e3f52',
        accentMain: '#06b6d4',
        accentSoft: '#0d2e3d',
        textMain: '#ecf0f1',
        textSub: '#7dd3fc',
        infoBg: 'rgba(6, 182, 212, 0.08)',
      }
    : {
        heroBg: '#0f4c81',
        heroBorder: '#0f4c81',
        accentMain: '#dbeafe',
        accentSoft: '#0b3150',
        buttonBg: '#154a75',
        buttonText: '#dbeafe',
        iconMain: '#dbeafe',
        textMain: '#ffffff',
        textSub: '#dbeafe',
        infoBg: 'rgba(255, 255, 255, 0.12)',
      };

  const currentYear = new Date().getFullYear();
  const age = userProfile?.birthYear ? currentYear - userProfile.birthYear : '--';
  const height = userProfile?.height || '--';
  const weight = userProfile?.weight || '--';
  const bmi = userProfile?.height && userProfile?.weight
    ? (userProfile.weight / ((userProfile.height / 100) ** 2)).toFixed(1)
    : '--';

  const bmiNumeric = typeof bmi === 'string' ? Number(bmi) : NaN;
  const bmiLabel = Number.isNaN(bmiNumeric)
    ? '--'
    : bmiNumeric < 18.5
      ? uiString('Thiếu cân', 'Under')
      : bmiNumeric < 25
        ? uiString('Bình thường', 'Normal')
        : bmiNumeric < 30
          ? uiString('Thừa cân', 'Over')
          : uiString('Béo phì', 'Obese');

  const statCards = [
    {
      key: 'age',
      icon: 'cake',
      label: uiString('Tuổi', 'Age'),
      value: String(age),
      unit: '',
      accent: '#f59e0b',
    },
    {
      key: 'height',
      icon: 'straighten',
      label: uiString('Chiều cao', 'Height'),
      value: String(height),
      unit: 'cm',
      accent: '#0ea5e9',
    },
    {
      key: 'weight',
      icon: 'monitor-weight',
      label: uiString('Cân nặng', 'Weight'),
      value: String(weight),
      unit: 'kg',
      accent: '#a855f7',
    },
    {
      key: 'bmi',
      icon: 'favorite',
      label: `BMI${bmiLabel !== '--' ? ` • ${bmiLabel}` : ''}`,
      value: String(bmi),
      unit: '',
      accent: '#10b981',
    },
  ] as const;

  return (
    <View style={styles.container}>
      <View style={[styles.heroCard, { backgroundColor: heroPalette.heroBg, borderColor: heroPalette.heroBorder }]}> 
        <View style={[styles.heroStripe, { backgroundColor: heroPalette.accentMain }]} />

        <View style={styles.heroTopRow}>
          <Pressable style={styles.avatarContainer} onPress={onEditAvatar}>
            <View
              style={[
                styles.avatarHalo,
                {
                  borderColor: 'rgba(255, 255, 255, 0.95)',
                  backgroundColor: 'rgba(255, 255, 255, 0.95)',
                },
              ]}
            >
              <View
                style={[
                  styles.avatarWrap,
                  {
                    backgroundColor: ui.avatarBackground,
                    borderColor: 'rgba(255, 255, 255, 0.95)',
                  },
                ]}
              >
                {userProfile?.avatarUri ? (
                  <Image source={{ uri: userProfile.avatarUri }} style={styles.avatarImage} contentFit="cover" />
                ) : (
                  <Text style={[styles.avatarInitial, { color: heroPalette.iconMain ?? heroPalette.accentMain }]}>{avatarInitial}</Text>
                )}
                <View style={[styles.statusBadge, { backgroundColor: ui.successColor, borderColor: heroPalette.heroBg }]}>
                  <View style={styles.statusBadgeInner} />
                </View>
              </View>
            </View>
          </Pressable>

          <View style={[styles.heroInfoPanel, { backgroundColor: heroPalette.infoBg, borderColor: `${heroPalette.accentMain}33` }]}>
            <Text style={[styles.label, { color: heroPalette.textSub }]}>{uiString('Hồ sơ cá nhân', 'Personal Profile')}</Text>
            <Text style={[styles.name, { color: heroPalette.textMain }]} numberOfLines={1}>
              {userProfile?.fullName ?? 'Boracle User'}
            </Text>

            <View style={styles.contactRow}>
              <View style={[styles.contactIconWrap, { backgroundColor: `${heroPalette.accentMain}1f` }]}>
                <MaterialIcons name="mail" size={13} color={heroPalette.iconMain ?? heroPalette.accentMain} />
              </View>
              <Text style={[styles.email, { color: heroPalette.textSub }]} numberOfLines={1}>
                {userProfile?.email ?? 'user@boracle.app'}
              </Text>
            </View>

            <View style={styles.contactRow}>
              <View style={[styles.contactIconWrap, { backgroundColor: `${heroPalette.accentMain}1f` }]}>
                <MaterialIcons name="call" size={13} color={heroPalette.iconMain ?? heroPalette.accentMain} />
              </View>
              <Text style={[styles.phone, { color: heroPalette.textSub }]} numberOfLines={1}>
                {userProfile?.phoneNumber ?? uiString('Chưa cập nhật số điện thoại', 'Phone number not set')}
              </Text>
            </View>
          </View>

        </View>

        <View style={styles.heroMetaRow}>
          <View style={[styles.syncBadge, { backgroundColor: heroPalette.infoBg, borderColor: `${heroPalette.accentMain}33` }]}>
            <MaterialIcons name="cloud-done" size={15} color={heroPalette.iconMain ?? heroPalette.accentMain} />
            <Text style={[styles.syncBadgeText, { color: heroPalette.textSub }]} numberOfLines={1}>
              {syncStatusText}
            </Text>
          </View>

          <View style={[styles.roleBadge, { backgroundColor: heroPalette.infoBg, borderColor: `${heroPalette.accentMain}33` }]}>
            <MaterialIcons name="verified-user" size={14} color={heroPalette.iconMain ?? heroPalette.accentMain} />
            <Text style={[styles.roleBadgeText, { color: heroPalette.textSub }]}>{userProfile?.role ?? 'USER'}</Text>
          </View>

          <Pressable
            style={({ pressed }) => [
              styles.editCompactBtn,
              { backgroundColor: heroPalette.buttonBg ?? heroPalette.accentMain, borderColor: `${heroPalette.accentMain}22` },
              pressed && { opacity: 0.88 },
            ]}
            onPress={onEditProfile}
            accessibilityRole="button"
            accessibilityLabel={uiString('Chỉnh sửa hồ sơ', 'Edit Profile')}
          >
            <MaterialIcons name="edit" size={14} color={heroPalette.buttonText ?? '#fff'} />
            <Text style={[styles.editCompactText, { color: heroPalette.buttonText ?? '#fff' }]}>{uiString('Sửa', 'Edit')}</Text>
          </Pressable>
        </View>
      </View>

      <View style={[styles.vitalsGrid, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
        {statCards.map((item) => (
          <View key={item.key} style={[styles.vitalItem, { backgroundColor: ui.chipBackground, borderColor: ui.chipBorder }]}>
            <View style={styles.vitalHead}>
              <View style={[styles.vitalIconWrap, { backgroundColor: `${item.accent}22` }]}>
                <MaterialIcons name={item.icon} size={15} color={item.accent} />
              </View>
              <Text style={[styles.vitalLabel, { color: ui.textMuted }]} numberOfLines={1}>
                {item.label}
              </Text>
            </View>
            <Text style={[styles.vitalValue, { color: item.key === 'bmi' ? ui.primaryButton : ui.textPrimary }]}>
              {item.value}
              {!!item.unit && <Text style={[styles.vitalUnit, { color: ui.textMuted }]}> {item.unit}</Text>}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 16,
  },
  heroCard: {
    position: 'relative',
    padding: 20,
    borderRadius: 24,
    borderWidth: 1.5,
    gap: 14,
    overflow: 'hidden',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.05,
    shadowRadius: 14,
  },
  heroAccentLarge: {
    display: 'none',
  },
  heroAccentSmall: {
    display: 'none',
  },
  heroStripe: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 6,
    opacity: 1,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 104,
  },
  avatarContainer: {
    position: 'relative',
    width: 100,
    height: 100,
  },
  avatarHalo: {
    borderWidth: 1,
    borderRadius: 999,
    padding: 2,
    width: '100%',
    height: '100%',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 10,
  },
  avatarWrap: {
    width: '100%',
    height: '100%',
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
    borderRadius: 999,
  },
  avatarInitial: {
    fontSize: 38,
    fontWeight: '800',
  },
  statusBadge: {
    position: 'absolute',
    right: 1,
    bottom: 1,
    width: 18,
    height: 18,
    borderRadius: 999,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusBadgeInner: {
    width: 6,
    height: 6,
    borderRadius: 999,
    backgroundColor: '#ffffff',
  },
  heroInfo: {
    flex: 1,
    gap: 2,
  },
  heroInfoPanel: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 5,
    justifyContent: 'center',
  },
  contactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  contactIconWrap: {
    width: 22,
    height: 22,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  name: {
    fontSize: 21,
    fontWeight: '800',
  },
  email: {
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
  phone: {
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
  heroMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  syncBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 14,
    borderWidth: 1,
    gap: 6,
    flex: 1,
  },
  syncBadgeText: {
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
  },
  roleBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 9,
    paddingVertical: 7,
    borderRadius: 14,
    borderWidth: 1,
  },
  roleBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  editCompactBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 12,
    borderWidth: 1,
  },
  editCompactText: {
    fontSize: 12,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  vitalsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    padding: 10,
    borderRadius: 20,
    borderWidth: 1.5,
    gap: 8,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.03,
    shadowRadius: 10,
  },
  vitalItem: {
    width: '48%',
    alignItems: 'flex-start',
    gap: 8,
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 11,
    paddingHorizontal: 11,
  },
  vitalHead: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  vitalIconWrap: {
    width: 23,
    height: 23,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  vitalValue: {
    fontSize: 20,
    fontWeight: '800',
  },
  vitalUnit: {
    fontSize: 12,
    fontWeight: '600',
  },
  vitalLabel: {
    flex: 1,
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
});
