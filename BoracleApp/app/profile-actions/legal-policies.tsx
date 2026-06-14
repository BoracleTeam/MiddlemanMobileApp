/**
 * =============================================================================
 * LEGAL & POLICIES SCREEN — BoracleApp
 * =============================================================================
 *
 * Purpose:
 *   Displays legal documents that are required for a professional health app:
 *     - Privacy Policy      (Chính sách bảo mật)
 *     - Terms of Service    (Điều khoản sử dụng)
 *     - Data Usage Policy   (Chính sách dữ liệu)
 *
 * Implementation:
 *   Each policy is rendered as a scrollable card with:
 *     - A clear section header and last-updated date
 *     - Summary bullets for quick reading
 *     - Full expandable text (collapsed by default, tap to expand)
 *     - A "Tôi đã đọc" / "I have read" checkbox for key policies
 *
 * Note:
 *   The actual policy text below is a professional template. In production,
 *   replace the policyContent fields with real content reviewed by your
 *   legal team, or load them from a remote API/CDN.
 *
 * Navigation:
 *   - Accessed from PermissionsPrivacySection: "Chính sách & Pháp lý" button
 *   - Or from the new dedicated Legal section in profile settings
 *
 * =============================================================================
 */

import React, { useCallback, useState } from 'react';
import {
  Alert,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router } from 'expo-router';

import { useAppPreferences } from '@/shared/preferences/AppPreferencesContext';
import { useProfileTheme } from '@/components/profile/useProfileTheme';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type PolicyKey = 'privacy' | 'terms' | 'data';

type Policy = {
  key: PolicyKey;
  titleVi: string;
  titleEn: string;
  lastUpdatedVi: string;
  lastUpdatedEn: string;
  /** Short summary shown in collapsed view */
  summaryVi: string;
  summaryEn: string;
  /** Full policy text */
  contentVi: string;
  contentEn: string;
  /** URL to open externally (e.g. website version) */
  externalUrl?: string;
};

// ---------------------------------------------------------------------------
// Policy Content — Professional Template
// Replace with your actual legal content or fetch from an API.
// ---------------------------------------------------------------------------

