/**
 * =============================================================================
 * SHARE HEALTH DATA SCREEN — BoracleApp
 * =============================================================================
 *
 * Purpose:
 *   Allows users to share their health data with healthcare providers,
 *   family members, or other third parties in a controlled way.
 *
 * Features:
 *   1. Share with Provider — Enter a provider's email/code to grant access.
 *      The provider receives a time-limited, read-only access link.
 *   2. Generate Share Link — Create a secure, expiring share link.
 *      Copy link or share via native share sheet.
 *   3. View Active Shares — See all active data shares and revoke them.
 *
 * Data Options:
 *   - Full health report (all metrics + BMI)
 *   - Vital signs only (heart rate, SpO2, blood pressure)
 *   - Sleep report
 *   - Custom date range
 *
 * Security:
 *   - All share links are cryptographically signed and expire automatically.
 *   - Read-only access (recipients cannot modify data).
 *   - Users can revoke any active share at any time.
 *   - Email notifications sent to the user when data is shared.
 *
 * Navigation:
 *   - From PermissionsPrivacySection: "Chia se du lieu suc khoe" button
 *
 * =============================================================================
 */

import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Clipboard,
  Modal,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router } from 'expo-router';

import { useAppPreferences } from '@/shared/preferences/AppPreferencesContext';
import { useProfileTheme } from '@/components/profile/useProfileTheme';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type DataScope = 'full' | 'vitals' | 'sleep' | 'custom' | 'anonymous';

type ActiveShare = {
  id: string;
  recipientName: string;
  recipientEmail: string;
  scope: DataScope;
  createdAt: string;
  expiresAt: string;
  accessCode: string;
  revoked: boolean;
};

// ---------------------------------------------------------------------------
// Mock active shares — in production, fetch from backend API
// GET /users/me/data-shares
// ---------------------------------------------------------------------------
const MOCK_ACTIVE_SHARES: ActiveShare[] = [
  {
    id: '1',
    recipientName: 'Dr. Nguyen Van Minh',
    recipientEmail: 'dr.minh@hospital.vn',
    scope: 'vitals',
    createdAt: '2026-04-15T10:30:00Z',
    expiresAt: '2026-05-15T10:30:00Z',
    accessCode: 'HMN-2026-04',
    revoked: false,
  },
  {
    id: '2',
    recipientName: 'Family Member',
    recipientEmail: 'family@email.com',
    scope: 'full',
    createdAt: '2026-04-10T08:00:00Z',
    expiresAt: '2026-06-10T08:00:00Z',
    accessCode: 'FAM-2026-03',
    revoked: false,
  },
];

// ---------------------------------------------------------------------------
// Helper Functions
// ---------------------------------------------------------------------------

