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
    birthDate?: string; // ISO date string "yyyy-MM-dd" from backend
    gender?: string;
    height?: number;
    weight?: number;
  } | null;
  syncStatusText: string;
  language: 'vi' | 'en';
  onEditAvatar: () => void;
  onEditProfile: () => void;
};

function calcAge(birthDate: string | undefined): number | '--' {
  if (!birthDate) return '--';
  const parts = birthDate.split('-');
  if (parts.length !== 3) return '--';
  const birthYear = parseInt(parts[0], 10);
  if (isNaN(birthYear) || birthYear < 1900 || birthYear > new Date().getFullYear()) return '--';
  return new Date().getFullYear() - birthYear;
}

function calcBmi(height: number | undefined, weight: number | undefined, lang: 'vi' | 'en' = 'vi'): { value: string; label: string } {
  if (!height || !weight || height <= 0 || weight <= 0) return { value: '--', label: '' };
  const bmi = weight / ((height / 100) ** 2);
  const bmiStr = bmi.toFixed(1);
  const label =
    bmi < 18.5
      ? (lang === 'vi' ? 'Thiếu cân' : 'Under')
      : bmi < 25
        ? (lang === 'vi' ? 'Bình thường' : 'Normal')
        : bmi < 30
          ? (lang === 'vi' ? 'Thừa cân' : 'Over')
          : (lang === 'vi' ? 'Béo phì' : 'Obese');
  return { value: bmiStr, label };
}

const genderLabel = (gender: string | undefined, lang: 'vi' | 'en') => {
  if (!gender) return '';
  if (gender.toLowerCase() === 'male') return lang === 'vi' ? 'Nam' : 'Male';
  if (gender.toLowerCase() === 'female') return lang === 'vi' ? 'Nữ' : 'Female';
  return lang === 'vi' ? 'Khác' : 'Other';
};