const POLICIES: Policy[] = [
  {
    key: 'privacy',
    titleVi: 'Chính sách bảo mật',
    titleEn: 'Privacy Policy',
    lastUpdatedVi: 'Cập nhật: 22/04/2026',
    lastUpdatedEn: 'Last updated: April 22, 2026',
    summaryVi:
      'Cam kết bảo vệ dữ liệu cá nhân của bạn. Chúng tôi thu thập tối thiểu dữ liệu cần thiết và không chia sẻ với bên thứ ba khi chưa có sự đồng ý.',
    summaryEn:
      'Committed to protecting your personal data. We collect only what is necessary and do not share it with third parties without your consent.',
    contentVi: `
**1. THÔNG TIN CHÚNG TÔI THU THẬP**

Chúng tôi thu thập các loại thông tin sau:
• Thông tin tài khoản: họ tên, email, số điện thoại, ngày sinh, giới tính.
• Dữ liệu sức khỏe: nhịp tim, SpO2, giấc ngủ, chiều cao, cân nặng, BMI.
• Dữ liệu thiết bị: mã thiết bị BLE, địa chỉ MAC (ẩn danh), nhật ký đăng nhập.

**2. MỤC ĐÍCH SỬ DỤNG**

Dữ liệu được sử dụng để:
• Cung cấp dịch vụ theo dõi sức khỏe cá nhân.
• Phân tích xu hướng sức khỏe và đưa ra gợi ý cải thiện.
• Đồng bộ dữ liệu với Apple Health / Google Health Connect (chỉ khi bạn cho phép).
• Gửi thông báo bảo mật khi phát hiện đăng nhập từ thiết bị mới.

**3. CHIA SẺ DỮ LIỆU**

Chúng tôi KHÔNG bán, cho thuê hoặc chia sẻ dữ liệu cá nhân với bên thứ ba cho mục đích tiếp thị. Dữ liệu có thể được chia sẻ khi:
• Bạn chủ động chọn chia sẻ với nhà cung cấp dịch vụ y tế.
• Yêu cầu pháp lý theo quy định của pháp luật Việt Nam.
• Dịch vụ lưu trữ đám mây (AWS/Google Cloud) để vận hành hệ thống.

**4. BẢO MẬT DỮ LIỆU**

Chúng tôi áp dụng:
• Mã hóa TLS 1.2+ cho tất cả dữ liệu truyền qua mạng.
• Mã hóa AES-256 cho dữ liệu lưu trữ tại database.
• Xác thực JWT với refresh token rotation.
• Giới hạn quyền truy cập theo nguyên tắc least privilege.

**5. QUYỀN CỦA BẠN**

Bạn có quyền:
• Truy cập dữ liệu cá nhân của mình bất kỳ lúc nào.
• Yêu cầu xoá dữ liệu ("Quyền được lãng quên").
• Xuất dữ liệu dưới định dạng JSON.
• Phản đối việc xử lý dữ liệu nhất định.
• Rút lại sự đồng ý bất kỳ lúc nào (ảnh hưởng đến một số tính năng).

**6. LIÊN HỆ**

Nếu có câu hỏi về chính sách bảo mật, vui lòng liên hệ:
📧 boracleplatform@gmail.com
📞 0911527683
    `,
    contentEn: `
**1. INFORMATION WE COLLECT**

We collect the following types of information:
• Account information: full name, email, phone number, date of birth, gender.
• Health data: heart rate, SpO2, sleep hours, height, weight, BMI.
• Device data: BLE device ID, MAC address (anonymized), login logs.

**2. HOW WE USE YOUR DATA**

Your data is used to:
• Provide personal health tracking services.
• Analyze health trends and provide improvement suggestions.
• Sync with Apple Health / Google Health Connect (only with your permission).
• Send security alerts when a new device login is detected.

**3. DATA SHARING**

We do NOT sell, rent, or share personal data with third parties for marketing purposes. Data may be shared when:
• You actively choose to share with healthcare providers.
• Required by Vietnamese law.
• Cloud hosting services (AWS/Google Cloud) to operate the system.

**4. DATA SECURITY**

We implement:
• TLS 1.2+ encryption for all network traffic.
• AES-256 encryption for stored data.
• JWT authentication with refresh token rotation.
• Least-privilege access control.

**5. YOUR RIGHTS**

You have the right to:
• Access your personal data at any time.
• Request data deletion ("Right to be Forgotten").
• Export data in JSON format.
• Object to certain types of data processing.
• Withdraw consent at any time (may affect some features).

**6. CONTACT**

For questions about this policy, contact us:
📧 boracleplatform@gmail.com
📞 0911527683
    `,
  },
  {
    key: 'terms',
    titleVi: 'Điều khoản sử dụng',
    titleEn: 'Terms of Service',
    lastUpdatedVi: 'Cập nhật: 22/04/2026',
    lastUpdatedEn: 'Last updated: April 22, 2026',
    summaryVi:
      'Quy định các quyền và nghĩa vụ khi sử dụng ứng dụng Boracle. Bằng việc sử dụng ứng dụng, bạn đồng ý với các điều khoản này.',
    summaryEn:
      'Defines rights and obligations when using the Boracle app. By using the app, you agree to these terms.',
    contentVi: `
**1. GIỚI THIỆU**

Chào mừng bạn đến với Boracle — ứng dụng theo dõi và cải thiện sức khỏe cá nhân. Khi sử dụng ứng dụng Boracle ("Ứng dụng"), bạn đồng ý bị ràng buộc bởi các Điều khoản Sử dụng này.

**2. ĐIỀU KIỆN SỬ DỤNG**

Bạn phải:
• Từ đủ 16 tuổi trở lên để sử dụng Ứng dụng.
• Cung cấp thông tin chính xác khi đăng ký.
• Chịu trách nhiệm bảo mật thông tin tài khoản của mình.
• Không sử dụng Ứng dụng cho mục đích bất hợp pháp.

**3. TÀI KHOẢN & BẢO MẬT**

• Bạn có trách nhiệm giữ bí mật mật khẩu và mã PIN.
• Bạn đồng ý thông báo ngay cho chúng tôi nếu phát hiện đăng nhập trái phép.
• Chúng tôi có quyền tạm ngưng hoặc chấm dứt tài khoản vi phạm.

**4. DỮ LIỆU SỨC KHỎE & CẢNH BÁO**

• Dữ liệu sức khỏe được hiển thị KHÔNG phải là lời khuyên y khoa.
• Boracle KHÔNG cung cấp chẩn đoán hoặc điều trị bệnh.
• Tham khảo bác sĩ chuyên khoa cho mọi quyết định y tế.

**5. SỞ HỮU TRÍ TUỆ**

Mã nguồn, thiết kế, logo và nội dung của Boracle thuộc quyền sở hữu của Công ty. Người dùng không được sao chép, phân phối hoặc tạo sản phẩm phái sinh khi chưa có sự đồng ý.

**6. GIỚI HẠN TRÁCH NHIỆM**

Boracle không chịu trách nhiệm cho:
• Thiệt hại gián tiếp phát sinh từ việc sử dụng Ứng dụng.
• Mất dữ liệu do sao lưu không đúng cách từ phía người dùng.
• Hành vi của bên thứ ba hoặc thiết bị không tương thích.

**7. THAY ĐỔI ĐIỀU KHOẢN**

Chúng tôi có thể cập nhật Điều khoản này. Thông báo sẽ được gửi qua email và/hoặc đăng trên Ứng dụng. Tiếp tục sử dụng sau khi thay đổi đồng nghĩa với việc bạn chấp nhận điều khoản mới.

**8. LUẬT ÁP DỤNG**

Điều khoản này được điều chỉnh bởi pháp luật Việt Nam. Mọi tranh chấp được giải quyết tại Tòa án có thẩm quyền tại TP. Hồ Chí Minh.
    `,
    contentEn: `
**1. INTRODUCTION**

Welcome to Boracle — a personal health tracking and improvement app. By using the Boracle application ("App"), you agree to be bound by these Terms of Service.

**2. CONDITIONS OF USE**

You must:
• Be at least 16 years old to use the App.
• Provide accurate information during registration.
• Be responsible for keeping your account credentials secure.
• Not use the App for any illegal purpose.

**3. ACCOUNT & SECURITY**

• You are responsible for keeping your password and PIN secret.
• You agree to notify us immediately if you detect unauthorized access.
• We reserve the right to suspend or terminate accounts that violate these terms.

**4. HEALTH DATA & WARNINGS**

• Health data displayed is NOT medical advice.
• Boracle does NOT provide medical diagnosis or treatment.
• Consult a medical professional for all health-related decisions.

**5. INTELLECTUAL PROPERTY**

BOracle's source code, design, logos, and content are proprietary. Users may not copy, distribute, or create derivative works without prior written consent.

**6. LIMITATION OF LIABILITY**

BOracle is not liable for:
• Indirect damages arising from use of the App.
• Data loss due to improper user backups.
• Third-party actions or incompatible devices.

**7. CHANGES TO TERMS**

We may update these Terms. Notice will be sent via email and/or posted in the App. Continuing to use the App after changes constitutes acceptance of the new terms.

**8. APPLICABLE LAW**

These Terms are governed by Vietnamese law. All disputes shall be resolved at the competent Court of Ho Chi Minh City.
    `,
  },
  {
    key: 'data',
    titleVi: 'Chính sách dữ liệu',
    titleEn: 'Data Usage Policy',
    lastUpdatedVi: 'Cập nhật: 22/04/2026',
    lastUpdatedEn: 'Last updated: April 22, 2026',
    summaryVi:
      'Mô tả cách Boracle thu thập, xử lý, lưu trữ và xoá dữ liệu người dùng. Cam kết minh bạch và tuân thủ quy định về bảo vệ dữ liệu cá nhân.',
    summaryEn:
      'Describes how Boracle collects, processes, stores, and deletes user data. Committed to transparency and compliance with personal data protection regulations.',
    contentVi: `
**1. NGUYÊN TẮC THU THẬP DỮ LIỆU**

• Tối thiểu hoá: Chỉ thu thập dữ liệu cần thiết cho dịch vụ.
• Minh bạch: Người dùng biết rõ dữ liệu gì được thu thập và vì sao.
• Có sự đồng ý: Không thu thập ngoài phạm vi đã đồng ý.

**2. CÁC LOẠI DỮ LIỆU ĐƯỢC XỬ LÝ**

| Loại dữ liệu | Mục đích | Cơ sở pháp lý |
|---|---|---|
| Thông tin tài khoản | Xác thực, liên lạc | Thực hiện hợp đồng |
| Dữ liệu sức khỏe | Theo dõi sức khỏe | Sự đồng ý của bạn |
| Nhật ký đăng nhập | Bảo mật | Lợi ích hợp pháp |
| Dữ liệu thiết bị BLE | Kết nối thiết bị | Sự đồng ý của bạn |

**3. THỜI GIAN LƯU TRỮ**

• Dữ liệu tài khoản: Lưu trong suốt thời gian sử dụng + 24 tháng sau khi xoá tài khoản.
• Dữ liệu sức khỏe: Lưu trong suốt thời gian sử dụng + 12 tháng sau xoá tài khoản.
• Nhật ký hệ thống: Lưu 90 ngày cho mục đích bảo mật.

**4. QUY TRÌNH XOÁ DỮ LIỆU**

Khi bạn xoá tài khoản:
1. Dữ liệu cá nhân được ẩn danh hoặc xoá trong vòng 30 ngày.
2. Bản sao lưu được xoá trong vòng 90 ngày tiếp theo.
3. Thông báo xác nhận được gửi qua email.
4. Không thể khôi phục sau khi xoá.

**5. CHUYỂN DỮ LIỆU QUỐC TẾ**

Dữ liệu có thể được lưu trữ trên server tại Singapore (AWS ap-southeast-1) hoặc Việt Nam (VNPT Cloud). Việc chuyển tuân thủ Điều 35 Nghị định 13/2023/NĐ-CP về bảo vệ dữ liệu cá nhân.

**6. BÁO CÁO VI PHẠM**

Nếu phát hiện vi phạm dữ liệu, chúng tôi sẽ:
• Thông báo cho bạn qua email trong vòng 72 giờ.
• Báo cáo Cục An toàn thông tin (AIT) trong vòng 72 giờ.
• Công khai thông tin vi phạm trên website trong vòng 30 ngày.
    `,
    contentEn: `
**1. DATA COLLECTION PRINCIPLES**

• Minimization: Only collect data necessary for the service.
• Transparency: You know exactly what data is collected and why.
• Consent: No data collected outside the agreed scope.

**2. TYPES OF DATA PROCESSED**

| Data Type | Purpose | Legal Basis |
|---|---|---|
| Account information | Authentication, contact | Contract performance |
| Health data | Health tracking | Your consent |
| Login logs | Security | Legitimate interest |
| BLE device data | Device connection | Your consent |

**3. DATA RETENTION PERIODS**

• Account data: Retained during use + 24 months after account deletion.
• Health data: Retained during use + 12 months after account deletion.
• System logs: Retained 90 days for security purposes.

**4. DATA DELETION PROCESS**

When you delete your account:
1. Personal data is anonymized or deleted within 30 days.
2. Backups are purged within the next 90 days.
3. Confirmation email is sent.
4. Data is unrecoverable after deletion.

**5. INTERNATIONAL DATA TRANSFERS**

Data may be stored on servers in Singapore (AWS ap-southeast-1) or Vietnam (VNPT Cloud). Transfers comply with Article 35 of Decree 13/2023/NĐ-CP on personal data protection.

**6. BREACH NOTIFICATION**

If a data breach is detected, we will:
• Notify you via email within 72 hours.
• Report to the Authority of Information Security (AIT) within 72 hours.
• Publicly disclose the breach on our website within 30 days.
    `,
  },
];

