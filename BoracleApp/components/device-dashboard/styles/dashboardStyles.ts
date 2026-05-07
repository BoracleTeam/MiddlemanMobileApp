import { StyleSheet } from 'react-native';

export const dashboardStyles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
  },
  content: {
    padding: 16,
  },
  // Header
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 24,
  },
  headerTitle: {
    fontSize: 28,
    fontWeight: 'bold',
  },
  headerSubtitle: {
    fontSize: 14,
    marginTop: 4,
  },
  headerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    gap: 6,
  },
  headerBadgeText: {
    fontSize: 12,
    fontWeight: '600',
  },
  // Error Card
  errorCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 12,
    marginBottom: 20,
    borderWidth: 1,
    gap: 10,
  },
  errorCardText: {
    flex: 1,
    fontSize: 14,
  },
  // Section
  section: {
    marginBottom: 28,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
    gap: 8,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 12,
  },
  countBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  countBadgeText: {
    fontSize: 12,
    fontWeight: '600',
  },
  // Device Group
  deviceGroup: {
    marginBottom: 16,
  },
  deviceGroupTitle: {
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  // Sync Card
  syncCard: {
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
  },
  syncCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconContainer: {
    width: 48,
    height: 48,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  syncCardInfo: {
    flex: 1,
    marginLeft: 14,
  },
  syncCardTitle: {
    fontSize: 16,
    fontWeight: '600',
  },
  syncCardSubtitle: {
    fontSize: 13,
    marginTop: 2,
  },
  syncCardFooter: {
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: 1,
  },
  syncStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  statusChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    gap: 6,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusChipText: {
    fontSize: 12,
    fontWeight: '600',
  },
  intervalText: {
    fontSize: 12,
  },
  syncNowBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 10,
  },
  syncNowBtnText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  // Device Card
  deviceCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    minHeight: 72,
  },
  deviceCardLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  deviceIconContainer: {
    width: 40,
    height: 40,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  deviceCardInfo: {
    flex: 1,
    marginLeft: 12,
  },
  deviceCardName: {
    fontSize: 15,
    fontWeight: '600',
  },
  deviceCardMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
    gap: 8,
  },
  stateBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 4,
  },
  stateBadgeText: {
    fontSize: 10,
    fontWeight: '600',
  },
  batteryContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  batteryText: {
    fontSize: 12,
  },
  lastSeenText: {
    fontSize: 11,
  },
  deviceCardRight: {
    marginLeft: 12,
  },
  disconnectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    gap: 4,
  },
  disconnectBtnText: {
    fontSize: 12,
    fontWeight: '600',
  },
  reconnectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    gap: 4,
  },
  enableToggle: {
    marginLeft: 8,
  },
  loadingBtn: {
    width: 80,
    height: 32,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  // Swipeable Card
  swipeContainer: {
    position: 'relative',
    marginBottom: 10,
    overflow: 'hidden',
    minHeight: 72,
  },
  swipeCardWrapper: {
    position: 'relative',
    zIndex: 1,
  },
  deleteAction: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    width: 70,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 14,
    zIndex: 0,
  },
  // Discovered Device Item
  discoveredDeviceItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 12,
    marginBottom: 8,
    borderWidth: 1,
  },
  // Empty State
  emptyState: {
    alignItems: 'center',
    paddingVertical: 32,
  },
  emptyStateIcon: {
    width: 80,
    height: 80,
    borderRadius: 40,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  emptyStateTitle: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 6,
  },
  emptyStateSubtitle: {
    fontSize: 14,
    textAlign: 'center',
  },
  // FAB
  fabContainer: {
    position: 'absolute',
    right: 20,
  },
  fab: {
    width: 56,
    height: 56,
    borderRadius: 28,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 6,
    elevation: 8,
  },
  // Modal
  modalContainer: {
    flex: 1,
    marginTop: 60,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: 'bold',
  },
  modalCloseBtn: {
    padding: 4,
  },
  scanToggleBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    margin: 16,
    marginRight: 8,
    paddingVertical: 14,
    borderRadius: 12,
  },
  scanControls: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  showAllToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    margin: 16,
    marginLeft: 0,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  showAllToggleText: {
    fontSize: 14,
    fontWeight: '500',
  },
  scanToggleBtnText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  modalContent: {
    flex: 1,
    paddingHorizontal: 16,
  },
  // Confirm Connect Modal
  confirmOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  confirmContainer: {
    width: '100%',
    maxWidth: 340,
    borderRadius: 20,
    padding: 24,
    alignItems: 'center',
  },
  confirmIconContainer: {
    width: 80,
    height: 80,
    borderRadius: 40,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  confirmTitle: {
    fontSize: 22,
    fontWeight: 'bold',
    marginBottom: 12,
    textAlign: 'center',
  },
  confirmDeviceInfo: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
    marginBottom: 12,
    alignItems: 'center',
  },
  confirmDeviceName: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 4,
  },
  confirmDeviceRssi: {
    fontSize: 12,
  },
  confirmMessage: {
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 20,
    lineHeight: 20,
  },
  confirmButtons: {
    flexDirection: 'row',
    gap: 12,
    width: '100%',
  },
  confirmBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmCancelBtn: {
    borderWidth: 1,
  },
  confirmCancelText: {
    fontSize: 16,
    fontWeight: '600',
  },
  confirmOkBtn: {
    flexDirection: 'row',
    gap: 6,
  },
  confirmOkText: {
    fontSize: 16,
    fontWeight: '600',
  },
  // Pulsing Dot
  pulsingDotOuter: {
    position: 'absolute',
  },
  pulsingDotInner: {
    position: 'absolute',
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
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  guideIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: '#FFF3E0',
    justifyContent: 'center',
    alignItems: 'center',
  },
  guideTitle: {
    fontSize: 14,
    fontWeight: '800',
    marginBottom: 2,
  },
  guideSub: {
    fontSize: 12,
    lineHeight: 17,
  },
  guideStep: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 4,
  },
  guideStepNum: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#FFF3E0',
    textAlign: 'center',
    lineHeight: 18,
    fontSize: 10,
    fontWeight: '800',
    color: '#E65100',
  },
  guideStepTxt: {
    flex: 1,
    fontSize: 12,
    fontWeight: '500',
  },
  guideCta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: 10,
    paddingVertical: 11,
    marginTop: 4,
  },
  guideCtaTxt: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '800',
  },
  metricsPreviewRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
  },
  metricPreviewTile: {
    flex: 1,
    minWidth: '22%',
    alignItems: 'center',
    padding: 8,
    borderRadius: 10,
    borderWidth: 1,
    backgroundColor: '#ffffff',
    gap: 2,
  },
  metricPreviewVal: {
    fontSize: 15,
    fontWeight: '800',
  },
  metricPreviewLabel: {
    fontSize: 9,
    color: '#94a3b8',
    textAlign: 'center',
  },
  // Permission Banner
  permissionBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    marginTop: 10,
  },
  permissionBannerContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  permissionBannerText: {
    fontSize: 13,
    fontWeight: '600',
  },
  permissionBannerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  permissionBannerBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
});
