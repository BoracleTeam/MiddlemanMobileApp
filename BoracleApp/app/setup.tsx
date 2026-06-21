/**
 * =============================================================================
 * SETUP SCREEN — BoracleApp
 * =============================================================================
 *
 * Purpose:
 *   Collect essential health profile data from new users right after signup
 *   (post-OTP verification). This is the first-time setup screen where users
 *   configure their language, basic profile, and health goals.
 *
 *   After OTP verification -> this screen -> main app tabs.
 *   The "onboardingCompleted" flag is set in AsyncStorage so that returning
 *   users skip this screen on subsequent logins.
 *
 * Fields collected:
 *   - Language preference    (toggle: Vietnamese / English)
 *   - Date of birth          (iOS spinner date picker)
 *   - Gender                 (card selector: Male / Female / Other)
 *   - Height                 (native iOS wheel picker, 120–220 cm)
 *   - Weight                 (native iOS wheel picker, 30–200 kg)
 *   - Health Goal            (dropdown: preset categories)
 *
 * UX flow:
 *   verify-otp.tsx (success) -> /setup -> /(tabs)
 *   User can skip any field or the entire form.
 *
 * Backend:
 *   PUT /users/me  { birthDate, gender, height, weight, goal }
 * =============================================================================
 */

import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  Pressable,
  ActivityIndicator,
  Modal,
  KeyboardAvoidingView,
  Platform,
  Alert,
} from 'react-native';
import { Picker } from '@react-native-picker/picker';
import { MaterialIcons } from '@expo/vector-icons';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { router } from 'expo-router';
import { useProfileTheme } from '@/components/profile/useProfileTheme';
import { useAppPreferences } from '@/shared/preferences/AppPreferencesContext';
import { setOnboardingCompleted } from '@/shared/preferences/AppPreferencesStore';
import { useAuth } from '@/contexts/AuthContext';
import { setCurrentUserProfile, getCurrentUserProfile, setRegisteredUserProfile } from '@/shared/storage/UserProfileStore';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Convert a Date object to ISO "yyyy-MM-dd" string */
function toIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Format a Date for display in the UI */
function formatDate(date: Date, language: 'vi' | 'en'): string {
  return date.toLocaleDateString(language === 'vi' ? 'vi-VN' : 'en-US', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

/** Language toggle bar shown at the top of the form */
function LanguageSelector({
  language,
  onChange,
  ui,
}: {
  language: 'vi' | 'en';
  onChange: (lang: 'vi' | 'en') => void;
  ui: ReturnType<typeof useProfileTheme>;
}) {
  return (
    <View style={[styles.langSelectorWrap, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
      <MaterialIcons name="language" size={20} color={ui.textMuted} />
      <View style={[styles.langToggle, { backgroundColor: ui.inputBackground }]}>
        <Pressable
          onPress={() => onChange('vi')}
          style={[
            styles.langOption,
            language === 'vi' && { backgroundColor: ui.primaryButton },
          ]}
        >
          <Text
            style={[
              styles.langOptionText,
              { color: language === 'vi' ? '#fff' : ui.textSecondary },
            ]}
          >
            Tiếng Việt
          </Text>
        </Pressable>
        <Pressable
          onPress={() => onChange('en')}
          style={[
            styles.langOption,
            language === 'en' && { backgroundColor: ui.primaryButton },
          ]}
        >
          <Text
            style={[
              styles.langOptionText,
              { color: language === 'en' ? '#fff' : ui.textSecondary },
            ]}
          >
            English
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

/** Card-based single-select (used for Gender) */
type CardSelectorProps = {
  labelVi: string;
  labelEn: string;
  hintVi: string;
  hintEn: string;
  options: { value: string; labelVi: string; labelEn: string }[];
  value: string;
  onChange: (v: string) => void;
  ui: ReturnType<typeof useProfileTheme>;
  language: 'vi' | 'en';
};

function CardSelector({ labelVi, labelEn, hintVi, hintEn, options, value, onChange, ui, language }: CardSelectorProps) {
  return (
    <View style={styles.fieldGroup}>
      <Text style={[styles.fieldLabel, { color: ui.textPrimary }]}>
        {language === 'vi' ? labelVi : labelEn}
      </Text>
      <Text style={[styles.fieldHint, { color: ui.textMuted }]}>
        {language === 'vi' ? hintVi : hintEn}
      </Text>
      <View style={styles.cardRow}>
        {options.map((opt) => {
          const selected = value === opt.value;
          return (
            <Pressable
              key={opt.value}
              onPress={() => onChange(opt.value)}
              style={({ pressed }) => [
                styles.optionCard,
                {
                  backgroundColor: selected ? ui.chipActiveBackground : ui.chipBackground,
                  borderColor: selected ? ui.chipActiveBorder : ui.chipBorder,
                },
                pressed && { opacity: 0.75 },
              ]}
            >
              <Text
                style={[
                  styles.cardText,
                  { color: selected ? ui.chipActiveBorder : ui.textSecondary },
                ]}
              >
                {language === 'vi' ? opt.labelVi : opt.labelEn}
              </Text>
              {selected && (
                <MaterialIcons name="check-circle" size={16} color={ui.chipActiveBorder} />
              )}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** Goal dropdown picker as a bottom-sheet modal */
function GoalModal({
  visible,
  currentValue,
  onConfirm,
  onClose,
  ui,
  language,
}: {
  visible: boolean;
  currentValue: string;
  onConfirm: (v: string) => void;
  onClose: () => void;
  ui: ReturnType<typeof useProfileTheme>;
  language: 'vi' | 'en';
}) {
  const GOALS = [
    { value: 'weight_loss', labelVi: 'Giảm cân', labelEn: 'Weight Loss' },
    { value: 'muscle_gain', labelVi: 'Tăng cơ', labelEn: 'Muscle Gain' },
    { value: 'endurance', labelVi: 'Cải thiện sức bền', labelEn: 'Improve Endurance' },
    { value: 'general_health', labelVi: 'Sức khỏe tổng quát', labelEn: 'General Health' },
    { value: 'stress_relief', labelVi: 'Giảm stress', labelEn: 'Stress Relief' },
    { value: 'sleep_quality', labelVi: 'Cải thiện giấc ngủ', labelEn: 'Improve Sleep Quality' },
    { value: 'disease_prevention', labelVi: 'Phòng ngừa bệnh', labelEn: 'Disease Prevention' },
    { value: 'maintain', labelVi: 'Duy trì cân nặng', labelEn: 'Maintain Weight' },
  ];

  const [selected, setSelected] = useState(currentValue || 'general_health');

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: ui.pageBackground }]}>
        {/* Tap backdrop to dismiss */}
        <Pressable style={{ flex: 1 }} onPress={onClose} pointerEvents="box-only" />
        <View
          style={[
            styles.goalModalCard,
            { backgroundColor: ui.cardBackground, borderTopLeftRadius: 24, borderTopRightRadius: 24 },
          ]}
        >
          <View style={[styles.goalModalHeader, { borderBottomColor: ui.divider }]}>
            <Text style={[styles.goalModalTitle, { color: ui.textPrimary }]}>
              {language === 'vi' ? 'Chọn mục tiêu' : 'Select Goal'}
            </Text>
          </View>

          {/* Native iOS picker for goal selection */}
          <View style={styles.goalPickerWrap}>
            <Picker
              selectedValue={selected}
              onValueChange={(v) => setSelected(String(v))}
              itemStyle={{ fontSize: 20, fontWeight: '600', color: ui.textPrimary }}
            >
              {GOALS.map((g) => (
                <Picker.Item
                  key={g.value}
                  label={language === 'vi' ? g.labelVi : g.labelEn}
                  value={g.value}
                />
              ))}
            </Picker>
          </View>

          <View style={styles.goalModalActions}>
            <Pressable
              onPress={onClose}
              style={({ pressed }) => [
                styles.goalModalCancel,
                { backgroundColor: ui.chipBackground, borderColor: ui.chipBorder },
                pressed && { opacity: 0.6 },
              ]}
            >
              <Text style={[styles.goalModalCancelText, { color: ui.textSecondary }]}>
                {language === 'vi' ? 'Hủy' : 'Cancel'}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => {
                onConfirm(selected);
                onClose();
              }}
              style={({ pressed }) => [
                styles.goalModalConfirm,
                { backgroundColor: ui.primaryButton },
                pressed && { opacity: 0.8 },
              ]}
            >
              <Text style={styles.goalModalConfirmText}>
                {language === 'vi' ? 'Xác nhận' : 'Confirm'}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

/** Native iOS wheel picker for Height and Weight */
function WheelModal({
  visible,
  mode,
  currentValue,
  onConfirm,
  onClose,
  label,
  ui,
  language,
}: {
  visible: boolean;
  mode: 'height' | 'weight';
  currentValue: string;
  onConfirm: (v: string) => void;
  onClose: () => void;
  label: string;
  ui: ReturnType<typeof useProfileTheme>;
  language: 'vi' | 'en';
}) {
  const min = mode === 'height' ? 120 : 30;
  const max = mode === 'height' ? 220 : 200;
  const unit = mode === 'height' ? 'cm' : 'kg';
  const initialValue = Math.max(min, Math.min(max, parseInt(currentValue, 10) || min));
  const [selected, setSelected] = useState(String(initialValue));

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: ui.pageBackground }]}>
        {/* Tap backdrop to dismiss */}
        <Pressable style={{ flex: 1 }} onPress={onClose} pointerEvents="box-only" />
        <View
          style={[
            styles.wheelCard,
            { backgroundColor: ui.cardBackground, borderTopLeftRadius: 24, borderTopRightRadius: 24 },
          ]}
        >
          <View style={[styles.wheelHeader, { borderBottomColor: ui.divider }]}>
            <Text style={[styles.wheelTitle, { color: ui.textPrimary }]}>{label}</Text>
          </View>

          <View style={styles.wheelPickerWrap}>
            <Picker
              selectedValue={selected}
              onValueChange={(v) => setSelected(String(v))}
              style={{ flex: 1 }}
              itemStyle={{ fontSize: 22, fontWeight: '600', color: ui.textPrimary }}
            >
              {Array.from({ length: max - min + 1 }, (_, i) => min + i).map((v) => (
                <Picker.Item key={v} label={`${v} ${unit}`} value={String(v)} />
              ))}
            </Picker>
          </View>

          <View style={styles.wheelActions}>
            <Pressable
              onPress={onClose}
              style={({ pressed }) => [
                styles.wheelCancelBtn,
                { backgroundColor: ui.chipBackground, borderColor: ui.chipBorder },
                pressed && { opacity: 0.6 },
              ]}
            >
              <Text style={[styles.wheelCancelText, { color: ui.textSecondary }]}>
                {language === 'vi' ? 'Hủy' : 'Cancel'}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => {
                onConfirm(selected);
                onClose();
              }}
              style={({ pressed }) => [
                styles.wheelConfirmBtn,
                { backgroundColor: ui.primaryButton },
                pressed && { opacity: 0.8 },
              ]}
            >
              <Text style={styles.wheelConfirmText}>
                {language === 'vi' ? 'Xác nhận' : 'Confirm'}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Main screen
// ---------------------------------------------------------------------------

export default function SetupScreen() {
  const ui = useProfileTheme();
  const { language, setLanguage } = useAppPreferences();
  const { user } = useAuth();

  // Local translation helper — uses the selected language in this screen
  const tr = (vi: string, en: string) => (language === 'vi' ? vi : en);

  // Form state
  const [birthDate, setBirthDate] = useState<Date | null>(null);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [gender, setGender] = useState('');
  const [height, setHeight] = useState('170');
  const [weight, setWeight] = useState('65');
  const [goal, setGoal] = useState('general_health');
  const [showHeightPicker, setShowHeightPicker] = useState(false);
  const [showWeightPicker, setShowWeightPicker] = useState(false);
  const [showGoalPicker, setShowGoalPicker] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const GENDER_OPTIONS = [
    { value: 'male', labelVi: 'Nam', labelEn: 'Male' },
    { value: 'female', labelVi: 'Nữ', labelEn: 'Female' },
    { value: 'other', labelVi: 'Khác', labelEn: 'Other' },
  ];

  // Map goal value to display label based on current language
  const GOAL_LABELS: Record<string, { vi: string; en: string }> = {
    weight_loss: { vi: 'Giảm cân', en: 'Weight Loss' },
    muscle_gain: { vi: 'Tăng cơ', en: 'Muscle Gain' },
    endurance: { vi: 'Cải thiện sức bền', en: 'Improve Endurance' },
    general_health: { vi: 'Sức khỏe tổng quát', en: 'General Health' },
    stress_relief: { vi: 'Giảm stress', en: 'Stress Relief' },
    sleep_quality: { vi: 'Cải thiện giấc ngủ', en: 'Improve Sleep Quality' },
    disease_prevention: { vi: 'Phòng ngừa bệnh', en: 'Disease Prevention' },
    maintain: { vi: 'Duy trì cân nặng', en: 'Maintain Weight' },
  };

  const handleDateChange = useCallback((_event: DateTimePickerEvent, selectedDate?: Date) => {
    if (Platform.OS === 'android') setShowDatePicker(false);
    if (selectedDate) setBirthDate(selectedDate);
  }, []);

  const handleSkip = useCallback(async () => {
    Alert.alert(
      tr('Bỏ qua thiết lập?', 'Skip setup?'),
      tr(
        'Bạn có thể cập nhật thông tin này sau trong hồ sơ.',
        'You can update this information later from your profile.',
      ),
      [
        { text: tr('Hủy', 'Cancel'), style: 'cancel' },
        {
          text: tr('Bỏ qua', 'Skip'),
          onPress: async () => {
            // Ensure profile exists before marking onboarding as completed
            const current = await getCurrentUserProfile();
            if (!current) {
              // This shouldn't happen normally, but provide a fallback
              await setCurrentUserProfile({
                fullName: '',
                email: '',
                updatedAt: Date.now(),
              });
            }
            // Mark setup as completed even when skipping, so the user
            // doesn't see this screen again on the next login.
            await setOnboardingCompleted(user?.userId ?? '', true);
            router.replace('/(tabs)');
          },
        },
      ]
    );
  }, [tr, user?.userId]);

  const handleSubmit = useCallback(async () => {
    setIsSubmitting(true);
    try {
      const current = await getCurrentUserProfile();

      const profile = {
        ...(current || { fullName: '', email: '' }),
        dateOfBirth: birthDate ? toIsoDate(birthDate) : current?.dateOfBirth,
        birthDate: birthDate ? toIsoDate(birthDate) : current?.birthDate,
        gender: (gender as 'male' | 'female' | 'other' | undefined) ?? current?.gender,
        height: height ? parseFloat(height) : current?.height,
        weight: weight ? parseFloat(weight) : current?.weight,
        goal: goal ?? current?.goal,
        updatedAt: Date.now(),
      };

      // Save to both storage keys
      await setCurrentUserProfile(profile);
      await setRegisteredUserProfile(profile);

      await setOnboardingCompleted(user?.userId ?? '', true);
      router.replace('/(tabs)');
    } catch (err) {
      const msg = err instanceof Error ? err.message : tr('Đã xảy ra lỗi.', 'An error occurred.');
      Alert.alert(tr('Lỗi', 'Error'), msg);
    } finally {
      setIsSubmitting(false);
    }
  }, [birthDate, gender, height, weight, goal, tr, user?.userId]);

  // Reference for language — needed inside WheelModal/GoalModal for cancel/confirm labels
  // We pass it through props so the modals can use the current screen language.
  const screenLanguage = language;

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView
        style={[styles.container, { backgroundColor: ui.pageBackground }]}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* Header */}
        <View style={styles.header}>
          <View style={[styles.logoWrap, { backgroundColor: ui.heroBackground, borderColor: ui.heroBorder }]}>
            <MaterialIcons name="health-and-safety" size={40} color={ui.primaryButton} />
          </View>
          <Text style={[styles.title, { color: ui.textPrimary }]}>
            {tr('Hoàn thiện hồ sơ', 'Complete Your Profile')}
          </Text>
          <Text style={[styles.subtitle, { color: ui.textSecondary }]}>
            {tr(
              'Cho chúng tôi biết thêm về bạn để cá nhân hóa trải nghiệm.',
              'Tell us a bit more about yourself to personalize your experience.',
            )}
          </Text>
        </View>

        {/* Language selector */}
        <LanguageSelector
          language={screenLanguage}
          onChange={(lang) => {
            void setLanguage(lang);
          }}
          ui={ui}
        />

        {/* Date of Birth */}
        <View style={[styles.card, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
          <Text style={[styles.fieldLabel, { color: ui.textPrimary }]}>
            {tr('Ngày sinh', 'Date of Birth')}
          </Text>
          <Pressable
            onPress={() => setShowDatePicker(true)}
            style={({ pressed }) => [
              styles.dateRow,
              { backgroundColor: ui.inputBackground, borderColor: ui.chipBorder },
              pressed && { opacity: 0.75 },
            ]}
          >
            <Text
              style={[styles.dateText, { color: birthDate ? ui.textPrimary : ui.textMuted }]}
            >
              {birthDate
                ? formatDate(birthDate, screenLanguage)
                : tr('Chọn ngày sinh', 'Select date of birth')}
            </Text>
            <MaterialIcons name="calendar-today" size={20} color={ui.textMuted} />
          </Pressable>
        </View>

        {showDatePicker && (
          Platform.OS === 'ios' ? (
            <Modal visible transparent animationType="slide" onRequestClose={() => setShowDatePicker(false)}>
              <View style={[StyleSheet.absoluteFill, { backgroundColor: ui.pageBackground }]}>
                <Pressable style={{ flex: 1 }} onPress={() => setShowDatePicker(false)} pointerEvents="box-only" />
                <View style={[styles.dateCard, { backgroundColor: ui.cardBackground }]}>
                  <View style={[styles.dateHeader, { borderBottomColor: ui.divider }]}>
                    <Text style={[styles.dateTitle, { color: ui.textPrimary }]}>
                      {tr('Chọn ngày sinh', 'Select Date of Birth')}
                    </Text>
                  </View>
                  <DateTimePicker
                    value={birthDate ?? new Date(2000, 0, 1)}
                    mode="date"
                    display="spinner"
                    onChange={handleDateChange}
                    maximumDate={new Date()}
                    minimumDate={new Date(1900, 0, 1)}
                    themeVariant={ui.isDark ? 'dark' : 'light'}
                    style={styles.datePicker}
                  />
                  <Pressable
                    onPress={() => setShowDatePicker(false)}
                    style={({ pressed }) => [
                      styles.dateDoneBtn,
                      { backgroundColor: ui.primaryButton },
                      pressed && { opacity: 0.8 },
                    ]}
                  >
                    <Text style={styles.dateDoneText}>{tr('Xong', 'Done')}</Text>
                  </Pressable>
                </View>
              </View>
            </Modal>
          ) : (
            <DateTimePicker
              value={birthDate ?? new Date(2000, 0, 1)}
              mode="date"
              display="default"
              onChange={handleDateChange}
              maximumDate={new Date()}
              minimumDate={new Date(1900, 0, 1)}
            />
          )
        )}

        {/* Gender */}
        <View style={[styles.card, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
          <CardSelector
            labelVi="Giới tính"
            labelEn="Gender"
            hintVi="Chọn giới tính của bạn"
            hintEn="Select your gender"
            options={GENDER_OPTIONS}
            value={gender}
            onChange={setGender}
            ui={ui}
            language={screenLanguage}
          />
        </View>

        {/* Height */}
        <View style={[styles.card, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
          <Text style={[styles.fieldLabel, { color: ui.textPrimary }]}>
            {tr('Chiều cao', 'Height')}
          </Text>
          <Pressable
            onPress={() => setShowHeightPicker(true)}
            style={({ pressed }) => [
              styles.wheelTriggerRow,
              { backgroundColor: ui.inputBackground, borderColor: ui.chipBorder },
              pressed && { opacity: 0.75 },
            ]}
          >
            <Text style={[styles.wheelTriggerText, { color: ui.textPrimary }]}>
              {parseInt(height, 10)} cm
            </Text>
            <MaterialIcons name="swap-vert" size={20} color={ui.textMuted} />
          </Pressable>
        </View>

        {/* Weight */}
        <View style={[styles.card, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
          <Text style={[styles.fieldLabel, { color: ui.textPrimary }]}>
            {tr('Cân nặng', 'Weight')}
          </Text>
          <Pressable
            onPress={() => setShowWeightPicker(true)}
            style={({ pressed }) => [
              styles.wheelTriggerRow,
              { backgroundColor: ui.inputBackground, borderColor: ui.chipBorder },
              pressed && { opacity: 0.75 },
            ]}
          >
            <Text style={[styles.wheelTriggerText, { color: ui.textPrimary }]}>
              {parseInt(weight, 10)} kg
            </Text>
            <MaterialIcons name="swap-vert" size={20} color={ui.textMuted} />
          </Pressable>
        </View>

        {/* Goal */}
        <View style={[styles.card, { backgroundColor: ui.cardBackground, borderColor: ui.cardBorder }]}>
          <Text style={[styles.fieldLabel, { color: ui.textPrimary }]}>
            {tr('Mục tiêu sức khỏe', 'Health Goal')}
          </Text>
          <Pressable
            onPress={() => setShowGoalPicker(true)}
            style={({ pressed }) => [
              styles.wheelTriggerRow,
              { backgroundColor: ui.inputBackground, borderColor: ui.chipBorder },
              pressed && { opacity: 0.75 },
            ]}
          >
            <Text
              style={[
                styles.wheelTriggerText,
                { color: goal ? ui.textPrimary : ui.textMuted },
              ]}
            >
              {GOAL_LABELS[goal]?.[screenLanguage] ?? tr('Chọn mục tiêu', 'Select goal')}
            </Text>
            <MaterialIcons name="keyboard-arrow-down" size={20} color={ui.textMuted} />
          </Pressable>
        </View>

        {/* Actions */}
        <View style={styles.actions}>
          <Pressable
            onPress={handleSubmit}
            disabled={isSubmitting}
            style={({ pressed }) => [
              styles.submitBtn,
              { backgroundColor: ui.primaryButton },
              isSubmitting && { opacity: 0.7 },
              pressed && { opacity: 0.85 },
            ]}
          >
            {isSubmitting ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <>
                <MaterialIcons name="check-circle" size={20} color="#fff" />
                <Text style={styles.submitBtnText}>
                  {tr('Lưu & tiếp tục', 'Save & Continue')}
                </Text>
              </>
            )}
          </Pressable>

          <Pressable onPress={handleSkip} style={({ pressed }) => [pressed && { opacity: 0.5 }]}>
            <Text style={[styles.skipText, { color: ui.textMuted }]}>
              {tr('Bỏ qua, thiết lập sau', 'Skip, set up later')}
            </Text>
          </Pressable>
        </View>
      </ScrollView>

      {/* Modals */}
      <WheelModal
        visible={showHeightPicker}
        mode="height"
        currentValue={height}
        onConfirm={setHeight}
        onClose={() => setShowHeightPicker(false)}
        label={tr('Chiều cao', 'Height')}
        ui={ui}
        language={screenLanguage}
      />
      <WheelModal
        visible={showWeightPicker}
        mode="weight"
        currentValue={weight}
        onConfirm={setWeight}
        onClose={() => setShowWeightPicker(false)}
        label={tr('Cân nặng', 'Weight')}
        ui={ui}
        language={screenLanguage}
      />
      <GoalModal
        visible={showGoalPicker}
        currentValue={goal}
        onConfirm={setGoal}
        onClose={() => setShowGoalPicker(false)}
        ui={ui}
        language={screenLanguage}
      />

      {/* Loading overlay — dims the screen while API call is in flight */}
      {isSubmitting && (
        <View
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: ui.pageBackground + 'cc', justifyContent: 'center', alignItems: 'center' },
          ]}
        >
          <ActivityIndicator size="large" color={ui.primaryButton} />
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, paddingBottom: 48, gap: 12 },

  header: { alignItems: 'center', paddingVertical: 20, gap: 10 },
  logoWrap: {
    width: 80, height: 80, borderRadius: 40,
    justifyContent: 'center', alignItems: 'center',
    borderWidth: 1.5,
  },
  title: { fontSize: 22, fontWeight: '800', textAlign: 'center' },
  subtitle: { fontSize: 14, textAlign: 'center', lineHeight: 20, paddingHorizontal: 24 },

  // Language selector
  langSelectorWrap: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    borderRadius: 16, paddingHorizontal: 16, paddingVertical: 12,
    borderWidth: 1, gap: 12,
  },
  langToggle: {
    flexDirection: 'row', borderRadius: 10, padding: 3,
  },
  langOption: {
    paddingHorizontal: 14, paddingVertical: 6, borderRadius: 8,
  },
  langOptionText: { fontSize: 13, fontWeight: '700' },

  // Card
  card: {
    borderRadius: 16, padding: 16, borderWidth: 1,
    gap: 8,
  },

  fieldGroup: { gap: 6 },
  fieldLabel: { fontSize: 15, fontWeight: '700' },
  fieldHint: { fontSize: 12, lineHeight: 16 },

  cardRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
  optionCard: {
    flex: 1, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 8,
    borderWidth: 1.5, flexDirection: 'row', alignItems: 'center',
    justifyContent: 'center', gap: 6,
  },
  cardText: { fontSize: 14, fontWeight: '700', textAlign: 'center' },

  dateRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    borderRadius: 12, paddingHorizontal: 16, paddingVertical: 14,
    borderWidth: 1,
  },
  dateText: { fontSize: 15, fontWeight: '600' },

  wheelTriggerRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    borderRadius: 12, paddingHorizontal: 16, paddingVertical: 14,
    borderWidth: 1,
  },
  wheelTriggerText: { fontSize: 16, fontWeight: '700' },

  // Date picker modal
  dateCard: {
    borderTopLeftRadius: 24, borderTopRightRadius: 24,
    paddingTop: 8, paddingBottom: 36,
  },
  dateHeader: {
    alignItems: 'center', paddingVertical: 14, borderBottomWidth: 1,
  },
  dateTitle: { fontSize: 16, fontWeight: '700' },
  datePicker: { height: 200 },
  dateDoneBtn: {
    marginHorizontal: 16, borderRadius: 12, paddingVertical: 14,
    alignItems: 'center', marginBottom: 20,
  },
  dateDoneText: { color: '#fff', fontSize: 16, fontWeight: '700' },

  // Wheel picker modal
  wheelCard: {
    borderTopLeftRadius: 24, borderTopRightRadius: 24,
    paddingTop: 8, paddingBottom: 36,
  },
  wheelHeader: {
    alignItems: 'center', paddingVertical: 14, borderBottomWidth: 1,
  },
  wheelTitle: { fontSize: 16, fontWeight: '700' },
  wheelPickerWrap: { height: 200 },
  wheelActions: {
    flexDirection: 'row', gap: 12, paddingHorizontal: 16,
  },
  wheelCancelBtn: {
    flex: 1, borderRadius: 12, paddingVertical: 14, alignItems: 'center',
    borderWidth: 1,
  },
  wheelCancelText: { fontSize: 15, fontWeight: '600' },
  wheelConfirmBtn: {
    flex: 1, borderRadius: 12, paddingVertical: 14, alignItems: 'center',
  },
  wheelConfirmText: { color: '#fff', fontSize: 15, fontWeight: '700' },

  // Goal modal
  goalModalCard: {
    borderTopLeftRadius: 24, borderTopRightRadius: 24,
    paddingTop: 8, paddingBottom: 36,
  },
  goalModalHeader: {
    alignItems: 'center', paddingVertical: 14, borderBottomWidth: 1,
  },
  goalModalTitle: { fontSize: 16, fontWeight: '700' },
  goalPickerWrap: { height: 200 },
  goalModalActions: {
    flexDirection: 'row', gap: 12, paddingHorizontal: 16,
  },
  goalModalCancel: {
    flex: 1, borderRadius: 12, paddingVertical: 14, alignItems: 'center',
    borderWidth: 1,
  },
  goalModalCancelText: { fontSize: 15, fontWeight: '600' },
  goalModalConfirm: {
    flex: 1, borderRadius: 12, paddingVertical: 14, alignItems: 'center',
  },
  goalModalConfirmText: { color: '#fff', fontSize: 15, fontWeight: '700' },

  // Actions
  actions: { gap: 14, marginTop: 8 },
  submitBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: 8, borderRadius: 14, paddingVertical: 16,
  },
  submitBtnText: { color: '#fff', fontSize: 17, fontWeight: '800' },
  skipText: { fontSize: 14, textAlign: 'center', textDecorationLine: 'underline' },
});