export function UserHeader({ userProfile, syncStatusText, language, onEditAvatar, onEditProfile }: UserHeaderProps) {
  const ui = useProfileTheme();
  const uiString = (vi: string, en: string) => (language === 'vi' ? vi : en);

  const avatarInitial = (userProfile?.fullName?.trim()?.charAt(0) || 'B').toUpperCase();
  const age = calcAge(userProfile?.birthDate);
  const height = userProfile?.height || '--';
  const weight = userProfile?.weight || '--';
  const bmiResult = calcBmi(userProfile?.height, userProfile?.weight, language);
  const gender = genderLabel(userProfile?.gender, language);

  // Deep blue navy palette — matches original design intent
  const glass = ui.isDark
    ? {
        cardBg: '#0d1b28',
        cardBorder: '#1e3f52',
        topAccent: '#06b6d4',
        avatarRing: '#06b6d4',
        avatarInner: '#0f172a',
        textPrimary: '#ecf0f1',
        textSecondary: '#7dd3fc',
        textMuted: '#64748b',
        chipBg: 'rgba(6, 182, 212, 0.08)',
        chipBorder: 'rgba(6, 182, 212, 0.20)',
        chipText: '#7dd3fc',
        infoBg: 'rgba(6, 182, 212, 0.06)',
        infoBorder: 'rgba(6, 182, 212, 0.15)',
        btnBg: '#0ea5e9',
        btnText: '#ffffff',
        iconColor: '#7dd3fc',
      }
    : {
        cardBg: '#0f4c81',
        cardBorder: '#0f4c81',
        topAccent: '#38bdf8',
        avatarRing: '#38bdf8',
        avatarInner: '#ffffff',
        textPrimary: '#ffffff',
        textSecondary: '#dbeafe',
        textMuted: '#bfdbfe',
        chipBg: 'rgba(255, 255, 255, 0.12)',
        chipBorder: 'rgba(255, 255, 255, 0.20)',
        chipText: '#dbeafe',
        infoBg: 'rgba(255, 255, 255, 0.10)',
        infoBorder: 'rgba(255, 255, 255, 0.15)',
        btnBg: '#38bdf8',
        btnText: '#0f4c81',
        iconColor: '#dbeafe',
      };

  // Format birth date for display: "15/08/1998" (vi) or "08/15/1998" (en)
  const formatBirthDate = (isoDate: string | undefined, lang: 'vi' | 'en') => {
    if (!isoDate) return null;
    const parts = isoDate.split('-');
    if (parts.length !== 3) return null;
    const year = parts[0];
    const month = parts[1];
    const day = parts[2];
    if (lang === 'vi') return `${day}/${month}/${year}`;
    return `${month}/${day}/${year}`;
  };

  const birthDateDisplay = formatBirthDate(userProfile?.birthDate, language);

  const vitalsCards = [
    {
      key: 'age',
      icon: 'cake' as const,
      label: uiString('Tuổi', 'Age'),
      value: typeof age === 'number' ? String(age) : '--',
      unit: '',
      accent: '#f59e0b',
      subLabel: birthDateDisplay
        ? uiString('Sinh ngày', 'Born') + ' ' + birthDateDisplay
        : null,
    },
    {
      key: 'height',
      icon: 'straighten' as const,
      label: uiString('Chiều cao', 'Height'),
      value: typeof height === 'number' ? String(Math.round(height)) : '--',
      unit: 'cm',
      accent: '#0ea5e9',
    },
    {
      key: 'weight',
      icon: 'monitor-weight' as const,
      label: uiString('Cân nặng', 'Weight'),
      value: typeof weight === 'number' ? String(Math.round(weight)) : '--',
      unit: 'kg',
      accent: '#a855f7',
    },
    {
      key: 'bmi',
      icon: 'favorite' as const,
      label: `BMI${bmiResult.label ? ` · ${bmiResult.label}` : ''}`,
      value: bmiResult.value,
      unit: '',
      accent: '#10b981',
    },
  ];

  return (
    <View style={styles.container}>
      {/* Hero Card */}
      <View style={[styles.heroCard, { backgroundColor: glass.cardBg, borderColor: glass.cardBorder }]}>
        {/* Content */}
        <View style={styles.heroContent}>
          {/* Left: Avatar */}
          <Pressable style={styles.avatarContainer} onPress={onEditAvatar}>
            <View style={[styles.avatarRing, { borderColor: glass.avatarRing }]}>
              <View style={[styles.avatarCircle, { backgroundColor: glass.avatarInner }]}>
                {userProfile?.avatarUri ? (
                  <Image source={{ uri: userProfile.avatarUri }} style={styles.avatarImage} contentFit="cover" />
                ) : (
                  <Text style={[styles.avatarInitial, { color: glass.avatarRing }]}>{avatarInitial}</Text>
                )}
              </View>
              <View style={[styles.editAvatarBadge, { backgroundColor: glass.topAccent }]}>
                <MaterialIcons name="camera-alt" size={11} color="#fff" />
              </View>
            </View>
          </Pressable>

          {/* Right: Info */}
          <View style={styles.infoColumn}>
            {/* Name */}
            <View style={styles.nameRow}>
              <Text style={[styles.userName, { color: glass.textPrimary }]} numberOfLines={1}>
                {userProfile?.fullName || 'Boracle User'}
              </Text>
              {/* Inline edit button */}
              <Pressable
                style={[styles.editIconBtn, { backgroundColor: glass.chipBg, borderColor: glass.chipBorder }]}
                onPress={onEditProfile}
                hitSlop={8}
              >
                <MaterialIcons name="edit" size={13} color={glass.chipText} />
              </Pressable>
            </View>

            {/* Role badge */}
            <View style={[styles.roleBadge, { backgroundColor: glass.chipBg, borderColor: glass.chipBorder }]}>
              <MaterialIcons name="verified-user" size={12} color={glass.chipText} />
              <Text style={[styles.roleText, { color: glass.chipText }]}>{userProfile?.role || 'USER'}</Text>
            </View>

            {/* Email */}
            <View style={styles.contactRow}>
              <MaterialIcons name="mail" size={13} color={glass.iconColor} />
              <Text style={[styles.contactText, { color: glass.textSecondary }]} numberOfLines={1}>
                {userProfile?.email || 'user@boracle.app'}
              </Text>
            </View>

            {/* Phone */}
            <View style={styles.contactRow}>
              <MaterialIcons name="call" size={13} color={glass.iconColor} />
              <Text style={[styles.contactText, { color: glass.textSecondary }]} numberOfLines={1}>
                {userProfile?.phoneNumber || uiString('Chưa cập nhật', 'Not set')}
              </Text>
            </View>

            {/* Gender + Sync row */}
            <View style={styles.metaRow}>
              {gender ? (
                <View style={[styles.metaBadge, { backgroundColor: glass.chipBg, borderColor: glass.chipBorder }]}>
                  <MaterialIcons name="wc" size={12} color={glass.chipText} />
                  <Text style={[styles.metaBadgeText, { color: glass.chipText }]}>{gender}</Text>
                </View>
              ) : null}
              <View style={[styles.metaBadge, { backgroundColor: glass.infoBg, borderColor: glass.infoBorder }]}>
                <MaterialIcons name="cloud-done" size={12} color={glass.iconColor} />
                <Text style={[styles.metaBadgeText, { color: glass.iconColor }]} numberOfLines={1}>
                  {syncStatusText}
                </Text>
              </View>
            </View>
          </View>
        </View>
      </View>

      {/* Vitals Grid */}
      <View style={[styles.vitalsCard, { backgroundColor: glass.cardBg, borderColor: glass.cardBorder }]}>
        <Text style={[styles.vitalsSectionTitle, { color: glass.textPrimary }]}>
          {uiString('Chỉ số cơ thể', 'Body Metrics')}
        </Text>
        <View style={styles.vitalsGrid}>
          {vitalsCards.map((item) => {
            const isBmi = item.key === 'bmi';
            const isAge = item.key === 'age';
            const showLabel = isBmi && bmiResult.label;
            const hasSubLabel = 'subLabel' in item && item.subLabel != null;
            return (
              <View
                key={item.key}
                style={[styles.vitalItem, { backgroundColor: glass.infoBg, borderColor: glass.infoBorder }]}
              >
                <View style={[styles.vitalIconWrap, { backgroundColor: `${item.accent}18` }]}>
                  <MaterialIcons name={item.icon} size={15} color={item.accent} />
                </View>
                <View style={styles.vitalTextStack}>
                  <Text style={[styles.vitalLabel, { color: glass.textMuted }]} numberOfLines={1}>
                    {item.label}
                  </Text>
                  <View style={styles.vitalValueRow}>
                    <Text
                      style={[
                        styles.vitalValue,
                        {
                          color: isBmi
                            ? item.accent
                            : isAge
                              ? '#f59e0b'
                              : glass.textPrimary,
                        },
                      ]}
                    >
                      {item.value}
                    </Text>
                    {!!item.unit && (
                      <Text style={[styles.vitalUnit, { color: glass.textMuted }]}>{item.unit}</Text>
                    )}
                  </View>
                  {showLabel ? (
                    <Text style={[styles.bmiCategoryLabel, { color: item.accent }]}>
                      {bmiResult.label}
                    </Text>
                  ) : null}
                  {hasSubLabel ? (
                    <Text style={[styles.ageSubLabel, { color: glass.textMuted }]} numberOfLines={1}>
                      {item.subLabel}
                    </Text>
                  ) : null}
                </View>
              </View>
            );
          })}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 14,
  },
  heroCard: {
    borderRadius: 22,
    borderWidth: 1.5,
    padding: 20,
    gap: 14,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.05,
    shadowRadius: 14,
  },
  heroContent: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 14,
  },
  avatarContainer: {
    flexShrink: 0,
  },
  avatarRing: {
    width: 86,
    height: 86,
    borderRadius: 43,
    borderWidth: 2,
    padding: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarCircle: {
    width: 77,
    height: 77,
    borderRadius: 39,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  avatarInitial: {
    fontSize: 32,
    fontWeight: '800',
  },
  editAvatarBadge: {
    position: 'absolute',
    bottom: 1,
    right: 1,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#fff',
  },
  infoColumn: {
    flex: 1,
    gap: 6,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  userName: {
    fontSize: 21,
    fontWeight: '800',
    letterSpacing: 0.2,
    flex: 1,
  },
  editIconBtn: {
    width: 28,
    height: 28,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    flexShrink: 0,
  },
  roleBadge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
  },
  roleText: {
    fontSize: 10,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  contactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  contactText: {
    fontSize: 13,
    fontWeight: '500',
    flex: 1,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flexWrap: 'wrap',
    marginTop: 2,
  },
  metaBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    maxWidth: '60%',
  },
  metaBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  vitalsCard: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 16,
    gap: 14,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 12,
  },
  vitalsSectionTitle: {
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  vitalsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  vitalItem: {
    width: '47.5%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 11,
    paddingHorizontal: 12,
  },
  vitalIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  vitalTextStack: {
    flex: 1,
    gap: 1,
  },
  vitalLabel: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  vitalValueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 3,
  },
  vitalValue: {
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  vitalUnit: {
    fontSize: 11,
    fontWeight: '600',
  },
  bmiCategoryLabel: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  ageSubLabel: {
    fontSize: 10,
    fontWeight: '500',
    letterSpacing: 0.2,
  },
});
