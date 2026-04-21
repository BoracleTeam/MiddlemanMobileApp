import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';

import { useProfileTheme } from './useProfileTheme';

type ProfileSnapshot = {
  fullName?: string;
  email?: string;
  phoneNumber?: string;
  avatarUri?: string;
  birthDate?: string; // ISO date string "yyyy-MM-dd"
  gender?: string;
  height?: number;
  weight?: number;
  goal?: string;
} | null;

type ProfileCompletionSectionProps = {
  language: 'vi' | 'en';
  userProfile: ProfileSnapshot;
  onCompleteProfile: () => void;
  onSelectMissingItem: (fieldKey: string) => void;
};

type CompletionItem = {
  key: string;
  labelVi: string;
  labelEn: string;
  icon: keyof typeof MaterialIcons.glyphMap;
  done: boolean;
};

function isValidEmail(email?: string) {
  if (!email) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function isValidBirthYear(value?: string) {
  if (!value) return false;
  const parts = value.split('-');
  if (parts.length !== 3) return false;
  const year = parseInt(parts[0], 10);
  if (isNaN(year) || year < 1900 || year > new Date().getFullYear()) return false;
  return true;
}

function toProgressTone(percent: number) {
  if (percent >= 100) return '#10b981';
  if (percent >= 70) return '#0ea5e9';
  if (percent >= 40) return '#f59e0b';
  return '#ef4444';
}

export function ProfileCompletionSection({
  language,
  userProfile,
  onCompleteProfile,
  onSelectMissingItem,
}: ProfileCompletionSectionProps) {
  const ui = useProfileTheme();
  const uiString = (vi: string, en: string) => (language === 'vi' ? vi : en);
  const [expanded, setExpanded] = useState(false);

  const completion = useMemo(() => {
    const items: CompletionItem[] = [
      {
        key: 'avatar',
        labelVi: 'Ảnh đại diện',
        labelEn: 'Avatar',
        icon: 'account-circle',
        done: !!userProfile?.avatarUri,
      },
      {
        key: 'full-name',
        labelVi: 'Họ và tên',
        labelEn: 'Full name',
        icon: 'badge',
        done: !!userProfile?.fullName?.trim(),
      },
      {
        key: 'email',
        labelVi: 'Email hợp lệ',
        labelEn: 'Valid email',
        icon: 'mail',
        done: isValidEmail(userProfile?.email),
      },
      {
        key: 'phone',
        labelVi: 'Số điện thoại',
        labelEn: 'Phone number',
        icon: 'call',
        done: !!userProfile?.phoneNumber?.trim(),
      },
      {
        key: 'birth-year',
        labelVi: 'Năm sinh',
        labelEn: 'Birth year',
        icon: 'cake',
        done: isValidBirthYear(userProfile?.birthDate),
      },
      {
        key: 'gender',
        labelVi: 'Giới tính',
        labelEn: 'Gender',
        icon: 'wc',
        done: !!userProfile?.gender?.trim(),
      },
      {
        key: 'height',
        labelVi: 'Chiều cao',
        labelEn: 'Height',
        icon: 'straighten',
        done: typeof userProfile?.height === 'number' && userProfile.height > 80 && userProfile.height < 250,
      },
      {
        key: 'weight',
        labelVi: 'Cân nặng',
        labelEn: 'Weight',
        icon: 'monitor-weight',
        done: typeof userProfile?.weight === 'number' && userProfile.weight > 20 && userProfile.weight < 300,
      },
      {
        key: 'goal',
        labelVi: 'Mục tiêu cá nhân',
        labelEn: 'Personal goal',
        icon: 'flag',
        done: !!userProfile?.goal?.trim(),
      },
    ];

    const completedCount = items.filter((item) => item.done).length;
    const totalCount = items.length;
    const percent = Math.round((completedCount / totalCount) * 100);
    const missingItems = items.filter((item) => !item.done);

    return {
      items,
      completedCount,
      totalCount,
      percent,
      missingItems,
      tone: toProgressTone(percent),
    };
  }, [userProfile]);

  const completionTitle =
    completion.percent >= 100
      ? uiString('Hồ sơ đã hoàn thiện', 'Profile completed')
      : uiString('Mức độ hoàn thiện hồ sơ', 'Profile completion');

  const completionSubtitle =
    completion.percent >= 100
      ? uiString('Tuyệt vời! Hồ sơ của bạn đã đầy đủ.', 'Great job! Your profile is fully completed.')
      : uiString(
          `Bạn đã hoàn thành ${completion.completedCount}/${completion.totalCount} mục.`,
          `You completed ${completion.completedCount}/${completion.totalCount} items.`
        );

  const animatedProgress = useRef(new Animated.Value(completion.percent)).current;
  const pulseScale = useRef(new Animated.Value(1)).current;
  const prevPercent = useRef(completion.percent);

  useEffect(() => {
    Animated.timing(animatedProgress, {
      toValue: completion.percent,
      duration: 380,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();

    if (completion.percent > prevPercent.current) {
      pulseScale.setValue(1);
      Animated.sequence([
        Animated.timing(pulseScale, {
          toValue: 1.08,
          duration: 170,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.spring(pulseScale, {
          toValue: 1,
          useNativeDriver: true,
          friction: 6,
          tension: 90,
        }),
      ]).start();
    }

    prevPercent.current = completion.percent;
  }, [animatedProgress, completion.percent, pulseScale]);

  const progressWidth = animatedProgress.interpolate({
    inputRange: [0, 100],
    outputRange: ['0%', '100%'],
  });

  const firstMissingItem = completion.missingItems[0];

  return (
    <View style={[styles.card, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}> 
      <View style={styles.headerRow}>
        <View style={styles.headerTitleWrap}>
          <Text style={[styles.sectionTitle, { color: ui.textPrimary }]}>{completionTitle}</Text>
          <Text style={[styles.sectionSubTitle, { color: ui.textSecondary }]}>{completionSubtitle}</Text>
        </View>

        <Animated.View
          style={[
            styles.percentBadge,
            { backgroundColor: `${completion.tone}22`, borderColor: `${completion.tone}66` },
            { transform: [{ scale: pulseScale }] },
          ]}
        >
          <Text style={[styles.percentText, { color: completion.tone }]}>{completion.percent}%</Text>
        </Animated.View>
      </View>

      <View style={[styles.progressTrack, { backgroundColor: ui.inputBackground, borderColor: ui.divider }]}> 
        <Animated.View
          style={[
            styles.progressFill,
            {
              width: progressWidth,
              backgroundColor: completion.tone,
            },
          ]}
        />
      </View>

      <View style={styles.summaryRow}>
        <View style={[styles.summaryPill, { backgroundColor: ui.inputBackground, borderColor: ui.divider }]}> 
          <MaterialIcons name="check-circle" size={14} color={ui.successColor} />
          <Text style={[styles.summaryPillText, { color: ui.textPrimary }]}> 
            {completion.completedCount}/{completion.totalCount} {uiString('mục xong', 'done')}
          </Text>
        </View>

        <View style={styles.summaryActions}>
          {firstMissingItem && (
            <Pressable
              onPress={() => onSelectMissingItem(firstMissingItem.key)}
              style={({ pressed }) => [
                styles.miniActionBtn,
                { backgroundColor: ui.chipBackground, borderColor: ui.chipBorder },
                pressed && { opacity: 0.85 },
              ]}
            >
              <MaterialIcons name="edit" size={12} color={ui.primaryButton} />
              <Text style={[styles.miniActionText, { color: ui.textPrimary }]}>{uiString('Điền ngay', 'Fill now')}</Text>
            </Pressable>
          )}

          <Pressable
            onPress={() => setExpanded((prev) => !prev)}
            style={({ pressed }) => [
              styles.expandBtn,
              { backgroundColor: ui.chipBackground, borderColor: ui.chipBorder },
              pressed && { opacity: 0.85 },
            ]}
          >
            <Text style={[styles.expandBtnText, { color: ui.textPrimary }]}> 
              {expanded ? uiString('Thu gọn', 'Collapse') : uiString('Chi tiết', 'Details')}
            </Text>
            <MaterialIcons name={expanded ? 'expand-less' : 'expand-more'} size={18} color={ui.textSecondary} />
          </Pressable>
        </View>
      </View>

      {!expanded && completion.missingItems.length > 0 && (
        <Text style={[styles.compactMissingText, { color: ui.textSecondary }]} numberOfLines={1}>
          {uiString('Thiếu ưu tiên:', 'Priority missing:')} {language === 'vi' ? completion.missingItems[0].labelVi : completion.missingItems[0].labelEn}
          {completion.missingItems.length > 1
            ? ` ${uiString('và', 'and')} ${completion.missingItems.length - 1} ${uiString('mục khác', 'more items')}`
            : ''}
        </Text>
      )}

      {expanded && (
        <View style={styles.grid}>
          {completion.items.map((item) => (
            <Pressable
              key={item.key}
              disabled={item.done}
              onPress={() => onSelectMissingItem(item.key)}
              style={[
                styles.item,
                {
                  backgroundColor: item.done ? `${ui.successColor}18` : ui.chipBackground,
                  borderColor: item.done ? `${ui.successColor}44` : ui.chipBorder,
                },
                !item.done && { borderStyle: 'dashed' },
              ]}
            >
              <View style={styles.itemLeft}>
                <View style={[styles.itemIconWrap, { backgroundColor: item.done ? `${ui.successColor}22` : ui.inputBackground }]}> 
                  <MaterialIcons name={item.icon} size={15} color={item.done ? ui.successColor : ui.textMuted} />
                </View>
                <Text style={[styles.itemLabel, { color: ui.textPrimary }]}>{language === 'vi' ? item.labelVi : item.labelEn}</Text>
              </View>

              <MaterialIcons
                name={item.done ? 'check-circle' : 'arrow-forward-ios'}
                size={16}
                color={item.done ? ui.successColor : ui.textMuted}
              />
            </Pressable>
          ))}
        </View>
      )}

      {(expanded || completion.percent >= 100) && (
        <Pressable
          onPress={onCompleteProfile}
          style={({ pressed }) => [
            styles.ctaButton,
            {
              backgroundColor: completion.percent >= 100 ? `${ui.successColor}` : ui.primaryButton,
            },
            pressed && { opacity: 0.85 },
          ]}
        >
          <MaterialIcons name={completion.percent >= 100 ? 'verified' : 'edit'} size={18} color="#ffffff" />
          <Text style={styles.ctaText}>
            {completion.percent >= 100
              ? uiString('Cập nhật hồ sơ', 'Update profile')
              : uiString('Hoàn thiện ngay', 'Complete now')}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 16,
    borderRadius: 24,
    borderWidth: 1.5,
    gap: 14,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.04,
    shadowRadius: 14,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 12,
  },
  headerTitleWrap: {
    flex: 1,
    gap: 4,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  sectionSubTitle: {
    fontSize: 13,
    fontWeight: '600',
  },
  percentBadge: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  percentText: {
    fontSize: 13,
    fontWeight: '800',
  },
  progressTrack: {
    height: 12,
    borderRadius: 999,
    borderWidth: 1,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
  },
  grid: {
    gap: 8,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  summaryActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  summaryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  summaryPillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  expandBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  expandBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  miniActionBtn: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  miniActionText: {
    fontSize: 12,
    fontWeight: '700',
  },
  compactMissingText: {
    fontSize: 12,
    fontWeight: '600',
  },
  item: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  itemLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  itemIconWrap: {
    width: 24,
    height: 24,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemLabel: {
    fontSize: 13,
    fontWeight: '700',
    flexShrink: 1,
  },
  missingHint: {
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 18,
  },
  ctaButton: {
    marginTop: 2,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  ctaText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
});
