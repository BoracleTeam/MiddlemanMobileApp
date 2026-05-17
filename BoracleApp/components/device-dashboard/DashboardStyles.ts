/**
 * DashboardStyles - Shared StyleSheet for the device dashboard.
 */
import { StyleSheet } from "react-native";

export const dashboardStyles = StyleSheet.create({
  // ── Screen ────────────────────────────────────────────
  screen: { flex: 1 },
  scrollView: { flex: 1 },
  content: { padding: 16 },

  // ── Header ─────────────────────────────────────────────
  header: { marginBottom: 20, paddingTop: 8 },
  headerTitle: { fontSize: 28, fontWeight: "800", marginBottom: 4 },
  headerSubtitle: { fontSize: 14 },
  reconnectingBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 16,
  },
  reconnectingText: { fontSize: 13, fontWeight: "600" },

  // ── Sections ───────────────────────────────────────────
  section: { marginBottom: 24 },
  sectionTitle: { fontSize: 16, fontWeight: "700", marginBottom: 12 },
  sectionTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 12,
    gap: 6,
  },
  sectionTooltip: {
    padding: 2,
    marginBottom: 1,
  },
  tooltipBox: {
    position: "absolute",
    top: 24,
    left: 0,
    zIndex: 100,
    width: 240,
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 6,
    elevation: 4,
  },
  tooltipText: {
    fontSize: 12,
    lineHeight: 17,
  },
  notFoundInfo: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  notFoundText: { flex: 1, fontSize: 13, lineHeight: 18 },

  // ── Device Card (shared by RegisteredDeviceCard & HealthPlatformCard) ──
  deviceCard: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    padding: 16,
    marginBottom: 12,
    backgroundColor: "#ffffff",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  deviceMainRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginBottom: 12,
  },
  deviceIconContainer: {
    width: 56,
    height: 56,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  deviceStatusDot: {
    position: "absolute",
    bottom: 2,
    right: 2,
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
  },
  deviceInfoCol: {
    flex: 1,
    justifyContent: "flex-start",
    minHeight: 56,
  },
  deviceName: {
    fontSize: 15,
    fontWeight: "700",
    marginBottom: 2,
    maxWidth: '100%',
    flexShrink: 1,
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  inlineSwitch: {
    transform: [{ scaleX: 0.85 }, { scaleY: 0.85 }],
  },
  deviceId: {
    fontSize: 11,
    marginBottom: 6,
  },
  deviceMetaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  metaChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    backgroundColor: "#f1f5f9",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  metaChipText: {
    fontSize: 11,
    fontWeight: "600",
  },
  statusBadgeContainer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    alignSelf: "flex-start",
  },
  statusToggleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  statusDotMini: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  statusBadgeText: {
    fontSize: 11,
    fontWeight: "700",
  },

  // ── Chip Row ───────────────────────────────────────────
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginBottom: 12,
    paddingBottom: 4,
  },
  metricChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  metricChipText: {
    fontSize: 12,
    fontWeight: "600",
  },
  moreMetrics: {
    fontSize: 12,
    fontWeight: "600",
    alignSelf: "center",
  },

  // ── Sparkline ──────────────────────────────────────────
  sparklineRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    marginBottom: 10,
  },
  sparklineLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  liveIndicator: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  sparklineLabel: {
    fontSize: 11,
    fontWeight: "600",
  },

  // ── Action Row (shared) ────────────────────────────────
  actionRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 8,
    marginTop: 4,
    paddingBottom: 8,
  },
  actionButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    minHeight: 40,
  },
  actionButtonPrimary: {
    borderColor: "transparent",
  },
  actionButtonTextPrimary: {
    color: "#ffffff",
    fontSize: 13,
    fontWeight: "700",
    textAlign: "center",
    flexShrink: 1,
  },
  actionButtonDisabled: {
    backgroundColor: "transparent",
  },
  actionButtonTextMuted: {
    fontSize: 13,
    fontWeight: "700",
    textAlign: "center",
    flexShrink: 1,
  },
  actionButtonWarning: {
    backgroundColor: "transparent",
  },
  actionButtonTextWarning: {
    fontSize: 13,
    fontWeight: "700",
    textAlign: "center",
    flexShrink: 1,
  },
  actionButtonDanger: {
    backgroundColor: "transparent",
  },
  actionButtonTextDanger: {
    fontSize: 13,
    fontWeight: "700",
    textAlign: "center",
    flexShrink: 1,
  },

  // ── Health Platform Card action buttons ────────────────
  healthActionButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1.5,
  },
  healthActionButtonDanger: {
    backgroundColor: "transparent",
  },
  healthActionButtonText: {
    color: "#ffffff",
    fontSize: 13,
    fontWeight: "700",
    textAlign: "center",
  },
  healthActionButtonTextDanger: {
    color: "#ef4444",
  },

  // ── FAB ────────────────────────────────────────────────
  fab: {
    position: "absolute",
    right: 20,
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    elevation: 8,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
  },

  // ── Service Badge ──────────────────────────────────────
  serviceBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    alignSelf: "center",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    marginTop: 8,
  },
  serviceDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  serviceBadgeText: {
    fontSize: 12,
    fontWeight: "600",
  },

  // ── Discovery Sheet ────────────────────────────────────
  modalBackdrop: {
    flex: 1,
  },
  sheet: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    paddingBottom: 40,
    maxHeight: "50%", // Half screen bottom sheet
  },
  sheetHeader: {
    marginBottom: 16,
  },
  sheetTitleRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
  },
  sheetTitle: {
    fontSize: 20,
    fontWeight: "800",
  },
  sheetClose: {
    padding: 4,
  },
  scanIndicator: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  scanDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  scanStatusContainer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 14,
    borderRadius: 14,
  },
  scanStatusLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  scanStatusText: {
    gap: 2,
  },
  scanStatusTitle: {
    fontSize: 15,
    fontWeight: "700",
  },
  scanStatusSub: {
    fontSize: 12,
  },
  scanCountdown: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  countdownText: {
    fontSize: 20,
    fontWeight: "800",
  },
  emptyDiscovery: {
    alignItems: "center",
    paddingVertical: 40,
    gap: 12,
  },
  emptyText: {
    fontSize: 14,
    textAlign: "center",
  },
  discoveryList: {
    maxHeight: 400,
  },
  discoveryRow: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    marginBottom: 10,
    gap: 12,
  },
  discoveryIcon: {
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.05)",
  },
  discoveryInfo: {
    flex: 1,
  },
  discoveryName: {
    fontSize: 14,
    fontWeight: "700",
  },
  discoverySub: {
    fontSize: 12,
    marginTop: 2,
  },
  discoveryAction: {
    padding: 4,
  },

  // ── Confirm Modal ──────────────────────────────────────
  confirmBackdrop: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
  },
  confirmCard: {
    width: "100%",
    maxWidth: 340,
    borderRadius: 20,
    borderWidth: 1,
    padding: 24,
    alignItems: "center",
  },
  confirmIconWrap: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  confirmTitle: {
    fontSize: 20,
    fontWeight: "800",
    textAlign: "center",
    marginBottom: 8,
  },
  confirmMessage: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: "center",
    marginBottom: 20,
  },
  confirmButtons: {
    flexDirection: "row",
    gap: 12,
    width: "100%",
  },
  confirmBtnCancel: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
  },
  confirmBtnCancelText: {
    fontSize: 14,
    fontWeight: "700",
  },
  confirmBtnDanger: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 14,
    borderRadius: 12,
  },
  confirmBtnDangerText: {
    color: "#ffffff",
    fontSize: 14,
    fontWeight: "700",
  },

  // ── Permission Modal ──────────────────────────────────
  permissionCard: {
    borderWidth: 1,
    borderRadius: 20,
    padding: 24,
    margin: 20,
    alignItems: "center",
  },
  permissionTitle: {
    fontSize: 18,
    fontWeight: "800",
    marginTop: 12,
    textAlign: "center",
  },
  permissionBody: {
    fontSize: 14,
    lineHeight: 20,
    marginTop: 10,
    textAlign: "center",
  },
  permissionActions: {
    flexDirection: "row",
    gap: 12,
    marginTop: 20,
  },
  btnSecondary: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
  },
  btnSecondaryText: {
    fontSize: 14,
    fontWeight: "700",
  },
  btnPrimary: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: "center",
  },
  btnPrimaryText: {
    color: "#ffffff",
    fontSize: 14,
    fontWeight: "700",
  },

  // ── Add Device Card ───────────────────────────────────
  addCard: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    padding: 14,
    marginBottom: 10,
    backgroundColor: "#ffffff",
    gap: 12,
  },
  addCardIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  addCardContent: {
    flex: 1,
  },
  addCardTitle: {
    fontSize: 15,
    fontWeight: "700",
    marginBottom: 2,
  },
  addCardDesc: {
    fontSize: 12,
  },
  addCardButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
  },
  addCardButtonText: {
    color: "#ffffff",
    fontSize: 12,
    fontWeight: "700",
  },

  // ── Health Platform Card ────────────────────────────────
  permissionGuideBox: {
    borderWidth: 2,
    borderRadius: 12,
    padding: 12,
    marginTop: 8,
    gap: 8,
  },
  guideHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
  },
  guideIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: "#FFF3E0",
    justifyContent: "center",
    alignItems: "center",
  },
  guideTitle: {
    fontSize: 14,
    fontWeight: "800",
    marginBottom: 2,
  },
  guideSub: {
    fontSize: 12,
    lineHeight: 17,
  },
  guideStep: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 4,
  },
  guideStepNum: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: "#FFF3E0",
    textAlign: "center",
    lineHeight: 18,
    fontSize: 10,
    fontWeight: "800",
    color: "#E65100",
  },
  guideStepTxt: {
    flex: 1,
    fontSize: 12,
    fontWeight: "500",
  },
  guideCta: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: 10,
    paddingVertical: 11,
    marginTop: 4,
  },
  guideCtaTxt: {
    color: "#fff",
    fontSize: 14,
    fontWeight: "800",
  },
  metricsPreviewRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 8,
    marginBottom: 12,
    paddingBottom: 4,
  },
  metricPreviewTile: {
    flex: 1,
    minWidth: "22%",
    alignItems: "center",
    padding: 8,
    borderRadius: 10,
    borderWidth: 1,
    backgroundColor: "#ffffff",
    gap: 2,
  },
  metricPreviewVal: {
    fontSize: 15,
    fontWeight: "800",
  },
  metricPreviewLabel: {
    fontSize: 9,
    color: "#94a3b8",
    textAlign: "center",
  },

  // ── Permission Banner ──────────────────────────────────
  permissionBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    marginTop: 10,
    marginBottom: 12,
  },
  permissionBannerContent: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flex: 1,
  },
  permissionBannerText: {
    fontSize: 13,
    fontWeight: "600",
  },
  permissionBannerBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  permissionBannerBtnText: {
    color: "#ffffff",
    fontSize: 13,
    fontWeight: "700",
  },
});