// ---------------------------------------------------------------------------
// PolicyCard Component
// Renders a single policy with collapsible full content.
// ---------------------------------------------------------------------------

type PolicyCardProps = {
  policy: Policy;
  language: 'vi' | 'en';
  ui: ReturnType<typeof useProfileTheme>;
};

function PolicyCard({ policy, language, ui }: PolicyCardProps) {
  const [expanded, setExpanded] = useState(false);
  const uiString = (vi: string, en: string) => (language === 'vi' ? vi : en);

  const handleOpenExternal = useCallback(() => {
    if (policy.externalUrl) {
      Linking.openURL(policy.externalUrl).catch(() => {
        Alert.alert(uiString('Lỗi', 'Error'), uiString('Không thể mở liên kết.', 'Unable to open link.'));
      });
    }
  }, [policy.externalUrl, uiString]);

  return (
    <View style={[styles.policyCard, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
      {/* Header row: icon + title + chevron */}
      <Pressable
        onPress={() => setExpanded((prev) => !prev)}
        style={({ pressed }) => [pressed && { opacity: 0.7 }]}
      >
        <View style={styles.policyHeader}>
          <View style={[styles.policyIconWrap, { backgroundColor: ui.primaryButton + '20' }]}>
            <MaterialIcons
              name={policy.key === 'privacy' ? 'policy' : policy.key === 'terms' ? 'description' : 'storage'}
              size={20}
              color={ui.primaryButton}
            />
          </View>
          <View style={styles.policyTitleCol}>
            <Text style={[styles.policyTitle, { color: ui.textPrimary }]}>
              {uiString(policy.titleVi, policy.titleEn)}
            </Text>
            <Text style={[styles.policyDate, { color: ui.textMuted }]}>
              {uiString(policy.lastUpdatedVi, policy.lastUpdatedEn)}
            </Text>
          </View>
          <MaterialIcons
            name={expanded ? 'expand-less' : 'expand-more'}
            size={24}
            color={ui.textSecondary}
          />
        </View>

        {/* Summary (always visible) */}
        {!expanded && (
          <Text
            style={[styles.policySummary, { color: ui.textSecondary }]}
            numberOfLines={2}
          >
            {uiString(policy.summaryVi, policy.summaryEn)}
          </Text>
        )}
      </Pressable>

      {/* Expanded full content */}
      {expanded && (
        <View style={[styles.policyContentWrap, { borderTopColor: ui.divider }]}>
          {/* Full content text — rendered line by line for Markdown-lite styling */}
          {uiString(policy.contentVi, policy.contentEn)
            .trim()
            .split('\n')
            .map((line, idx) => {
              const trimmed = line.trim();
              if (!trimmed) return <View key={idx} style={{ height: 8 }} />;
              if (trimmed.startsWith('**') && trimmed.endsWith('**')) {
                // Bold heading
                return (
                  <Text key={idx} style={[styles.policyHeading, { color: ui.textPrimary }]}>
                    {trimmed.replace(/\*\*/g, '')}
                  </Text>
                );
              }
              if (trimmed.startsWith('•')) {
                return (
                  <View key={idx} style={styles.policyBulletRow}>
                    <Text style={[styles.policyBullet, { color: ui.primaryButton }]}>•</Text>
                    <Text style={[styles.policyBody, { color: ui.textSecondary }]}>{trimmed.replace(/^•\s*/, '')}</Text>
                  </View>
                );
              }
              if (trimmed.startsWith('|')) {
                // Simple table row — skip separator rows
                if (trimmed.startsWith('|---|') || trimmed.startsWith('| ---')) {
                  return null;
                }
                const cells = trimmed
                  .split('|')
                  .filter((c) => c.trim())
                  .map((c) => c.trim());
                return (
                  <View key={idx} style={styles.policyTableRow}>
                    {cells.map((cell, ci) => (
                      <Text
                        key={ci}
                        style={[
                          styles.policyTableCell,
                          { color: ui.textSecondary },
                          ci === 0 && { fontWeight: '700', color: ui.textPrimary },
                        ]}
                        numberOfLines={3}
                      >
                        {cell}
                      </Text>
                    ))}
                  </View>
                );
              }
              // Numbered items
              if (/^\d+\./.test(trimmed)) {
                return (
                  <Text key={idx} style={[styles.policyBody, { color: ui.textSecondary }]}>
                    {trimmed}
                  </Text>
                );
              }
              return (
                <Text key={idx} style={[styles.policyBody, { color: ui.textSecondary }]}>
                  {trimmed}
                </Text>
              );
            })}
        </View>
      )}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Main Screen
// ---------------------------------------------------------------------------

export default function LegalPoliciesScreen() {
  const { language } = useAppPreferences();
  const ui = useProfileTheme();
  const uiString = (vi: string, en: string) => (language === 'vi' ? vi : en);

  return (
    <View style={[styles.screen, { backgroundColor: ui.pageBackground }]}>
      {/* Header */}
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          style={styles.backBtn}
          hitSlop={12}
        >
          <MaterialIcons name="arrow-back-ios" size={20} color={ui.textPrimary} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: ui.textPrimary }]}>
          {uiString('Chính sách & Pháp lý', 'Legal & Policies')}
        </Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {/* Intro */}
        <View style={styles.intro}>
          <Text style={[styles.introTitle, { color: ui.textPrimary }]}>
            {uiString('Tài liệu pháp lý', 'Legal Documents')}
          </Text>
          <Text style={[styles.introSubtitle, { color: ui.textSecondary }]}>
            {uiString(
              'Vui lòng đọc kỹ các chính sách dưới đây. Bằng việc sử dụng Boracle, bạn đồng ý với Điều khoản sử dụng và Chính sách bảo mật.',
              'Please read the policies below carefully. By using Boracle, you agree to the Terms of Service and Privacy Policy.',
            )}
          </Text>
        </View>

        {/* Policy list */}
        <View style={styles.policyList}>
          {POLICIES.map((policy) => (
            <PolicyCard
              key={policy.key}
              policy={policy}
              language={language}
              ui={ui}
            />
          ))}
        </View>

        {/* Footer */}
        <View style={styles.footer}>
          <MaterialIcons name="verified-user" size={16} color={ui.successColor} />
          <Text style={[styles.footerText, { color: ui.textMuted }]}>
            {uiString(
              'Boracle tuân thủ Nghị định 13/2023/NĐ-CP về bảo vệ dữ liệu cá nhân tại Việt Nam.',
              'BOracle complies with Decree 13/2023/NĐ-CP on personal data protection in Vietnam.',
            )}
          </Text>
        </View>
      </ScrollView>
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
  intro: {
    gap: 6,
  },
  introTitle: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  introSubtitle: {
    fontSize: 14,
    fontWeight: '500',
    lineHeight: 21,
  },
  policyList: {
    gap: 12,
  },
  policyCard: {
    borderRadius: 18,
    borderWidth: 1.5,
    overflow: 'hidden',
  },
  policyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
  },
  policyIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  policyTitleCol: {
    flex: 1,
    gap: 3,
  },
  policyTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  policyDate: {
    fontSize: 11,
    fontWeight: '500',
  },
  policySummary: {
    fontSize: 13,
    fontWeight: '500',
    lineHeight: 19,
    paddingHorizontal: 16,
    paddingBottom: 14,
  },
  policyContentWrap: {
    paddingHorizontal: 16,
    paddingBottom: 16,
    paddingTop: 12,
    borderTopWidth: 1,
    gap: 4,
  },
  policyHeading: {
    fontSize: 14,
    fontWeight: '800',
    marginTop: 10,
    marginBottom: 2,
  },
  policyBulletRow: {
    flexDirection: 'row',
    gap: 6,
    paddingLeft: 4,
  },
  policyBullet: {
    fontSize: 14,
    fontWeight: '800',
    marginTop: 1,
  },
  policyBody: {
    fontSize: 13,
    fontWeight: '500',
    lineHeight: 20,
  },
  policyTableRow: {
    flexDirection: 'row',
    paddingVertical: 4,
    gap: 8,
  },
  policyTableCell: {
    flex: 1,
    fontSize: 12,
    lineHeight: 18,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 8,
  },
  footerText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '500',
    lineHeight: 18,
  },
});
