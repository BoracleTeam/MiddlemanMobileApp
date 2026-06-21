/**
 * AlertThresholdModal - Cấu hình ngưỡng cảnh báo cho metric
 */

import { useColorScheme } from "@/hooks/use-color-scheme";
import { updateAlertConfig } from "@/shared/vitals/native/MetricConfigService";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { useEffect, useRef, useState } from "react";
import {
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

// International clinical standards (WHO / AHA / ADA / ESC)
type AlertStandard = { min: number | null; max: number | null; source: string };

const ALERT_STANDARDS: Partial<Record<string, AlertStandard>> = {
  HEART_RATE: { min: 50, max: 120, source: "AHA" },
  RESTING_HEART_RATE: { min: 40, max: 100, source: "AHA" },
  WALKING_HEART_RATE_AVERAGE: { min: 60, max: 150, source: "AHA" },
  SPO2: { min: 90, max: null, source: "WHO" },
  TEMPERATURE: { min: 35.5, max: 38.5, source: "WHO" },
  RESPIRATION_RATE: { min: 10, max: 25, source: "WHO" },
  BLOOD_GLUCOSE: { min: 60, max: 180, source: "ADA" },
  BLOOD_PRESSURE: { min: 80, max: 140, source: "WHO/ESC" },
  // HEART_RATE_VARIABILITY_SDNN: no universal standard
};

interface AlertThresholdModalProps {
  visible: boolean;
  onClose: () => void;
  onSave?: () => void;
  metricKey: string;
  metricLabel: string;
  accentColor: string;
  unit?: string;
  currentAlertMin?: number;
  currentAlertMax?: number;
  isAlertEnabled?: boolean;
  lang?: "vi" | "en";
}

export const AlertThresholdModal: React.FC<AlertThresholdModalProps> = ({
  visible,
  onClose,
  onSave,
  metricKey,
  metricLabel,
  accentColor,
  unit = "",
  currentAlertMin,
  currentAlertMax,
  isAlertEnabled: initialEnabled = false,
  lang = "vi",
}) => {
  const isDark = useColorScheme() === "dark";
  const insets = useSafeAreaInsets();
  const [minValue, setMinValue] = useState(currentAlertMin?.toString() ?? "");
  const [maxValue, setMaxValue] = useState(currentAlertMax?.toString() ?? "");
  const [alertEnabled, setAlertEnabled] = useState(initialEnabled);
  const [validationError, setValidationError] = useState<string | null>(null);
  const maxInputRef = useRef<TextInput>(null);

  const standard = ALERT_STANDARDS[metricKey] ?? null;

  useEffect(() => {
    if (visible) {
      setMinValue(currentAlertMin?.toString() ?? "");
      setMaxValue(currentAlertMax?.toString() ?? "");
      setAlertEnabled(initialEnabled);
      setValidationError(null);
    }
  }, [visible, currentAlertMin, currentAlertMax, initialEnabled]);

  const handleSave = async () => {
    const minNum = minValue.trim() === "" ? null : parseFloat(minValue);
    const maxNum = maxValue.trim() === "" ? null : parseFloat(maxValue);

    if (minNum != null && isNaN(minNum)) {
      setValidationError(
        lang === "vi"
          ? "Giá trị tối thiểu không hợp lệ"
          : "Invalid minimum value",
      );
      return;
    }
    if (maxNum != null && isNaN(maxNum)) {
      setValidationError(
        lang === "vi" ? "Giá trị tối đa không hợp lệ" : "Invalid maximum value",
      );
      return;
    }
    if (minNum != null && maxNum != null && minNum >= maxNum) {
      setValidationError(
        lang === "vi"
          ? "Tối thiểu phải nhỏ hơn tối đa"
          : "Minimum must be less than maximum",
      );
      return;
    }

    try {
      await updateAlertConfig(metricKey, alertEnabled, minNum, maxNum);
    } catch (error) {
      console.error("[AlertThreshold] Failed to save:", error);
    }

    Keyboard.dismiss();
    onClose();
    onSave?.();
  };

  const applyStandard = () => {
    if (!standard) return;
    if (standard.min != null) setMinValue(String(standard.min));
    if (standard.max != null) setMaxValue(String(standard.max));
    setValidationError(null);
  };

  const c = {
    overlay: "rgba(0,0,0,0.6)",
    modalBg: isDark ? "#0f1b2d" : "#f8fafc",
    title: isDark ? "#e8edf3" : "#0f172a",
    subtitle: accentColor,
    description: isDark ? "#94a3b8" : "#64748b",
    inputLabel: isDark ? "#5a7a99" : "#94a3b8",
    inputBg: isDark ? "#162032" : "#f1f5f9",
    inputText: isDark ? "#e8edf3" : "#0f172a",
    placeholder: isDark ? "#5a7a99" : "#94a3b8",
    closeIcon: isDark ? "#5a7a99" : "#94a3b8",
    handle: isDark ? "#334155" : "#e2e8f0",
    cancelBorder: isDark ? "#1e3a5f" : "#e2e8f0",
    cancelText: isDark ? "#94a3b8" : "#64748b",
    rowBorder: isDark ? "#1e2d40" : "#f1f5f9",
    toggleLabel: isDark ? "#e2e8f0" : "#0f172a",
    stdBg: isDark ? "#0a2218" : "#f0fdf4",
    stdBorder: isDark ? "#1a5c38" : "#bbf7d0",
    stdText: isDark ? "#4ade80" : "#15803d",
    noStdBg: isDark ? "#1a2535" : "#f1f5f9",
    noStdText: isDark ? "#475569" : "#94a3b8",
    errorText: "#ef4444",
  };

  const stdRangeLabel = standard
    ? `${lang === "vi" ? "Chuẩn" : "Std."} ${standard.source}: ${standard.min ?? "—"}${standard.max != null ? ` – ${standard.max}` : "+"}${unit ? ` ${unit}` : ""}`
    : "";

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={[styles.container, { backgroundColor: c.overlay }]}
      >
        <Pressable style={styles.backdrop} onPress={onClose} />
        <View
          style={[
            styles.modal,
            {
              backgroundColor: c.modalBg,
              paddingBottom: Math.max(insets.bottom, 24),
            },
          ]}
        >
          <View style={[styles.handle, { backgroundColor: c.handle }]} />

          {/* Header */}
          <View style={styles.header}>
            <View style={[styles.iconWrap, { backgroundColor: accentColor }]}>
              <MaterialIcons
                name="notifications-active"
                size={24}
                color="#fff"
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: c.title }]}>
                {lang === "vi" ? "Cấu hình cảnh báo" : "Alert Configuration"}
              </Text>
              <Text style={[styles.subtitle, { color: c.subtitle }]}>
                {metricLabel}
              </Text>
            </View>
            <Pressable onPress={onClose} hitSlop={8}>
              <MaterialIcons name="close" size={24} color={c.closeIcon} />
            </Pressable>
          </View>

          {/* Enable / disable toggle */}
          <View style={[styles.toggleRow, { borderBottomColor: c.rowBorder }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.toggleLabel, { color: c.toggleLabel }]}>
                {lang === "vi" ? "Bật cảnh báo" : "Enable alerts"}
              </Text>
              <Text style={[styles.toggleSub, { color: c.description }]}>
                {lang === "vi"
                  ? "Nhận thông báo khi vượt ngưỡng"
                  : "Notify when value exceeds threshold"}
              </Text>
            </View>
            <Switch
              value={alertEnabled}
              onValueChange={setAlertEnabled}
              trackColor={{
                false: isDark ? "#334155" : "#e2e8f0",
                true: accentColor,
              }}
              thumbColor="#fff"
            />
          </View>

          {/* International standard reference chip */}
          {standard ? (
            <Pressable
              style={[
                styles.standardChip,
                { backgroundColor: c.stdBg, borderColor: c.stdBorder },
              ]}
              onPress={applyStandard}
            >
              <MaterialIcons name="verified" size={13} color={c.stdText} />
              <Text style={[styles.standardText, { color: c.stdText }]}>
                {stdRangeLabel}
                {"  "}
              </Text>
            </Pressable>
          ) : (
            <View
              style={[styles.noStandardChip, { backgroundColor: c.noStdBg }]}
            >
              <MaterialIcons
                name="info-outline"
                size={13}
                color={c.noStdText}
              />
              <Text style={[styles.noStandardText, { color: c.noStdText }]}>
                {lang === "vi"
                  ? "Chưa có chuẩn quốc tế — bạn có thể đặt ngưỡng cá nhân"
                  : "No universal standard — set a personal threshold"}
              </Text>
            </View>
          )}

          {/* Min / Max inputs */}
          <View style={styles.inputRow}>
            <View style={styles.inputGroup}>
              <Text style={[styles.inputLabel, { color: c.inputLabel }]}>
                {lang === "vi" ? "Tối thiểu" : "Minimum"}
              </Text>
              <View style={[styles.inputWrap, { backgroundColor: c.inputBg }]}>
                <TextInput
                  style={[styles.input, { color: c.inputText }]}
                  value={minValue}
                  onChangeText={(t) => {
                    setMinValue(t);
                    setValidationError(null);
                  }}
                  keyboardType="numeric"
                  placeholder="—"
                  placeholderTextColor={c.placeholder}
                  returnKeyType="next"
                  onSubmitEditing={() => maxInputRef.current?.focus()}
                />
                {unit ? (
                  <Text style={[styles.unitLabel, { color: c.inputLabel }]}>
                    {unit}
                  </Text>
                ) : null}
              </View>
            </View>

            <MaterialIcons
              name="remove"
              size={20}
              color={c.inputLabel}
              style={styles.dashIcon}
            />

            <View style={styles.inputGroup}>
              <Text style={[styles.inputLabel, { color: c.inputLabel }]}>
                {lang === "vi" ? "Tối đa" : "Maximum"}
              </Text>
              <View style={[styles.inputWrap, { backgroundColor: c.inputBg }]}>
                <TextInput
                  ref={maxInputRef}
                  style={[styles.input, { color: c.inputText }]}
                  value={maxValue}
                  onChangeText={(t) => {
                    setMaxValue(t);
                    setValidationError(null);
                  }}
                  keyboardType="numeric"
                  placeholder="—"
                  placeholderTextColor={c.placeholder}
                  returnKeyType="done"
                  onSubmitEditing={handleSave}
                />
                {unit ? (
                  <Text style={[styles.unitLabel, { color: c.inputLabel }]}>
                    {unit}
                  </Text>
                ) : null}
              </View>
            </View>
          </View>

          {/* Validation error */}
          {validationError ? (
            <Text style={[styles.errorText, { color: c.errorText }]}>
              {validationError}
            </Text>
          ) : null}

          {/* Actions */}
          <View style={styles.actions}>
            <Pressable
              style={[styles.cancelBtn, { borderColor: c.cancelBorder }]}
              onPress={onClose}
            >
              <Text style={[styles.cancelBtnText, { color: c.cancelText }]}>
                {lang === "vi" ? "Hủy" : "Cancel"}
              </Text>
            </Pressable>
            <Pressable
              style={[styles.saveBtn, { backgroundColor: accentColor }]}
              onPress={handleSave}
            >
              <Text style={styles.saveBtnText}>
                {lang === "vi" ? "Lưu" : "Save"}
              </Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: "flex-end",
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
  },
  modal: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    alignSelf: "center",
    marginBottom: 16,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 16,
  },
  iconWrap: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    fontSize: 18,
    fontWeight: "700",
  },
  subtitle: {
    fontSize: 13,
    fontWeight: "600",
    marginTop: 2,
  },
  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 12,
    borderBottomWidth: 1,
    marginBottom: 14,
    gap: 12,
  },
  toggleLabel: {
    fontSize: 15,
    fontWeight: "600",
  },
  toggleSub: {
    fontSize: 12,
    marginTop: 2,
  },
  standardChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 16,
  },
  standardText: {
    fontSize: 12,
    fontWeight: "600",
    flex: 1,
  },
  applyHint: {
    fontWeight: "400",
    fontSize: 11,
    opacity: 0.75,
  },
  noStandardChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 16,
  },
  noStandardText: {
    fontSize: 12,
    flex: 1,
  },
  inputRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 16,
    marginBottom: 10,
  },
  inputGroup: {
    flex: 1,
    alignItems: "center",
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: "600",
    marginBottom: 8,
  },
  inputWrap: {
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 12,
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  input: {
    fontSize: 20,
    fontWeight: "700",
    textAlign: "center",
    flex: 1,
  },
  unitLabel: {
    fontSize: 11,
    fontWeight: "500",
    marginLeft: 4,
    flexShrink: 0,
  },
  dashIcon: {
    marginTop: 32,
  },
  errorText: {
    fontSize: 12,
    textAlign: "center",
    marginBottom: 10,
  },
  actions: {
    flexDirection: "row",
    gap: 12,
    marginTop: 8,
  },
  cancelBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
  },
  cancelBtnText: {
    fontSize: 15,
    fontWeight: "600",
  },
  saveBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: "center",
  },
  saveBtnText: {
    fontSize: 15,
    fontWeight: "700",
    color: "#fff",
  },
});

export default AlertThresholdModal;
