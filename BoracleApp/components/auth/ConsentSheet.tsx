import React, { useState } from 'react';
import {
  Modal,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppPreferences } from '@/shared/preferences/AppPreferencesContext';

export interface ConsentResult {
  acceptTerms: boolean;
  acceptPrivacy: boolean;
  shareForResearch: boolean;
}

interface Props {
  visible: boolean;
  onAgree: (result: ConsentResult) => void;
  onCancel: () => void;
}

const NAVY = '#00008B';
const NAVY_LIGHT = '#EEF0FF';
const NAVY_MID = '#3B4FD4';

interface ConsentItemProps {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  iconColor: string;
  iconBg: string;
  title: string;
  description: string;
  linkLabel?: string;
  badge?: string;
  checked: boolean;
  onToggle: () => void;
}

function ConsentItem({
  icon,
  iconColor,
  iconBg,
  title,
  description,
  linkLabel,
  badge,
  checked,
  onToggle,
}: ConsentItemProps) {
  return (
    <TouchableOpacity
      style={[styles.item, checked && styles.itemChecked]}
      onPress={onToggle}
      activeOpacity={0.75}
    >
      <View style={[styles.itemIcon, { backgroundColor: iconBg }]}>
        <Ionicons name={icon} size={22} color={iconColor} />
      </View>

      <View style={styles.itemBody}>
        <View style={styles.itemTitleRow}>
          <Text style={styles.itemTitle}>{title}</Text>
          {badge && (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{badge}</Text>
            </View>
          )}
        </View>
        <Text style={styles.itemDesc}>
          {description}
          {linkLabel && (
            <Text
              style={styles.itemLink}
              onPress={(e) => {
                e.stopPropagation?.();
                router.push('/profile-actions/legal-policies' as any);
              }}
            >
              {' '}{linkLabel} →
            </Text>
          )}
        </Text>
      </View>

      <View style={[styles.toggle, checked && styles.toggleChecked]}>
        {checked && <Ionicons name="checkmark" size={14} color="#fff" />}
      </View>
    </TouchableOpacity>
  );
}