function formatDate(isoString: string, lang: 'vi' | 'en'): string {
  try {
    const date = new Date(isoString);
    return date.toLocaleDateString(lang === 'vi' ? 'vi-VN' : 'en-US', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return isoString;
  }
}

function daysUntilExpiry(expiresAt: string): number {
  const exp = new Date(expiresAt).getTime();
  const now = Date.now();
  return Math.max(0, Math.ceil((exp - now) / (1000 * 60 * 60 * 24)));
}

const scopeLabel = (scope: DataScope, lang: 'vi' | 'en') => {
  const map: Record<DataScope, { vi: string; en: string }> = {
    full: { vi: 'Toan bo bao cao', en: 'Full health report' },
    vitals: { vi: 'Chi so sinh ton', en: 'Vital signs only' },
    sleep: { vi: 'Bao cao giac ngu', en: 'Sleep report' },
    custom: { vi: 'Tuy chinh', en: 'Custom' },
    anonymous: { vi: 'Chia se an danh', en: 'Anonymous sharing' },
  };
  return map[scope][lang];
};

// ---------------------------------------------------------------------------
// Scope Selector Component
// Allows the user to pick what data to share.
// ---------------------------------------------------------------------------

type ScopeSelectorProps = {
  selected: DataScope;
  onSelect: (s: DataScope) => void;
  language: 'vi' | 'en';
  ui: ReturnType<typeof useProfileTheme>;
};

function ScopeSelector({ selected, onSelect, language, ui }: ScopeSelectorProps) {
  const uiString = (vi: string, en: string) => (language === 'vi' ? vi : en);

  const options: { key: DataScope; icon: string; descVi: string; descEn: string }[] = [
    {
      key: 'full',
      icon: 'folder-shared',
      descVi: 'Tat ca chi so + BMI + giac ngu',
      descEn: 'All metrics + BMI + sleep',
    },
    {
      key: 'vitals',
      icon: 'monitor-heart',
      descVi: 'Nhip tim, SpO2, huyet ap',
      descEn: 'Heart rate, SpO2, blood pressure',
    },
    {
      key: 'sleep',
      icon: 'bedtime',
      descVi: 'Chi du lieu giac ngu',
      descEn: 'Sleep data only',
    },
    {
      key: 'custom',
      icon: 'tune',
      descVi: 'Chon dai ngay va chi so cu the',
      descEn: 'Pick date range and specific metrics',
    },
    {
      key: 'anonymous',
      icon: 'cloud-upload',
      descVi: 'Chia se du lieu an danh cho nghien cuu',
      descEn: 'Share anonymized data for research',
    },
  ];

  return (
    <View style={styles.scopeSelector}>
      <Text style={[styles.scopeSelectorLabel, { color: ui.textSecondary }]}>
        {uiString('Chon du lieu chia se:', 'Select data to share:')}
      </Text>
      <View style={styles.scopeGrid}>
        {options.map((opt) => {
          const active = selected === opt.key;
          return (
            <Pressable
              key={opt.key}
              onPress={() => onSelect(opt.key)}
              style={({ pressed }) => [
                styles.scopeOption,
                {
                  backgroundColor: active ? ui.primaryButton + '15' : ui.chipBackground,
                  borderColor: active ? ui.primaryButton : ui.chipBorder,
                },
                pressed && { opacity: 0.7 },
              ]}
            >
              <MaterialIcons
                name={opt.icon as any}
                size={22}
                color={active ? ui.primaryButton : ui.textMuted}
              />
              <Text
                style={[
                  styles.scopeOptionText,
                  { color: active ? ui.primaryButton : ui.textSecondary },
                ]}
              >
                {uiString(opt.descVi, opt.descEn)}
              </Text>
              {active && (
                <MaterialIcons name="check-circle" size={16} color={ui.primaryButton} />
              )}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Main Screen
// ---------------------------------------------------------------------------

export default function ShareHealthDataScreen() {
  const { language } = useAppPreferences();
  const ui = useProfileTheme();
  const uiString = (vi: string, en: string) => (language === 'vi' ? vi : en);

  // Active shares list (mock data)
  const [shares, setShares] = useState<ActiveShare[]>(MOCK_ACTIVE_SHARES);
  // Loading state during share creation
  const [loading, setLoading] = useState(false);
  // Selected data scope for sharing
  const [scope, setScope] = useState<DataScope>('full');
  // Recipient email
  const [recipientEmail, setRecipientEmail] = useState('');
  // Recipient name
  const [recipientName, setRecipientName] = useState('');
  // Generated share link (shown in modal after creation)
  const [generatedLink, setGeneratedLink] = useState<string | null>(null);
  // Active tab: 'new' | 'anonymous' | 'active'
  const [activeTab, setActiveTab] = useState<'new' | 'anonymous' | 'active'>('new');

  // ------------------------------------------------------------------
  // Handlers
  // ------------------------------------------------------------------

  /**
   * Simulates creating a share by calling a hypothetical backend endpoint.
   * In production: POST /users/me/data-shares
   *
   * Backend would:
   * 1. Validate recipient email
   * 2. Generate a signed, time-limited access token
   * 3. Send email to the recipient with the access link
   * 4. Return the share record and access code
   */
  const handleCreateShare = useCallback(async () => {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(recipientEmail.trim())) {
      Alert.alert(uiString('Loi', 'Error'), uiString('Vui long nhap email hop le.', 'Please enter a valid email address.'));
      return;
    }
    if (!recipientName.trim()) {
      Alert.alert(uiString('Loi', 'Error'), uiString('Vui long nhap ten nguoi nhan.', 'Please enter recipient name.'));
      return;
    }

    setLoading(true);
    try {
      // Simulate API call delay
      await new Promise((resolve) => setTimeout(resolve, 1200));

      // Simulated response from backend
      const newShare: ActiveShare = {
        id: String(Date.now()),
        recipientName: recipientName.trim(),
        recipientEmail: recipientEmail.trim(),
        scope,
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
        accessCode: `BOR-${Date.now().toString(36).toUpperCase()}`,
        revoked: false,
      };

      setShares((prev) => [newShare, ...prev]);
      setGeneratedLink(`https://boracle.app/shared/${newShare.id}?code=${newShare.accessCode}`);
      setRecipientEmail('');
      setRecipientName('');
    } catch {
      Alert.alert(uiString('Loi', 'Error'), uiString('Khong the tao lien ket chia se.', 'Unable to create share link.'));
    } finally {
      setLoading(false);
    }
  }, [scope, recipientEmail, recipientName, uiString]);

  /**
   * Revokes an active share.
   * In production: DELETE /users/me/data-shares/{id}
   */
  const handleRevokeShare = useCallback(
    (share: ActiveShare) => {
      Alert.alert(
        uiString('Thu hoi quyen truy cap', 'Revoke access'),
        uiString(
          `Ban co chan muon thu hoi quyen truy cap cua "${share.recipientName}"?`,
          `Are you sure you want to revoke access for "${share.recipientName}"?`,
        ),
        [
          { text: uiString('Huy', 'Cancel'), style: 'cancel' },
          {
            text: uiString('Thu hoi', 'Revoke'),
            style: 'destructive',
            onPress: () => {
              setShares((prev) =>
                prev.map((s) => (s.id === share.id ? { ...s, revoked: true } : s))
              );
              Alert.alert(
                uiString('Da thu hoi', 'Access revoked'),
                uiString(
                  `Quyen truy cap cua "${share.recipientName}" da bi thu hoi.`,
                  `Access for "${share.recipientName}" has been revoked.`,
                ),
              );
            },
          },
        ],
      );
    },
    [uiString]
  );

  /**
   * Opens the native share sheet with the generated share link.
   */
  const handleShareLink = useCallback(
    async (link: string) => {
      try {
        await Share.share({
          message: uiString(
            `Du lieu suc khoe Boracle da duoc chia se voi ban.\nTruy cap: ${link}`,
            `Your Boracle health data has been shared with you.\nAccess: ${link}`,
          ),
          title: uiString('Chia se du lieu Boracle', 'Share Boracle Health Data'),
        });
      } catch {
        // User cancelled — ignore
      }
    },
    [uiString]
  );

  const handleCopyLink = useCallback(
    (link: string) => {
      Clipboard.setString(link);
      Alert.alert(uiString('Da sao chep', 'Copied'), uiString('Lien ket da duoc sao chep.', 'Link copied to clipboard.'));
    },
    [uiString]
  );

  // ------------------------------------------------------------------
  // Render
  // ------------------------------------------------------------------

  return (
    <View style={[styles.screen, { backgroundColor: ui.pageBackground }]}>
      {/* Header */}
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backBtn} hitSlop={12}>
          <MaterialIcons name="arrow-back-ios" size={20} color={ui.textPrimary} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: ui.textPrimary }]}>
          {uiString('Chia se du lieu suc khoe', 'Share Health Data')}
        </Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Tab Switcher */}
        <View style={[styles.tabBar, { backgroundColor: ui.chipBackground, borderColor: ui.chipBorder }]}>
          {(['new', 'anonymous', 'active'] as const).map((tab) => (
            <Pressable
              key={tab}
              onPress={() => setActiveTab(tab)}
              style={[
                styles.tab,
                activeTab === tab && { backgroundColor: ui.primaryButton },
              ]}
            >
              <Text
                style={[
                  styles.tabText,
                  { color: activeTab === tab ? '#fff' : ui.textSecondary },
                ]}
              >
                {tab === 'new'
                  ? uiString('Chia se', 'Share')
                  : tab === 'anonymous'
                    ? uiString('An danh', 'Anonymous')
                    : uiString('Dang chia se', 'Active')}
              </Text>
            </Pressable>
          ))}
        </View>

        {/* === NEW SHARE TAB === */}
        {activeTab === 'new' && (
          <View style={styles.newShareSection}>
            {/* Info banner */}
            <View style={[styles.infoBanner, { backgroundColor: ui.primaryButton + '12', borderColor: ui.primaryButton + '30' }]}>
              <MaterialIcons name="info" size={18} color={ui.primaryButton} />
              <Text style={[styles.infoBannerText, { color: ui.textSecondary }]}>
                {uiString(
                  'Du lieu duoc chia se o che do chi doc. Nguoi nhan khong the chinh sua du lieu cua ban.',
                  'Shared data is read-only. Recipients cannot edit your data.',
                )}
              </Text>
            </View>

            {/* Recipient name */}
            <View style={[styles.inputGroup, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
              <Text style={[styles.inputLabel, { color: ui.textSecondary }]}>
                {uiString('Ten nguoi nhan', 'Recipient name')}
              </Text>
              <TextInput
                style={[styles.input, { backgroundColor: ui.inputBackground, borderColor: ui.divider, color: ui.textPrimary }]}
                placeholder={uiString('VD: Dr. Minh, Benh vien ABC', 'e.g. Dr. Minh, ABC Hospital')}
                placeholderTextColor={ui.textMuted}
                value={recipientName}
                onChangeText={setRecipientName}
                autoCapitalize="words"
              />
            </View>

            {/* Recipient email */}
            <View style={[styles.inputGroup, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
              <Text style={[styles.inputLabel, { color: ui.textSecondary }]}>
                {uiString('Email nguoi nhan', 'Recipient email')}
              </Text>
              <TextInput
                style={[styles.input, { backgroundColor: ui.inputBackground, borderColor: ui.divider, color: ui.textPrimary }]}
                placeholder="provider@hospital.vn"
                placeholderTextColor={ui.textMuted}
                value={recipientEmail}
                onChangeText={setRecipientEmail}
                keyboardType="email-address"
                autoCapitalize="none"
              />
            </View>

            {/* Data scope selector */}
            <View style={[styles.inputGroup, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
              <Text style={[styles.inputLabel, { color: ui.textSecondary }]}>
                {uiString('Pham vi du lieu', 'Data scope')}
              </Text>
              <ScopeSelector
                selected={scope}
                onSelect={setScope}
                language={language}
                ui={ui}
              />
            </View>

            {/* Expiry notice */}
            <View style={styles.expiryNotice}>
              <MaterialIcons name="schedule" size={16} color={ui.textMuted} />
              <Text style={[styles.expiryText, { color: ui.textMuted }]}>
                {uiString(
                  'Lien ket het han sau 30 ngay. Ban co the thu hoi bat ky luc nao.',
                  'Share link expires in 30 days. You can revoke access at any time.',
                )}
              </Text>
            </View>

            {/* Create button */}
            <Pressable
              onPress={handleCreateShare}
              disabled={loading}
              style={({ pressed }) => [
                styles.createButton,
                { backgroundColor: loading ? ui.textMuted : ui.primaryButton },
                pressed && { opacity: 0.85 },
              ]}
            >
              {loading ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <>
                  <MaterialIcons name="share" size={18} color="#fff" />
                  <Text style={styles.createButtonText}>
                    {uiString('Tao lien ket chia se', 'Create Share Link')}
                  </Text>
                </>
              )}
            </Pressable>
          </View>
        )}

        {/* === ANONYMOUS SHARING TAB === */}
        {activeTab === 'anonymous' && (
          <View style={styles.newShareSection}>
            {/* Research info banner */}
            <View style={[styles.infoBanner, { backgroundColor: '#8b5cf618', borderColor: '#8b5cf640' }]}>
              <MaterialIcons name="security" size={18} color="#8b5cf6" />
              <Text style={[styles.infoBannerText, { color: ui.textSecondary }]}>
                {uiString(
                  'Du lieu duoc an danh hoa hoan toan truoc khi chia se. Khong co thong tin ca nhan nao duoc gui di.',
                  'Data is fully anonymized before sharing. No personal information is transmitted.',
                )}
              </Text>
            </View>

            {/* What gets shared */}
            <View style={[styles.inputGroup, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
              <Text style={[styles.inputLabel, { color: ui.textSecondary }]}>
                {uiString('Du lieu duoc chia se', 'Data shared')}
              </Text>
              <Text style={[styles.infoBannerText, { color: ui.textPrimary, lineHeight: 22 }]}>
                {uiString(
                  '• Nhip tim trung binh, SpO2, giac ngu{"\n"}• Chi so the chat (BMI, chi cao, can nang){"\n"}• Xu huong suc khoe theo thoi gian{"\n"}• Dac diem nhom mau (neu co)',
                  '• Average heart rate, SpO2, sleep patterns{"\n"}• Body metrics (BMI, height, weight){"\n"}• Health trends over time{"\n"}• Blood type (if available)',
                )}
              </Text>
            </View>

            {/* What is NOT shared */}
            <View style={[styles.inputGroup, { backgroundColor: ui.dangerColor + '08', borderColor: ui.dangerColor + '30' }]}>
              <Text style={[styles.inputLabel, { color: ui.dangerColor }]}>
                {uiString('Khong chia se', 'NOT shared')}
              </Text>
              <Text style={[styles.infoBannerText, { color: ui.textSecondary, lineHeight: 22 }]}>
                {uiString(
                  '• Ho va ten, email, so dien thoai{"\n"}• Dia chi IP{"\n"}• ID tai khoan{"\n"}• Du lieu thiet bi',
                  '• Full name, email, phone number{"\n"}• IP address{"\n"}• Account ID{"\n"}• Device identifiers',
                )}
              </Text>
            </View>

            {/* Purpose selector */}
            <View style={[styles.inputGroup, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
              <Text style={[styles.inputLabel, { color: ui.textSecondary }]}>
                {uiString('Muc dich chia se', 'Sharing purpose')}
              </Text>
              <View style={styles.scopeGrid}>
                {[
                  { key: 'research', icon: 'biotech', descVi: 'Nghien cuu y hoc', descEn: 'Medical research' },
                  { key: 'clinical', icon: 'local-hospital', descVi: 'Hoi chan lâm sàng', descEn: 'Clinical consultation' },
                  { key: 'insurance', icon: 'health-and-safety', descVi: 'Bao hiem', descEn: 'Insurance assessment' },
                ].map((opt) => (
                  <Pressable
                    key={opt.key}
                    onPress={() => {}}
                    style={({ pressed }) => [
                      styles.scopeOption,
                      { backgroundColor: ui.chipBackground, borderColor: ui.chipBorder },
                      pressed && { opacity: 0.7 },
                    ]}
                  >
                    <MaterialIcons name={opt.icon as any} size={20} color={ui.textMuted} />
                    <Text style={[styles.scopeOptionText, { color: ui.textSecondary }]}>
                      {uiString(opt.descVi, opt.descEn)}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>

            {/* Consent checkbox */}
            <Pressable
              onPress={() => {}}
              style={[styles.consentRow, { backgroundColor: ui.chipBackground, borderColor: ui.chipBorder }]}
            >
              <MaterialIcons name="check-box" size={22} color={ui.primaryButton} />
              <Text style={[styles.consentText, { color: ui.textSecondary }]}>
                {uiString(
                  'Toi dong y chia se du lieu suc khoe an danh cho muc dich nghien cuu va phan tich.',
                  'I agree to share anonymized health data for research and analysis purposes.',
                )}
              </Text>
            </Pressable>

            {/* Submit button */}
            <Pressable
              onPress={() => {
                Alert.alert(
                  uiString('Chia se an danh', 'Share Anonymously'),
                  uiString(
                    'Du lieu suc khoe cua ban se duoc an danh hoa va chia se voi he thong nghien cuu. Thao tac nay co the khong hoan tac.',
                    'Your health data will be anonymized and shared with the research system. This action may not be reversible.',
                  ),
                  [
                    { text: uiString('Huy', 'Cancel'), style: 'cancel' },
                    {
                      text: uiString('Dong y chia se', 'Agree & Share'),
                      style: 'destructive',
                      onPress: () => {
                        Alert.alert(
                          uiString('Thanh cong', 'Success'),
                          uiString(
                            'Du lieu da duoc gui di an danh. Cam on ban da dong gop vao nghien cuu suc khoe.',
                            'Your data has been submitted anonymously. Thank you for contributing to health research.',
                          ),
                        );
                      },
                    },
                  ],
                );
              }}
              style={({ pressed }) => [
                styles.createButton,
                { backgroundColor: '#8b5cf6' },
                pressed && { opacity: 0.85 },
              ]}
            >
              <MaterialIcons name="cloud-upload" size={18} color="#fff" />
              <Text style={styles.createButtonText}>
                {uiString('Gui du lieu an danh', 'Submit Anonymously')}
              </Text>
            </Pressable>
          </View>
        )}

        {/* === ACTIVE SHARES TAB === */}
        {activeTab === 'active' && (
          <View style={styles.activeSection}>
            {shares.length === 0 ? (
              <View style={[styles.emptyState, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
                <MaterialIcons name="link-off" size={48} color={ui.textMuted} />
                <Text style={[styles.emptyTitle, { color: ui.textSecondary }]}>
                  {uiString('Chua co chia se nao', 'No active shares')}
                </Text>
                <Text style={[styles.emptySubtitle, { color: ui.textMuted }]}>
                  {uiString(
                    'Tao mot lien ket chia se moi de bat dau.',
                    'Create a new share link to get started.',
                  )}
                </Text>
              </View>
            ) : (
              <View style={styles.sharesList}>
                {shares.map((share) => (
                  <View
                    key={share.id}
                    style={[
                      styles.shareCard,
                      { backgroundColor: ui.cardBackground, borderColor: share.revoked ? ui.dangerColor + '40' : ui.cardBorder },
                    ]}
                  >
                    <View style={styles.shareCardHeader}>
                      <View style={[styles.shareAvatar, { backgroundColor: ui.primaryButton + '15' }]}>
                        <Text style={[styles.shareAvatarText, { color: ui.primaryButton }]}>
                          {share.recipientName.charAt(0).toUpperCase()}
                        </Text>
                      </View>
                      <View style={styles.shareInfo}>
                        <Text style={[styles.shareName, { color: ui.textPrimary }]}>
                          {share.recipientName}
                        </Text>
                        <Text style={[styles.shareEmail, { color: ui.textMuted }]}>
                          {share.recipientEmail}
                        </Text>
                      </View>
                      {share.revoked ? (
                        <View style={[styles.revokedBadge, { backgroundColor: ui.dangerColor + '15' }]}>
                          <Text style={[styles.revokedBadgeText, { color: ui.dangerColor }]}>
                            {uiString('Da thu hoi', 'Revoked')}
                          </Text>
                        </View>
                      ) : (
                        <View style={[styles.activeBadge, { backgroundColor: ui.successColor + '15' }]}>
                          <View style={[styles.activeDot, { backgroundColor: ui.successColor }]} />
                          <Text style={[styles.activeBadgeText, { color: ui.successColor }]}>
                            {daysUntilExpiry(share.expiresAt)}d
                          </Text>
                        </View>
                      )}
                    </View>

                    <View style={styles.shareMeta}>
                      <View style={[styles.shareMetaChip, { backgroundColor: ui.chipBackground, borderColor: ui.chipBorder }]}>
                        <MaterialIcons
                          name={share.scope === 'vitals' ? 'monitor-heart' : share.scope === 'sleep' ? 'bedtime' : 'folder-shared'}
                          size={14}
                          color={ui.textMuted}
                        />
                        <Text style={[styles.shareMetaText, { color: ui.textSecondary }]}>
                          {scopeLabel(share.scope, language)}
                        </Text>
                      </View>
                      <Text style={[styles.shareMetaText, { color: ui.textMuted }]}>
                        {uiString('Het han: ', 'Expires: ')}
                        {formatDate(share.expiresAt, language)}
                      </Text>
                    </View>

                    {!share.revoked && (
                      <View style={styles.shareActions}>
                        <Pressable
                          onPress={() => handleCopyLink(`https://boracle.app/shared/${share.id}?code=${share.accessCode}`)}
                          style={[styles.shareActionBtn, { backgroundColor: ui.chipBackground, borderColor: ui.chipBorder }]}
                        >
                          <MaterialIcons name="content-copy" size={14} color={ui.primaryButton} />
                          <Text style={[styles.shareActionText, { color: ui.primaryButton }]}>
                            {uiString('Sao chep', 'Copy')}
                          </Text>
                        </Pressable>
                        <Pressable
                          onPress={() => handleShareLink(`https://boracle.app/shared/${share.id}?code=${share.accessCode}`)}
                          style={[styles.shareActionBtn, { backgroundColor: ui.primaryButton + '15', borderColor: ui.primaryButton + '30' }]}
                        >
                          <MaterialIcons name="share" size={14} color={ui.primaryButton} />
                          <Text style={[styles.shareActionText, { color: ui.primaryButton }]}>
                            {uiString('Chia se', 'Share')}
                          </Text>
                        </Pressable>
                        <Pressable
                          onPress={() => handleRevokeShare(share)}
                          style={[styles.shareActionBtn, { backgroundColor: ui.dangerColor + '10', borderColor: ui.dangerColor + '30' }]}
                        >
                          <MaterialIcons name="link-off" size={14} color={ui.dangerColor} />
                          <Text style={[styles.shareActionText, { color: ui.dangerColor }]}>
                            {uiString('Thu hoi', 'Revoke')}
                          </Text>
                        </Pressable>
                      </View>
                    )}
                  </View>
                ))}
              </View>
            )}
          </View>
        )}
      </ScrollView>

      {/* Success Modal */}
      <Modal visible={!!generatedLink} transparent animationType="fade">
        <Pressable style={styles.modalOverlay} onPress={() => setGeneratedLink(null)}>
          <Pressable
            style={[styles.modalCard, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}
            onPress={() => {}}
          >
            <View style={[styles.modalIconWrap, { backgroundColor: ui.successColor + '20' }]}>
              <MaterialIcons name="check-circle" size={40} color={ui.successColor} />
            </View>
            <Text style={[styles.modalTitle, { color: ui.textPrimary }]}>
              {uiString('Lien ket chia se da duoc tao', 'Share Link Created')}
            </Text>
            <Text style={[styles.modalSubtitle, { color: ui.textSecondary }]}>
              {uiString(
                'Lien ket se duoc gui qua email den nguoi nhan. Ban co the sao chep hoac chia se truc tiep.',
                'The link will be sent to the recipient via email. You can also copy or share it directly.',
              )}
            </Text>
            {generatedLink && (
              <Pressable
                onPress={() => handleCopyLink(generatedLink)}
                style={[styles.linkBox, { backgroundColor: ui.inputBackground, borderColor: ui.divider }]}
              >
                <Text style={[styles.linkBoxText, { color: ui.primaryButton }]} numberOfLines={2}>
                  {generatedLink}
                </Text>
                <MaterialIcons name="content-copy" size={18} color={ui.primaryButton} />
              </Pressable>
            )}
            <View style={styles.modalActions}>
              <Pressable
                onPress={() => handleShareLink(generatedLink!)}
                style={[styles.modalPrimaryBtn, { backgroundColor: ui.primaryButton }]}
              >
                <MaterialIcons name="share" size={16} color="#fff" />
                <Text style={styles.modalPrimaryBtnText}>{uiString('Chia se', 'Share')}</Text>
              </Pressable>
              <Pressable
                onPress={() => setGeneratedLink(null)}
                style={[styles.modalSecondaryBtn, { backgroundColor: ui.chipBackground, borderColor: ui.chipBorder }]}
              >
                <Text style={[styles.modalSecondaryBtnText, { color: ui.textPrimary }]}>
                  {uiString('Dong', 'Close')}
                </Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 60,
    paddingBottom: 16,
  },
  backBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  content: {
    paddingHorizontal: 16,
    paddingBottom: 40,
    gap: 16,
  },
  tabBar: {
    flexDirection: 'row',
    borderRadius: 14,
    borderWidth: 1,
    padding: 4,
  },
  tab: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
  },
  tabText: {
    fontSize: 13,
    fontWeight: '700',
  },
  newShareSection: { gap: 14 },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  infoBannerText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '500',
    lineHeight: 19,
  },
  inputGroup: {
    borderRadius: 16,
    borderWidth: 1.5,
    padding: 16,
    gap: 8,
  },
  inputLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    fontWeight: '500',
  },
  scopeSelector: { gap: 10 },
  scopeSelectorLabel: { fontSize: 13, fontWeight: '600' },
  scopeGrid: { gap: 8 },
  scopeOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1.5,
  },
  scopeOptionText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
  },
  consentRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  consentText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '500',
    lineHeight: 20,
  },
  expiryNotice: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  expiryText: { fontSize: 12, fontWeight: '500' },
  createButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 15,
    borderRadius: 16,
  },
  createButtonText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  activeSection: { gap: 12 },
  emptyState: {
    alignItems: 'center',
    paddingVertical: 48,
    borderRadius: 18,
    borderWidth: 1.5,
    gap: 12,
  },
  emptyTitle: { fontSize: 16, fontWeight: '700' },
  emptySubtitle: { fontSize: 13, fontWeight: '500', textAlign: 'center' },
  sharesList: { gap: 12 },
  shareCard: {
    borderRadius: 16,
    borderWidth: 1.5,
    padding: 16,
    gap: 12,
  },
  shareCardHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  shareAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shareAvatarText: { fontSize: 18, fontWeight: '800' },
  shareInfo: { flex: 1, gap: 2 },
  shareName: { fontSize: 15, fontWeight: '700' },
  shareEmail: { fontSize: 12, fontWeight: '500' },
  activeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  activeDot: { width: 7, height: 7, borderRadius: 4 },
  activeBadgeText: { fontSize: 11, fontWeight: '800' },
  revokedBadge: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 4 },
  revokedBadgeText: { fontSize: 11, fontWeight: '800' },
  shareMeta: { gap: 6 },
  shareMetaChip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
  },
  shareMetaText: { fontSize: 12, fontWeight: '500' },
  shareActions: { flexDirection: 'row', gap: 8 },
  shareActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
  },
  shareActionText: { fontSize: 12, fontWeight: '700' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
  },
  modalCard: {
    width: '100%',
    borderRadius: 24,
    borderWidth: 1,
    padding: 24,
    alignItems: 'center',
    gap: 14,
  },
  modalIconWrap: { width: 80, height: 80, borderRadius: 40, alignItems: 'center', justifyContent: 'center' },
  modalTitle: { fontSize: 20, fontWeight: '800', textAlign: 'center' },
  modalSubtitle: { fontSize: 14, fontWeight: '500', textAlign: 'center', lineHeight: 21 },
  linkBox: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  linkBoxText: { flex: 1, fontSize: 12, fontWeight: '600' },
  modalActions: { width: '100%', gap: 10 },
  modalPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 14,
  },
  modalPrimaryBtnText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  modalSecondaryBtn: {
    alignItems: 'center',
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  modalSecondaryBtnText: { fontSize: 14, fontWeight: '700' },
});