export function ConsentSheet({ visible, onAgree, onCancel }: Props) {
  const { t } = useAppPreferences();
  const insets = useSafeAreaInsets();
  const [terms, setTerms] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [research, setResearch] = useState(false);

  const checkedCount = (terms ? 1 : 0) + (privacy ? 1 : 0);
  const canProceed = terms && privacy;

  function handleAgree() {
    onAgree({ acceptTerms: terms, acceptPrivacy: privacy, shareForResearch: research });
    setTerms(false);
    setPrivacy(false);
    setResearch(false);
  }

  function handleCancel() {
    setTerms(false);
    setPrivacy(false);
    setResearch(false);
    onCancel();
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={handleCancel}
    >
      <StatusBar barStyle="dark-content" />
      <View style={[styles.container, { paddingTop: insets.top }]}>

        {/* Top bar */}
        <View style={styles.topBar}>
          <View style={styles.topBarLeft} />
          <View style={styles.handle} />
          <View style={styles.topBarRight}>
            <TouchableOpacity style={styles.closeBtn} onPress={handleCancel} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Ionicons name="close" size={20} color="#6B7280" />
            </TouchableOpacity>
          </View>
        </View>

        <ScrollView
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
          bounces={false}
        >
          {/* Hero */}
          <View style={styles.hero}>
            <View style={styles.heroIcon}>
              <Ionicons name="shield-checkmark" size={36} color={NAVY} />
            </View>
            <Text style={styles.heroTitle}>{t('auth.consent.heroTitle')}</Text>
            <Text style={styles.heroSub}>{t('auth.consent.heroSub')}</Text>
          </View>

          {/* Progress */}
          <View style={styles.progressRow}>
            <View style={styles.progressBar}>
              <View style={[styles.progressFill, { width: `${(checkedCount / 2) * 100}%` }]} />
            </View>
            <Text style={styles.progressText}>{checkedCount}/2 {t('auth.consent.requiredLabel')}</Text>
          </View>

          {/* Consent items */}
          <View style={styles.items}>
            <ConsentItem
              icon="document-text-outline"
              iconColor="#1D4ED8"
              iconBg="#DBEAFE"
              title={t('auth.consent.terms.title')}
              description={t('auth.consent.terms.desc')}
              linkLabel={t('auth.consent.terms.link')}
              badge={t('auth.consent.badge.required')}
              checked={terms}
              onToggle={() => setTerms((v) => !v)}
            />
            <ConsentItem
              icon="lock-closed-outline"
              iconColor="#7C3AED"
              iconBg="#EDE9FE"
              title={t('auth.consent.privacy.title')}
              description={t('auth.consent.privacy.desc')}
              linkLabel={t('auth.consent.privacy.link')}
              badge={t('auth.consent.badge.required')}
              checked={privacy}
              onToggle={() => setPrivacy((v) => !v)}
            />
            <ConsentItem
              icon="flask-outline"
              iconColor="#059669"
              iconBg="#D1FAE5"
              title={t('auth.consent.research.title')}
              description={t('auth.consent.research.desc')}
              badge={t('auth.consent.badge.optional')}
              checked={research}
              onToggle={() => setResearch((v) => !v)}
            />
          </View>

          <Text style={styles.footnote}>{t('auth.consent.footnote')}</Text>
        </ScrollView>

        {/* Footer */}
        <View style={[styles.footer, { paddingBottom: Math.max(20, insets.bottom) }]}>
          <TouchableOpacity
            style={[styles.agreeBtn, !canProceed && styles.agreeBtnDisabled]}
            onPress={handleAgree}
            disabled={!canProceed}
            activeOpacity={0.85}
          >
            <Text style={styles.agreeBtnText}>
              {canProceed ? t('auth.consent.agreeBtn') : t('auth.consent.agreeBtnPending')}
            </Text>
            {canProceed && <Ionicons name="arrow-forward" size={18} color="#fff" style={{ marginLeft: 6 }} />}
          </TouchableOpacity>
        </View>

      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F9FAFB',
  },

  // Top bar
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 12,
    paddingHorizontal: 20,
    paddingBottom: 12,
  },
  topBarLeft: { flex: 1 },
  topBarRight: { flex: 1, alignItems: 'flex-end' },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#D1D5DB',
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Scroll
  scroll: {
    padding: 20,
    paddingBottom: 8,
    gap: 20,
  },

  // Hero
  hero: {
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
  },
  heroIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: NAVY_LIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  heroTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: '#111827',
    letterSpacing: -0.3,
  },
  heroSub: {
    fontSize: 14,
    color: '#6B7280',
    textAlign: 'center',
    lineHeight: 20,
  },

  // Progress
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  progressBar: {
    flex: 1,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#E5E7EB',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 2,
    backgroundColor: NAVY,
  },
  progressText: {
    fontSize: 12,
    color: '#6B7280',
    fontWeight: '500',
    minWidth: 60,
    textAlign: 'right',
  },

  // Items
  items: {
    gap: 10,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 14,
    gap: 12,
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.06,
        shadowRadius: 3,
      },
      android: { elevation: 1 },
    }),
  },
  itemChecked: {
    borderColor: NAVY,
    backgroundColor: NAVY_LIGHT,
  },
  itemIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  itemBody: {
    flex: 1,
    gap: 3,
  },
  itemTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  itemTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: '#111827',
  },
  badge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 20,
    backgroundColor: '#E5E7EB',
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#6B7280',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  itemDesc: {
    fontSize: 12,
    color: '#6B7280',
    lineHeight: 17,
  },
  itemLink: {
    color: NAVY_MID,
    fontWeight: '500',
  },
  toggle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#D1D5DB',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  toggleChecked: {
    backgroundColor: NAVY,
    borderColor: NAVY,
  },

  // Footnote
  footnote: {
    fontSize: 11,
    color: '#9CA3AF',
    textAlign: 'center',
    lineHeight: 16,
    paddingHorizontal: 8,
  },

  // Footer
  footer: {
    padding: 20,
    paddingBottom: 20,
    backgroundColor: '#F9FAFB',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#E5E7EB',
  },
  agreeBtn: {
    backgroundColor: NAVY,
    borderRadius: 14,
    paddingVertical: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    ...Platform.select({
      ios: {
        shadowColor: NAVY,
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.3,
        shadowRadius: 8,
      },
      android: { elevation: 4 },
    }),
  },
  agreeBtnDisabled: {
    backgroundColor: '#9CA3AF',
    shadowOpacity: 0,
    elevation: 0,
  },
  agreeBtnText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
});
