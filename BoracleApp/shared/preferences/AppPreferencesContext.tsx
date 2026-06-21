import React, { PropsWithChildren, createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ColorSchemeName, useColorScheme as useNativeColorScheme } from 'react-native';
import {
  AppLanguage,
  AppThemeMode,
  getDeviceLanguage,
  getLanguagePreference,
  getThemeModePreference,
  setLanguagePreference,
  setThemeModePreference,
} from './AppPreferencesStore';

type AppTranslationKey =
  | 'tab.home'
  | 'tab.explore'
  | 'tab.vitals'
  | 'tab.devices'
  | 'tab.profile'
  | 'tab.notifications'
  | 'home.greeting'
  | 'home.greeting.morning'
  | 'home.greeting.afternoon'
  | 'home.greeting.evening'
  | 'home.subtitle'
  | 'home.healthScoreLabel'
  | 'home.searchPlaceholder'
  | 'home.zone.realtimeStatus'
  | 'home.zone.dataControl'
  | 'home.zone.quickActions'
  | 'home.zone.todaySnapshot'
  | 'home.zone.middlemanHub'
  | 'home.device.noActive'
  | 'home.device.connectNew'
  | 'home.device.macId'
  | 'home.live'
  | 'home.idle'
  | 'home.tag.medicalSensor'
  | 'home.tag.battery'
  | 'home.tag.liveStream'
  | 'home.tag.idle'
  | 'home.sync.unsyncedRecords'
  | 'home.sync.cloudSynced'
  | 'home.sync.pending'
  | 'home.sync.error'
  | 'home.sync.now'
  | 'home.sync.syncing'
  | 'home.sync.notConfiguredTitle'
  | 'home.sync.notConfiguredMessage'
  | 'home.sync.localQueue'
  | 'home.sync.networkStatus'
  | 'home.sync.forceSync'
  | 'home.sync.networkOnline'
  | 'home.sync.networkOffline'
  | 'home.sync.networkUnknown'
  | 'home.section.healthScore'
  | 'home.overall.title'
  | 'home.overall.subtitle'
  | 'home.overall.excellent'
  | 'home.overall.trendingUp'
  | 'home.quick.bodyFat'
  | 'home.quick.vo2max'
  | 'home.section.smartMetrics'
  | 'home.section.todayMetrics'
  | 'home.seeAll'
  | 'home.metric.heartRate'
  | 'home.metric.bloodPressure'
  | 'home.metric.spo2'
  | 'home.metric.temperature'
  | 'home.metric.normal'
  | 'home.metric.updated'
  | 'home.metric.noData'
  | 'home.metric.agoSuffix'
  | 'home.metric.fromSource'
  | 'home.metric.justNow'
  | 'home.metric.minutesAgo'
  | 'home.metric.hoursAgo'
  | 'home.metric.ago'
  | 'home.metric.source.ble'
  | 'home.metric.source.healthkit'
  | 'home.metric.source.healthconnect'
  | 'home.metric.source.manual'
  | 'home.metric.source.unknown'
  | 'home.metric.bloodPressure.sysDia'
  | 'home.metric.status.normal'
  | 'home.metric.status.elevated'
  | 'home.metric.status.high'
  | 'home.metric.status.low'
  | 'home.metric.status.critical'
  | 'home.status.systemOk'
  | 'home.status.systemDegraded'
  | 'home.status.systemOffline'
  | 'home.status.systemPermissions'
  | 'home.noDevice.hint'
  | 'home.noDevice.action'
  | 'home.quick.addDeviceManual'
  | 'home.quick.detailReport'
  | 'home.quick.connectionHistory'
  | 'home.pipeline.title'
  | 'home.pipeline.subtitle'
  | 'home.pipeline.collect'
  | 'home.pipeline.process'
  | 'home.pipeline.store'
  | 'home.pipeline.lastSync'
  | 'home.pipeline.justNow'
  | 'home.pipeline.fewSecAgo'
  | 'home.pipeline.syncNowWithCount'
  | 'home.pipeline.stages.collecting'
  | 'home.pipeline.stages.collectingSub'
  | 'home.pipeline.stages.queued'
  | 'home.pipeline.stages.queuedSub'
  | 'home.pipeline.stages.syncing'
  | 'home.pipeline.stages.syncingSub'
  | 'home.pipeline.stages.synced'
  | 'home.pipeline.stages.syncedSub'
  | 'home.pipeline.stages.error'
  | 'home.pipeline.stages.errorSub'
  | 'home.pipeline.stages.idle'
  | 'home.pipeline.stages.idleSub'
  | 'home.pipeline.noDataYet'
  | 'home.pipeline.offline'
  | 'home.pipeline.records'
  | 'home.pipeline.ms'
  | 'home.pipeline.syncNow'
  | 'home.pipeline.syncing'
  | 'home.metricCard.addMetric'
  | 'home.metricCard.moreMetrics'
  | 'home.metric.steps'
  | 'home.metric.calories'
  | 'home.metric.hrv'
  | 'home.metric.respiratoryRate'
  | 'home.metric.stepsUnit'
  | 'home.metric.caloriesUnit'
  | 'home.metric.hrvUnit'
  | 'home.metric.respiratoryRateUnit'
  | 'home.metric.bloodPressure.sys'
  | 'home.metric.bloodPressure.dia'
  | 'home.metric.spo2.level'
  | 'home.metric.temperatureUnit'
  | 'home.suggestion.title'
  | 'home.suggestion.walkMore'
  | 'home.suggestion.hydrate'
  | 'home.suggestion.relax'
  | 'home.suggestion.sleepWell'
  | 'home.metricSelector.title'
  | 'home.metricSelector.subtitle'
  | 'home.metricSelector.add'
  | 'home.metricSelector.remove'
  | 'home.metricSelector.done'
  | 'home.activity.title'
  | 'home.activity.today'
  | 'home.activity.steps'
  | 'home.activity.calories'
  | 'home.activity.activeMin'
  | 'home.activity.goal'
  | 'home.goal.title'
  | 'home.goal.steps'
  | 'home.goal.calories'
  | 'home.goal.activeMin'
  | 'home.goal.save'
  | 'home.goal.cancel'
  | 'home.goal.dailySteps'
  | 'home.goal.dailyCalories'
  | 'home.goal.edit'
  | 'home.goal.setGoal'
  | 'home.goal.notSet'
  | 'home.notification.alert'
  | 'home.notification.heartRateHigh'
  | 'home.notification.heartRateLow'
  | 'home.notification.spo2Low'
  | 'home.notification.temperatureHigh'
  | 'home.notification.temperatureLow'
  | 'home.notification.stepsGoal'
  | 'home.notification.caloriesGoal'
  | 'home.notification.dismiss'
  | 'home.notification.view'
  | 'vitals.title'
  | 'vitals.subtitle'
  | 'vitals.lastSynced'
  | 'vitals.minutesAgo'
  | 'vitals.hoursAgo'
  | 'vitals.daysAgo'
  | 'vitals.metric.heartRate'
  | 'vitals.metric.steps'
  | 'vitals.metric.bloodPressure'
  | 'vitals.metric.spo2'
  | 'vitals.metric.temperature'
  | 'vitals.metric.energy'
  | 'vitals.metric.heartRateLong'
  | 'vitals.metric.stepsLong'
  | 'vitals.metric.bloodPressureLong'
  | 'vitals.metric.spo2Long'
  | 'vitals.metric.temperatureLong'
  | 'vitals.metric.energyLong'
  | 'vitals.range.1d'
  | 'vitals.range.1w'
  | 'vitals.range.1m'
  | 'vitals.range.6m'
  | 'vitals.range.1y'
  | 'vitals.range.all'
  | 'vitals.highest'
  | 'vitals.lowest'
  | 'vitals.trend'
  | 'vitals.timeline'
  | 'vitals.liveUpdates'
  | 'vitals.noData'
  | 'vitals.source'
  | 'vitals.unit.bpm'
  | 'vitals.unit.mmHg'
  | 'vitals.unit.percent'
  | 'vitals.unit.celsius'
  | 'vitals.unit.fahrenheit'
  | 'vitals.unit.kcal'
  | 'vitals.unit.steps'
  | 'vitals.unit.km'
  | 'vitals.unit.m'
  | 'vitals.unit.count'
  | 'health.title'
  | 'health.subtitle'
  | 'health.expoGo.title'
  | 'health.expoGo.subtitle'
  | 'health.expoGo.devBuild'
  | 'health.expoGo.openBle'
  | 'health.iosOnly.title'
  | 'health.iosOnly.subtitle'
  | 'health.loading'
  | 'health.error.title'
  | 'health.error.subtitle'
  | 'health.permission.title'
  | 'health.permission.subtitle'
  | 'health.permission.authorized'
  | 'health.permission.denied'
  | 'health.permission.pending'
  | 'health.refresh'
  | 'health.lastUpdated'
  | 'health.noSamples'
  | 'health.chart.title'
  | 'health.chart.subtitle'
  | 'health.summary.title'
  | 'health.summary.subtitle'
  | 'health.metric.heartRate'
  | 'health.metric.hrv'
  | 'health.metric.steps'
  | 'health.metric.activeEnergy'
  | 'health.metric.distance'
  | 'health.metric.flightsClimbed'
  | 'health.metric.respiratoryRate'
  | 'health.metric.oxygenSaturation'
  | 'health.metric.noData'
  | 'health.quick.goBle'
  | 'health.quick.goHome'
  | 'profile.settings'
  | 'profile.language'
  | 'profile.theme'
  | 'profile.theme.system'
  | 'profile.theme.light'
  | 'profile.theme.dark'
  | 'profile.language.vi'
  | 'profile.language.en'
  | 'profile.title.profileInfo'
  | 'profile.title.overview'
  | 'profile.title.actions'
  | 'profile.title.connectedDevices'
  | 'profile.title.privacy'
  | 'profile.emptyDevices'
  | 'profile.exportSummary'
  | 'profile.deleteLocalData'
  | 'profile.localDataHint'
  | 'profile.syncNow'
  | 'profile.syncing'
  | 'profile.logout'
  | 'profile.confirmLogoutTitle'
  | 'profile.confirmLogoutMessage'
  | 'common.cancel'
  | 'common.save'
  // ─── Auth shared ───────────────────────────────────────────────────────────
  | 'auth.or'
  | 'auth.serverConfig'
  | 'auth.serverConfigTitle'
  | 'auth.error.emailRequired'
  | 'auth.error.emailInvalid'
  | 'auth.error.passwordRequired'
  | 'auth.error.loginFailed'
  | 'auth.error.googleFailed'
  | 'auth.success.ok'
  // ─── Sign in ───────────────────────────────────────────────────────────────
  | 'auth.signin.title'
  | 'auth.signin.welcome'
  | 'auth.signin.subtitle'
  | 'auth.signin.emailLabel'
  | 'auth.signin.emailPlaceholder'
  | 'auth.signin.passwordLabel'
  | 'auth.signin.passwordPlaceholder'
  | 'auth.signin.rememberMe'
  | 'auth.signin.forgotPassword'
  | 'auth.signin.button'
  | 'auth.signin.noAccount'
  | 'auth.signin.signUp'
  // ─── Sign up ───────────────────────────────────────────────────────────────
  | 'auth.signup.title'
  | 'auth.signup.welcome'
  | 'auth.signup.fullName'
  | 'auth.signup.fullNamePlaceholder'
  | 'auth.signup.emailPlaceholder'
  | 'auth.signup.phone'
  | 'auth.signup.phonePlaceholder'
  | 'auth.signup.passwordPlaceholder'
  | 'auth.signup.confirmPassword'
  | 'auth.signup.confirmPlaceholder'
  | 'auth.signup.button'
  | 'auth.signup.or'
  | 'auth.signup.hasAccount'
  | 'auth.signup.signIn'
  | 'auth.error.nameRequired'
  | 'auth.error.nameTooShort'
  | 'auth.error.phoneRequired'
  | 'auth.error.phoneInvalid'
  | 'auth.error.passwordWeak'
  | 'auth.error.confirmRequired'
  | 'auth.error.passwordMismatch'
  | 'auth.error.signupFailed'
  | 'auth.success.otpSentTitle'
  | 'auth.success.otpSentMessage'
  | 'auth.success.continue'
  | 'auth.success.googleDone'
  // ─── Consent sheet ─────────────────────────────────────────────────────────
  | 'auth.consent.heroTitle'
  | 'auth.consent.heroSub'
  | 'auth.consent.requiredLabel'
  | 'auth.consent.terms.title'
  | 'auth.consent.terms.desc'
  | 'auth.consent.terms.link'
  | 'auth.consent.privacy.title'
  | 'auth.consent.privacy.desc'
  | 'auth.consent.privacy.link'
  | 'auth.consent.research.title'
  | 'auth.consent.research.desc'
  | 'auth.consent.badge.required'
  | 'auth.consent.badge.optional'
  | 'auth.consent.agreeBtn'
  | 'auth.consent.agreeBtnPending'
  | 'auth.consent.footnote'
  // ─── Verify OTP ────────────────────────────────────────────────────────────
  | 'auth.verifyOtp.headerTitle'
  | 'auth.verifyOtp.welcome'
  | 'auth.verifyOtp.description'
  | 'auth.verifyOtp.otpLabel'
  | 'auth.verifyOtp.button'
  | 'auth.verifyOtp.didntReceive'
  | 'auth.verifyOtp.resendButton'
  | 'auth.verifyOtp.sending'
  | 'auth.verifyOtp.resendCountdown'
  | 'auth.verifyOtp.editEmail'
  | 'auth.verifyOtp.error.invalidOtp'
  | 'auth.verifyOtp.error.verifyFailed'
  | 'auth.verifyOtp.error.resendFailed'
  | 'auth.verifyOtp.success.resendTitle'
  | 'auth.verifyOtp.success.resendExpiry'
  | 'auth.verifyOtp.alert.verifyFailedTitle'
  | 'auth.verifyOtp.alert.resendFailedTitle'
  // ─── Forgot Password ───────────────────────────────────────────────────────
  | 'auth.forgotPassword.title'
  | 'auth.forgotPassword.subtitleEmail'
  | 'auth.forgotPassword.subtitleReset'
  | 'auth.forgotPassword.subtitleResetWithExpiry'
  | 'auth.forgotPassword.emailLabel'
  | 'auth.forgotPassword.emailPlaceholder'
  | 'auth.forgotPassword.otpLabel'
  | 'auth.forgotPassword.otpPlaceholder'
  | 'auth.forgotPassword.newPasswordLabel'
  | 'auth.forgotPassword.newPasswordPlaceholder'
  | 'auth.forgotPassword.confirmPasswordLabel'
  | 'auth.forgotPassword.confirmPasswordPlaceholder'
  | 'auth.forgotPassword.sendOtpButton'
  | 'auth.forgotPassword.resetButton'
  | 'auth.forgotPassword.resendOtp'
  | 'auth.forgotPassword.backToSignIn'
  | 'auth.forgotPassword.error.invalidEmail'
  | 'auth.forgotPassword.error.invalidOtp'
  | 'auth.forgotPassword.error.weakPassword'
  | 'auth.forgotPassword.error.passwordMismatch'
  | 'auth.forgotPassword.error.sendOtpFailed'
  | 'auth.forgotPassword.error.resetFailed'
  | 'auth.forgotPassword.success.otpSentTitle'
  | 'auth.forgotPassword.success.otpSentMessage'
  | 'auth.forgotPassword.success.resetTitle'
  | 'auth.forgotPassword.success.resetMessage'
  | 'auth.forgotPassword.success.signIn'
  // ─── Onboarding ────────────────────────────────────────────────────────────
  | 'onboarding.slide1.eyebrow'
  | 'onboarding.slide1.title'
  | 'onboarding.slide1.body'
  | 'onboarding.slide2.eyebrow'
  | 'onboarding.slide2.title'
  | 'onboarding.slide2.body'
  | 'onboarding.slide3.eyebrow'
  | 'onboarding.slide3.title'
  | 'onboarding.slide3.body'
  | 'onboarding.skip'
  | 'onboarding.next'
  | 'onboarding.getStarted'
  | 'onboarding.hasAccount';

const MESSAGES: Record<AppLanguage, Record<AppTranslationKey, string>> = {
  vi: {
    'tab.home': 'Trang chủ',
    'tab.explore': 'Vital',
    'tab.vitals': 'Chỉ số',
    'tab.devices': 'Thiết bị',
    'tab.profile': 'Hồ sơ',
    'tab.notifications': 'Thông báo',
    'home.greeting': 'Xin chào',
    'home.greeting.morning': 'Chào buổi sáng',
    'home.greeting.afternoon': 'Chào buổi chiều',
    'home.greeting.evening': 'Chào buổi tối',
    'home.subtitle': 'Dữ liệu của bạn - Tiến độ của bạn - Hành trình của bạn',
    'home.healthScoreLabel': 'Điểm sức khỏe',
    'home.searchPlaceholder': 'Tìm kiếm ...',
    'home.zone.realtimeStatus': 'Giám sát thời gian thực',
    'home.zone.dataControl': 'Trạm điều phối dữ liệu',
    'home.zone.quickActions': 'Thao tác nhanh',
    'home.zone.todaySnapshot': 'Bức tranh hôm nay',
    'home.zone.middlemanHub': 'Trạm Trung Chuyển',
    'home.device.noActive': 'Chưa có thiết bị hoạt động',
    'home.device.connectNew': 'Khám phá & kết nối thiết bị mới',
    'home.device.macId': 'MAC/ID',
    'home.live': 'TRỰC TUYẾN',
    'home.idle': 'TẠM NGƯNG',
    'home.tag.medicalSensor': 'CẢM BIẾN Y TẾ',
    'home.tag.battery': 'PIN',
    'home.tag.liveStream': 'TRUYỀN THỜI GIAN THỰC',
    'home.tag.idle': 'KHÔNG HOẠT ĐỘNG',
    'home.sync.unsyncedRecords': 'Dữ liệu chưa đồng bộ',
    'home.sync.cloudSynced': 'Đám mây đã đồng bộ',
    'home.sync.pending': 'Đang chờ mạng / chờ tải lên',
    'home.sync.error': 'Lỗi kết nối máy chủ',
    'home.sync.now': 'Đồng bộ ngay',
    'home.sync.syncing': 'ĐANG ĐỒNG BỘ...',
    'home.sync.notConfiguredTitle': 'Chưa cấu hình đồng bộ',
    'home.sync.notConfiguredMessage': 'Hãy đặt EXPO_PUBLIC_SYNC_ENDPOINT trước khi đồng bộ.',
    'home.sync.localQueue': 'Hàng đợi cục bộ',
    'home.sync.networkStatus': 'Trạng thái mạng',
    'home.sync.forceSync': 'Ép đồng bộ',
    'home.sync.networkOnline': 'Đang kết nối',
    'home.sync.networkOffline': 'Ngoại tuyến',
    'home.sync.networkUnknown': 'Không rõ',
    'home.section.healthScore': 'Điểm sức khỏe',
    'home.overall.title': 'Sức khỏe tổng quan',
    'home.overall.subtitle': 'Dựa trên dữ liệu hiện tại, trạng thái sức khỏe của bạn đang tốt hơn mức trung bình.',
    'home.overall.excellent': 'Xuất sắc',
    'home.overall.trendingUp': 'Xu hướng tăng (+2%)',
    'home.quick.bodyFat': 'MỠ CƠ THỂ',
    'home.quick.vo2max': 'VO2 TỐI ĐA',
    'home.section.smartMetrics': 'Chỉ số sức khỏe thông minh',
    'home.section.todayMetrics': 'Chỉ số hôm nay',
    'home.seeAll': 'Xem tất cả',
    'home.metric.heartRate': 'Nhịp tim',
    'home.metric.bloodPressure': 'Huyết áp',
    'home.metric.spo2': 'SpO2',
    'home.metric.temperature': 'Nhiệt độ',
    'home.metric.normal': 'BÌNH THƯỜNG',
    'home.metric.updated': 'Cập nhật',
    'home.metric.noData': 'Chưa có dữ liệu',
    'home.metric.agoSuffix': 'trước',
    'home.metric.fromSource': 'từ',
    'home.metric.justNow': 'Vừa xong',
    'home.metric.minutesAgo': 'phút trước',
    'home.metric.hoursAgo': 'giờ trước',
    'home.metric.ago': 'trước',
    'home.metric.source.ble': 'BLE',
    'home.metric.source.healthkit': 'HealthKit',
    'home.metric.source.healthconnect': 'Health Connect',
    'home.metric.source.manual': 'Nhập tay',
    'home.metric.source.unknown': 'Không rõ',
    'home.metric.bloodPressure.sysDia': '{sys}/{dia} mmHg',
    'home.metric.status.normal': 'Bình thường',
    'home.metric.status.elevated': 'Hơi cao',
    'home.metric.status.high': 'Cao',
    'home.metric.status.low': 'Thấp',
    'home.metric.status.critical': 'Nguy hiểm',
    'home.status.systemOk': 'Hệ thống hoạt động tốt',
    'home.status.systemDegraded': 'Đang rớt mạng hoặc lỗi quyền',
    'home.status.systemOffline': 'Ngoại tuyến hoàn toàn',
    'home.status.systemPermissions': 'Mất quyền hệ điều hành',
    'home.noDevice.hint': 'Hệ thống đang hoạt động ngầm để theo dõi sức khỏe của bạn',
    'home.noDevice.action': 'Kết nối thiết bị BLE để nhận dữ liệu thời gian thực',
    'home.quick.addDeviceManual': 'Thêm thiết bị thủ công',
    'home.quick.detailReport': 'Xem báo cáo chi tiết',
    'home.quick.connectionHistory': 'Lịch sử kết nối',
    'home.pipeline.title': 'Boracle Data Pipeline',
    'home.pipeline.subtitle': 'Trạng thái đồng bộ dữ liệu hệ thống',
    'home.pipeline.collect': 'Thu thập dữ liệu',
    'home.pipeline.process': 'Xử lý dữ liệu',
    'home.pipeline.store': 'Lưu trữ dữ liệu',
    'home.pipeline.lastSync': 'LẦN ĐỒNG BỘ CUỐI',
    'home.pipeline.justNow': 'VỪA XONG',
    'home.pipeline.fewSecAgo': 'VÀI GIÂY TRƯỚC',
    'home.pipeline.syncNowWithCount': 'ĐỒNG BỘ NGAY',
    'home.pipeline.stages.collecting': 'Thu thập',
    'home.pipeline.stages.collectingSub': 'BLE · HealthKit',
    'home.pipeline.stages.queued': 'Đã xếp hàng',
    'home.pipeline.stages.queuedSub': 'SQLite buffer',
    'home.pipeline.stages.syncing': 'Đang đồng bộ',
    'home.pipeline.stages.syncingSub': 'Uploading...',
    'home.pipeline.stages.synced': 'Đã đồng bộ',
    'home.pipeline.stages.syncedSub': 'Backend confirmed',
    'home.pipeline.stages.error': 'Lỗi',
    'home.pipeline.stages.errorSub': 'Sync thất bại',
    'home.pipeline.stages.idle': 'Đang chờ',
    'home.pipeline.stages.idleSub': 'Không có dữ liệu',
    'home.pipeline.noDataYet': 'Chưa có dữ liệu',
    'home.pipeline.offline': 'Offline',
    'home.pipeline.records': 'bản ghi',
    'home.pipeline.ms': 'ms',
    'home.pipeline.syncNow': 'ĐỒNG BỘ NGAY',
    'home.pipeline.syncing': 'Đang đồng bộ...',
    'home.metricCard.addMetric': 'Thêm chỉ số',
    'home.metricCard.moreMetrics': 'Thêm metrics',
    'home.metric.steps': 'Số bước',
    'home.metric.calories': 'Năng lượng',
    'home.metric.hrv': 'HRV',
    'home.metric.respiratoryRate': 'Nhịp thở',
    'home.metric.stepsUnit': 'steps',
    'home.metric.caloriesUnit': 'kcal',
    'home.metric.hrvUnit': 'ms',
    'home.metric.respiratoryRateUnit': 'breaths/min',
    'home.metric.bloodPressure.sys': 'Huyết áp tâm thu',
    'home.metric.bloodPressure.dia': 'Huyết áp tâm trương',
    'home.metric.spo2.level': 'Mức oxy máu',
    'home.metric.temperatureUnit': 'Nhiệt độ',
    'home.suggestion.title': 'Gợi ý hôm nay',
    'home.suggestion.walkMore': 'Nên đi bộ thêm {steps} bước nữa để đạt mục tiêu!',
    'home.suggestion.hydrate': 'Uống thêm nước để duy trì SpO2 ổn định.',
    'home.suggestion.relax': 'Nhịp tim hơi cao. Hãy thư giãn vài phút.',
    'home.suggestion.sleepWell': 'Ngủ đủ giấc giúp HRV cải thiện tốt hơn.',
    'home.metricSelector.title': 'Tuỳ chỉnh chỉ số',
    'home.metricSelector.subtitle': 'Chọn các chỉ số sức khỏe hiển thị trên màn hình chính',
    'home.metricSelector.add': 'Thêm',
    'home.metricSelector.remove': 'Gỡ',
    'home.metricSelector.done': 'Xong',
    'home.activity.title': 'Hoạt động hôm nay',
    'home.activity.today': 'Hôm nay',
    'home.activity.steps': 'Bước chân',
    'home.activity.calories': 'Năng lượng',
    'home.activity.activeMin': 'Phút vận động',
    'home.activity.goal': 'Mục tiêu',
    'home.goal.title': 'Mục tiêu hàng ngày',
    'home.goal.steps': 'Bước chân',
    'home.goal.calories': 'Năng lượng (kcal)',
    'home.goal.activeMin': 'Phút vận động',
    'home.goal.save': 'Lưu mục tiêu',
    'home.goal.cancel': 'Huỷ',
    'home.goal.dailySteps': 'Mục tiêu bước chân',
    'home.goal.dailyCalories': 'Mục tiêu năng lượng',
    'home.goal.edit': 'Sửa',
    'home.goal.setGoal': 'Đặt mục tiêu',
    'home.goal.notSet': 'Chưa đặt',
    'home.notification.alert': 'Cảnh báo sức khoẻ',
    'home.notification.heartRateHigh': 'Nhịp tim cao bất thường ({bpm} BPM)',
    'home.notification.heartRateLow': 'Nhịp tim thấp bất thường ({bpm} BPM)',
    'home.notification.spo2Low': 'Mức oxy máu thấp ({value}%)',
    'home.notification.temperatureHigh': 'Nhiệt độ cao ({value}°C)',
    'home.notification.temperatureLow': 'Nhiệt độ thấp ({value}°C)',
    'home.notification.stepsGoal': 'Bạn đã đạt {value} bước! Mục tiêu hoàn thành.',
    'home.notification.caloriesGoal': 'Bạn đã đốt {value} kcal! Mục tiêu hoàn thành.',
    'home.notification.dismiss': 'Bỏ qua',
    'home.notification.view': 'Xem chi tiết',
    'vitals.title': 'Vitals',
    'vitals.subtitle': 'Dữ liệu sinh trắc học trực tiếp từ thiết bị của bạn',
    'vitals.lastSynced': 'Lần đồng bộ gần nhất',
    'vitals.minutesAgo': 'phút trước',
    'vitals.hoursAgo': 'giờ trước',
    'vitals.daysAgo': 'ngày trước',
    'vitals.metric.heartRate': 'Nhịp tim',
    'vitals.metric.steps': 'Số bước',
    'vitals.metric.bloodPressure': 'Huyết áp',
    'vitals.metric.spo2': 'SpO2',
    'vitals.metric.temperature': 'Nhiệt độ',
    'vitals.metric.energy': 'Năng lượng',
    'vitals.metric.heartRateLong': 'Nhịp tim',
    'vitals.metric.stepsLong': 'Số bước chân',
    'vitals.metric.bloodPressureLong': 'Huyết áp',
    'vitals.metric.spo2Long': 'SpO2',
    'vitals.metric.temperatureLong': 'Nhiệt độ',
    'vitals.metric.energyLong': 'Năng lượng hoạt động',
    'vitals.range.1d': '1D',
    'vitals.range.1w': '1W',
    'vitals.range.1m': '1M',
    'vitals.range.6m': '6M',
    'vitals.range.1y': '1Y',
    'vitals.range.all': 'ALL',
    'vitals.highest': 'Cao nhất',
    'vitals.lowest': 'Thấp nhất',
    'vitals.trend': 'Xu hướng',
    'vitals.timeline': 'Dòng thời gian',
    'vitals.liveUpdates': 'Cập nhật trực tiếp',
    'vitals.noData': 'Chưa có dữ liệu',
    'vitals.source': 'Nguồn',
    'vitals.unit.bpm': 'BPM',
    'vitals.unit.mmHg': 'mmHg',
    'vitals.unit.percent': '%',
    'vitals.unit.celsius': '°C',
    'vitals.unit.fahrenheit': '°F',
    'vitals.unit.kcal': 'kcal',
    'vitals.unit.steps': 'steps',
    'vitals.unit.km': 'km',
    'vitals.unit.m': 'm',
    'vitals.unit.count': 'count',
    'health.title': 'HealthKit',
    'health.subtitle': 'Theo dõi và đọc dữ liệu sức khỏe từ Apple Health.',
    'health.expoGo.title': 'HealthKit chưa khả dụng trong Expo Go',
    'health.expoGo.subtitle': 'Màn này cần native module của HealthKit nên chỉ chạy trong Development Build (dev client / EAS).',
    'health.expoGo.devBuild': 'Chạy bằng development build',
    'health.expoGo.openBle': 'Đi tới BLE',
    'health.iosOnly.title': 'HealthKit chỉ hỗ trợ iOS',
    'health.iosOnly.subtitle': 'Hãy mở màn này trên thiết bị iPhone hoặc iOS simulator có hỗ trợ HealthKit.',
    'health.loading': 'Đang tải HealthKit...',
    'health.error.title': 'Không tải được dữ liệu HealthKit',
    'health.error.subtitle': 'Hãy kiểm tra quyền truy cập Health hoặc chạy lại dev build.',
    'health.permission.title': 'Quyền truy cập Health',
    'health.permission.subtitle': 'Ứng dụng sẽ xin quyền đọc các chỉ số được hỗ trợ.',
    'health.permission.authorized': 'Đã cấp quyền',
    'health.permission.denied': 'Đã từ chối',
    'health.permission.pending': 'Đang chờ cấp quyền',
    'health.refresh': 'Làm mới',
    'health.lastUpdated': 'Cập nhật lần cuối',
    'health.noSamples': 'Chưa có mẫu dữ liệu',
    'health.chart.title': 'Biểu đồ nhịp tim gần đây',
    'health.chart.subtitle': 'Dữ liệu cập nhật tự động khi HealthKit có mẫu mới.',
    'health.summary.title': 'Tổng quan chỉ số',
    'health.summary.subtitle': 'Các chỉ số đồng bộ từ Apple Health trên thiết bị hiện tại.',
    'health.metric.heartRate': 'Nhịp tim',
    'health.metric.hrv': 'HRV SDNN',
    'health.metric.steps': 'Số bước',
    'health.metric.activeEnergy': 'Năng lượng hoạt động',
    'health.metric.distance': 'Quãng đường đi/chạy',
    'health.metric.flightsClimbed': 'Số tầng leo',
    'health.metric.respiratoryRate': 'Nhịp thở',
    'health.metric.oxygenSaturation': 'SpO2',
    'health.metric.noData': 'Chưa có dữ liệu',
    'health.quick.goBle': 'Mở BLE',
    'health.quick.goHome': 'Về Home',
    'profile.settings': 'Hiển thị',
    'profile.language': 'Ngôn ngữ',
    'profile.theme': 'Giao diện',
    'profile.theme.system': 'Theo hệ thống',
    'profile.theme.light': 'Sáng',
    'profile.theme.dark': 'Tối',
    'profile.language.vi': 'Tiếng Việt',
    'profile.language.en': 'English',
    'profile.title.profileInfo': 'Thông tin hồ sơ',
    'profile.title.overview': 'Tổng quan',
    'profile.title.actions': 'Hành động hồ sơ',
    'profile.title.connectedDevices': 'Thiết bị đã kết nối (local)',
    'profile.title.privacy': 'Quyền riêng tư & dữ liệu local',
    'profile.emptyDevices': 'Chưa có thiết bị nào trong dữ liệu local.',
    'profile.exportSummary': 'Xuất tóm tắt local',
    'profile.deleteLocalData': 'Xóa dữ liệu sức khỏe local',
    'profile.localDataHint': 'Mọi payload sức khỏe được lưu trên thiết bị trước khi sync.',
    'profile.syncNow': 'Đồng bộ ngay',
    'profile.syncing': 'Đang đồng bộ...',
    'profile.logout': 'Đăng xuất',
    'profile.confirmLogoutTitle': 'Đăng xuất',
    'profile.confirmLogoutMessage': 'Bạn có chắc muốn đăng xuất?',
    'common.cancel': 'Hủy',
    'common.save': 'Lưu',
    'auth.or': 'HOẶC',
    'auth.serverConfig': 'Cấu hình máy chủ',
    'auth.serverConfigTitle': 'Cấu hình máy chủ',
    'auth.error.emailRequired': 'Email là bắt buộc',
    'auth.error.emailInvalid': 'Vui lòng nhập địa chỉ email hợp lệ',
    'auth.error.passwordRequired': 'Mật khẩu là bắt buộc',
    'auth.error.loginFailed': 'Đăng nhập thất bại. Vui lòng thử lại.',
    'auth.error.googleFailed': 'Đăng nhập Google thất bại',
    'auth.success.ok': 'OK',
    'auth.signin.title': 'ĐĂNG NHẬP',
    'auth.signin.welcome': 'CHÀO MỪNG',
    'auth.signin.subtitle': 'Rất vui được gặp lại bạn. Đăng nhập để tiếp tục.',
    'auth.signin.emailLabel': 'Email',
    'auth.signin.emailPlaceholder': 'Nhập email của bạn',
    'auth.signin.passwordLabel': 'Mật khẩu',
    'auth.signin.passwordPlaceholder': 'Nhập mật khẩu',
    'auth.signin.rememberMe': 'Ghi nhớ đăng nhập',
    'auth.signin.forgotPassword': 'Quên mật khẩu?',
    'auth.signin.button': 'ĐĂNG NHẬP',
    'auth.signin.noAccount': 'Chưa có tài khoản?',
    'auth.signin.signUp': 'Đăng ký',
    'auth.signup.title': 'TẠO TÀI KHOẢN',
    'auth.signup.welcome': 'BẮT ĐẦU NÀO!',
    'auth.signup.fullName': 'Họ và tên',
    'auth.signup.fullNamePlaceholder': 'Nhập họ và tên',
    'auth.signup.emailPlaceholder': 'Nhập email của bạn',
    'auth.signup.phone': 'Số điện thoại',
    'auth.signup.phonePlaceholder': 'Nhập số điện thoại',
    'auth.signup.passwordPlaceholder': 'Tối thiểu 8 ký tự',
    'auth.signup.confirmPassword': 'Xác nhận mật khẩu',
    'auth.signup.confirmPlaceholder': 'Nhập lại mật khẩu',
    'auth.signup.button': 'ĐĂNG KÝ',
    'auth.signup.or': 'hoặc đăng ký bằng',
    'auth.signup.hasAccount': 'Đã có tài khoản?',
    'auth.signup.signIn': 'Đăng nhập',
    'auth.error.nameRequired': 'Họ và tên là bắt buộc',
    'auth.error.nameTooShort': 'Tên phải có ít nhất 2 ký tự',
    'auth.error.phoneRequired': 'Số điện thoại là bắt buộc',
    'auth.error.phoneInvalid': 'Vui lòng nhập số điện thoại hợp lệ (10-11 chữ số)',
    'auth.error.passwordWeak': 'Mật khẩu phải có 8+ ký tự, gồm hoa, thường, số và ký tự đặc biệt',
    'auth.error.confirmRequired': 'Vui lòng xác nhận mật khẩu',
    'auth.error.passwordMismatch': 'Mật khẩu không khớp',
    'auth.error.signupFailed': 'Đăng ký thất bại. Vui lòng thử lại.',
    'auth.success.otpSentTitle': 'Thành công',
    'auth.success.otpSentMessage': 'Mã OTP đã gửi đến email của bạn. Vui lòng xác minh để tiếp tục.',
    'auth.success.continue': 'Tiếp tục',
    'auth.success.googleDone': 'Đăng ký Google thành công!',
    'auth.consent.heroTitle': 'Quyền riêng tư của bạn',
    'auth.consent.heroSub': 'Xem xét và chấp nhận các điều khoản bên dưới để tạo tài khoản.\nCác mục bắt buộc phải được chấp nhận để tiếp tục.',
    'auth.consent.requiredLabel': 'bắt buộc',
    'auth.consent.terms.title': 'Điều khoản dịch vụ',
    'auth.consent.terms.desc': 'Bạn đồng ý với các quy tắc và hướng dẫn sử dụng Boracle.',
    'auth.consent.terms.link': 'Đọc điều khoản',
    'auth.consent.privacy.title': 'Chính sách bảo mật',
    'auth.consent.privacy.desc': 'Cách chúng tôi thu thập, lưu trữ và bảo vệ dữ liệu cá nhân của bạn.',
    'auth.consent.privacy.link': 'Đọc chính sách',
    'auth.consent.research.title': 'Nghiên cứu y tế',
    'auth.consent.research.desc': 'Chia sẻ dữ liệu sức khỏe ẩn danh để hỗ trợ nghiên cứu khoa học. Bạn có thể rút lại bất cứ lúc nào.',
    'auth.consent.badge.required': 'Bắt buộc',
    'auth.consent.badge.optional': 'Tùy chọn',
    'auth.consent.agreeBtn': 'Đồng ý & Tạo tài khoản',
    'auth.consent.agreeBtnPending': 'Chấp nhận các mục bắt buộc để tiếp tục',
    'auth.consent.footnote': 'Bạn có thể xem lại và quản lý các cài đặt này bất cứ lúc nào trong Cài đặt quyền riêng tư.',
    'onboarding.slide1.eyebrow': '🏥 Trung tâm sức khỏe',
    'onboarding.slide1.title': 'Theo dõi từng nhịp tim',
    'onboarding.slide1.body': 'Kết nối thiết bị đeo và tích hợp Apple Health hoặc Google Health Connect. Tất cả chỉ số sức khỏe hội tụ vào một bảng điều khiển đẹp mắt.',
    'onboarding.slide2.eyebrow': '⚡ Đồng bộ thời gian thực',
    'onboarding.slide2.title': 'Dữ liệu trực tiếp mọi nơi',
    'onboarding.slide2.body': 'Theo dõi nhịp tim, mức oxy và chỉ số hoạt động cập nhật tức thì. Dữ liệu sức khỏe luôn trong tầm tay, dù bạn đang ở đâu.',
    'onboarding.slide3.eyebrow': '🔒 Bảo mật hàng đầu',
    'onboarding.slide3.title': 'Dữ liệu của bạn, quyền của bạn',
    'onboarding.slide3.body': 'Mọi cài đặt đều do bạn kiểm soát. Quản lý quyền, tùy chỉnh đồng bộ và giữ thông tin sức khỏe an toàn, hoàn toàn riêng tư.',
    'onboarding.skip': 'Bỏ qua',
    'onboarding.next': 'Tiếp theo',
    'onboarding.getStarted': 'Bắt đầu ngay',
    'onboarding.hasAccount': 'Tôi đã có tài khoản',
    'auth.verifyOtp.headerTitle': 'XÁC THỰC EMAIL',
    'auth.verifyOtp.welcome': 'XÁC NHẬN EMAIL CỦA BẠN',
    'auth.verifyOtp.description': 'Chúng tôi đã gửi mã xác thực 6 chữ số đến:',
    'auth.verifyOtp.otpLabel': 'Nhập mã OTP',
    'auth.verifyOtp.button': 'XÁC THỰC EMAIL',
    'auth.verifyOtp.didntReceive': 'Chưa nhận được mã?',
    'auth.verifyOtp.resendButton': 'Gửi lại OTP',
    'auth.verifyOtp.sending': 'Đang gửi...',
    'auth.verifyOtp.resendCountdown': 'Gửi lại OTP sau {n}s',
    'auth.verifyOtp.editEmail': 'Email sai? Quay lại để sửa',
    'auth.verifyOtp.error.invalidOtp': 'Vui lòng nhập mã OTP hợp lệ gồm 6 chữ số',
    'auth.verifyOtp.error.verifyFailed': 'Xác thực OTP thất bại. Vui lòng thử lại.',
    'auth.verifyOtp.error.resendFailed': 'Gửi lại OTP thất bại. Vui lòng thử lại.',
    'auth.verifyOtp.success.resendTitle': 'Thành công',
    'auth.verifyOtp.success.resendExpiry': 'OTP hết hạn sau {n} phút.',
    'auth.verifyOtp.alert.verifyFailedTitle': 'Xác thực thất bại',
    'auth.verifyOtp.alert.resendFailedTitle': 'Gửi lại thất bại',
    'auth.forgotPassword.title': 'Quên mật khẩu?',
    'auth.forgotPassword.subtitleEmail': 'Nhập email tài khoản và chúng tôi sẽ gửi mã OTP để đặt lại.',
    'auth.forgotPassword.subtitleReset': 'Nhập mã OTP và chọn mật khẩu mới.',
    'auth.forgotPassword.subtitleResetWithExpiry': 'Nhập mã OTP (gửi trong {n} phút) và chọn mật khẩu mới.',
    'auth.forgotPassword.emailLabel': 'Email',
    'auth.forgotPassword.emailPlaceholder': 'Nhập email của bạn',
    'auth.forgotPassword.otpLabel': 'Mã OTP',
    'auth.forgotPassword.otpPlaceholder': 'Mã OTP 6 chữ số',
    'auth.forgotPassword.newPasswordLabel': 'Mật khẩu mới',
    'auth.forgotPassword.newPasswordPlaceholder': 'Nhập mật khẩu mới',
    'auth.forgotPassword.confirmPasswordLabel': 'Xác nhận mật khẩu',
    'auth.forgotPassword.confirmPasswordPlaceholder': 'Xác nhận mật khẩu mới',
    'auth.forgotPassword.sendOtpButton': 'GỬI MÃ OTP',
    'auth.forgotPassword.resetButton': 'ĐẶT LẠI MẬT KHẨU',
    'auth.forgotPassword.resendOtp': 'Gửi lại OTP',
    'auth.forgotPassword.backToSignIn': 'Quay lại đăng nhập',
    'auth.forgotPassword.error.invalidEmail': 'Vui lòng nhập địa chỉ email hợp lệ.',
    'auth.forgotPassword.error.invalidOtp': 'Mã OTP phải có 6 chữ số.',
    'auth.forgotPassword.error.weakPassword': 'Mật khẩu phải có ít nhất 8 ký tự, bao gồm chữ hoa, chữ thường, số và ký tự đặc biệt.',
    'auth.forgotPassword.error.passwordMismatch': 'Mật khẩu không khớp.',
    'auth.forgotPassword.error.sendOtpFailed': 'Không thể yêu cầu mã OTP đặt lại.',
    'auth.forgotPassword.error.resetFailed': 'Không thể đặt lại mật khẩu.',
    'auth.forgotPassword.success.otpSentTitle': 'Kiểm tra email',
    'auth.forgotPassword.success.otpSentMessage': 'OTP đã gửi để đặt lại mật khẩu.',
    'auth.forgotPassword.success.resetTitle': 'Đặt lại mật khẩu',
    'auth.forgotPassword.success.resetMessage': 'Đặt lại mật khẩu thành công.',
    'auth.forgotPassword.success.signIn': 'Đăng nhập',
  },
  en: {
    'tab.home': 'Home',
    'tab.explore': 'Vital',
    'tab.vitals': 'Vitals',
    'tab.devices': 'Devices',
    'tab.profile': 'Profile',
    'tab.notifications': 'Notifications',
    'home.greeting': 'Hi',
    'home.greeting.morning': 'Good morning',
    'home.greeting.afternoon': 'Good afternoon',
    'home.greeting.evening': 'Good evening',
    'home.subtitle': 'Your data - Your progress - Your path',
    'home.healthScoreLabel': 'Health Score',
    'home.searchPlaceholder': 'Search ...',
    'home.zone.realtimeStatus': 'Realtime Device Status',
    'home.zone.dataControl': 'Data Control Station',
    'home.zone.quickActions': 'Quick Actions',
    'home.zone.todaySnapshot': "Today's Snapshot",
    'home.zone.middlemanHub': 'Middleman Sync Hub',
    'home.device.noActive': 'No active device',
    'home.device.connectNew': 'Discover & connect a new device',
    'home.device.macId': 'MAC/ID',
    'home.live': 'LIVE',
    'home.idle': 'IDLE',
    'home.tag.medicalSensor': 'MEDICAL SENSOR',
    'home.tag.battery': 'BATTERY',
    'home.tag.liveStream': 'LIVE STREAM',
    'home.tag.idle': 'IDLE',
    'home.sync.unsyncedRecords': 'Unsynced records',
    'home.sync.cloudSynced': 'Cloud synced',
    'home.sync.pending': 'Waiting network / pending upload',
    'home.sync.error': 'Backend connection error',
    'home.sync.now': 'Sync Now',
    'home.sync.syncing': 'SYNCING...',
    'home.sync.notConfiguredTitle': 'Sync not configured',
    'home.sync.notConfiguredMessage': 'Set EXPO_PUBLIC_SYNC_ENDPOINT before syncing.',
    'home.sync.localQueue': 'Local Queue',
    'home.sync.networkStatus': 'Network Status',
    'home.sync.forceSync': 'Force Sync',
    'home.sync.networkOnline': 'Online',
    'home.sync.networkOffline': 'Offline',
    'home.sync.networkUnknown': 'Unknown',
    'home.section.healthScore': 'Health Score',
    'home.overall.title': 'Overall Wellness',
    'home.overall.subtitle': 'Based on your data, we think your health status is above average.',
    'home.overall.excellent': 'Excellent',
    'home.overall.trendingUp': 'Trending up (+2%)',
    'home.quick.bodyFat': 'BODY FAT',
    'home.quick.vo2max': 'VO2 MAX',
    'home.section.smartMetrics': 'Smart Health Metrics',
    'home.section.todayMetrics': "Today's Metrics",
    'home.seeAll': 'See All',
    'home.metric.heartRate': 'Heart Rate',
    'home.metric.bloodPressure': 'Blood Pressure',
    'home.metric.spo2': 'SpO2',
    'home.metric.temperature': 'Temperature',
    'home.metric.normal': 'NORMAL',
    'home.metric.updated': 'Updated',
    'home.metric.noData': 'No data',
    'home.metric.agoSuffix': 'ago',
    'home.metric.fromSource': 'from',
    'home.metric.justNow': 'Just now',
    'home.metric.minutesAgo': 'min ago',
    'home.metric.hoursAgo': 'hr ago',
    'home.metric.ago': 'ago',
    'home.metric.source.ble': 'BLE',
    'home.metric.source.healthkit': 'HealthKit',
    'home.metric.source.healthconnect': 'Health Connect',
    'home.metric.source.manual': 'Manual',
    'home.metric.source.unknown': 'Unknown',
    'home.metric.bloodPressure.sysDia': '{sys}/{dia} mmHg',
    'home.metric.status.normal': 'Normal',
    'home.metric.status.elevated': 'Elevated',
    'home.metric.status.high': 'High',
    'home.metric.status.low': 'Low',
    'home.metric.status.critical': 'Critical',
    'home.status.systemOk': 'System operating normally',
    'home.status.systemDegraded': 'Network or permission issue',
    'home.status.systemOffline': 'Fully offline',
    'home.status.systemPermissions': 'OS permissions lost',
    'home.noDevice.hint': 'System is silently running in the background to monitor your health',
    'home.noDevice.action': 'Connect a BLE device for real-time data',
    'home.quick.addDeviceManual': 'Add device manually',
    'home.quick.detailReport': 'View detailed report',
    'home.quick.connectionHistory': 'Connection history',
    'home.pipeline.title': 'Boracle Data Pipeline',
    'home.pipeline.subtitle': 'System data synchronization status',
    'home.pipeline.collect': 'Data Collection',
    'home.pipeline.process': 'Data Processing',
    'home.pipeline.store': 'Data Storage',
    'home.pipeline.lastSync': 'LAST SYNC',
    'home.pipeline.justNow': 'JUST NOW',
    'home.pipeline.fewSecAgo': 'A FEW SEC AGO',
    'home.pipeline.syncNowWithCount': 'SYNC NOW',
    'home.pipeline.stages.collecting': 'Collection',
    'home.pipeline.stages.collectingSub': 'BLE · HealthKit',
    'home.pipeline.stages.queued': 'Queued',
    'home.pipeline.stages.queuedSub': 'SQLite buffer',
    'home.pipeline.stages.syncing': 'Syncing',
    'home.pipeline.stages.syncingSub': 'Uploading...',
    'home.pipeline.stages.synced': 'Synced',
    'home.pipeline.stages.syncedSub': 'Backend confirmed',
    'home.pipeline.stages.error': 'Error',
    'home.pipeline.stages.errorSub': 'Sync failed',
    'home.pipeline.stages.idle': 'Idle',
    'home.pipeline.stages.idleSub': 'No data',
    'home.pipeline.noDataYet': 'No data yet',
    'home.pipeline.offline': 'Offline',
    'home.pipeline.records': 'records',
    'home.pipeline.ms': 'ms',
    'home.pipeline.syncNow': 'SYNC NOW',
    'home.pipeline.syncing': 'Syncing...',
    'home.metricCard.addMetric': 'Add Metric',
    'home.metricCard.moreMetrics': 'More Metrics',
    'home.metric.steps': 'Steps',
    'home.metric.calories': 'Calories',
    'home.metric.hrv': 'HRV',
    'home.metric.respiratoryRate': 'Respiratory Rate',
    'home.metric.stepsUnit': 'steps',
    'home.metric.caloriesUnit': 'kcal',
    'home.metric.hrvUnit': 'ms',
    'home.metric.respiratoryRateUnit': 'breaths/min',
    'home.metric.bloodPressure.sys': 'Systolic BP',
    'home.metric.bloodPressure.dia': 'Diastolic BP',
    'home.metric.spo2.level': 'Oxygen Level',
    'home.metric.temperatureUnit': 'Temperature',
    'home.suggestion.title': "Today's Suggestions",
    'home.suggestion.walkMore': 'Walk {steps} more steps to reach your goal!',
    'home.suggestion.hydrate': 'Stay hydrated to maintain stable SpO2 levels.',
    'home.suggestion.relax': 'Heart rate is slightly elevated. Take a moment to relax.',
    'home.suggestion.sleepWell': 'Getting enough sleep helps improve HRV significantly.',
    'home.metricSelector.title': 'Customize Metrics',
    'home.metricSelector.subtitle': 'Select health metrics to display on your home screen',
    'home.metricSelector.add': 'Add',
    'home.metricSelector.remove': 'Remove',
    'home.metricSelector.done': 'Done',
    'home.activity.title': "Today's Activity",
    'home.activity.today': 'Today',
    'home.activity.steps': 'Steps',
    'home.activity.calories': 'Calories',
    'home.activity.activeMin': 'Active Min',
    'home.activity.goal': 'Goal',
    'home.goal.title': 'Daily Goals',
    'home.goal.steps': 'Steps',
    'home.goal.calories': 'Calories (kcal)',
    'home.goal.activeMin': 'Active Minutes',
    'home.goal.save': 'Save Goals',
    'home.goal.cancel': 'Cancel',
    'home.goal.dailySteps': 'Daily steps goal',
    'home.goal.dailyCalories': 'Daily calories goal',
    'home.goal.edit': 'Edit',
    'home.goal.setGoal': 'Set Goal',
    'home.goal.notSet': 'Not set',
    'home.notification.alert': 'Health Alert',
    'home.notification.heartRateHigh': 'Abnormally high heart rate ({bpm} BPM)',
    'home.notification.heartRateLow': 'Abnormally low heart rate ({bpm} BPM)',
    'home.notification.spo2Low': 'Low blood oxygen level ({value}%)',
    'home.notification.temperatureHigh': 'Elevated body temperature ({value}°C)',
    'home.notification.temperatureLow': 'Low body temperature ({value}°C)',
    'home.notification.stepsGoal': 'You reached {value} steps! Goal completed.',
    'home.notification.caloriesGoal': 'You burned {value} kcal! Goal completed.',
    'home.notification.dismiss': 'Dismiss',
    'home.notification.view': 'View',
    'vitals.title': 'Vitals',
    'vitals.subtitle': 'Live biometric data from your devices',
    'vitals.lastSynced': 'Last synced',
    'vitals.minutesAgo': 'min ago',
    'vitals.hoursAgo': 'hr ago',
    'vitals.daysAgo': 'days ago',
    'vitals.metric.heartRate': 'Heart rate',
    'vitals.metric.steps': 'Steps',
    'vitals.metric.bloodPressure': 'Blood pressure',
    'vitals.metric.spo2': 'SpO2',
    'vitals.metric.temperature': 'Temperature',
    'vitals.metric.energy': 'Energy',
    'vitals.metric.heartRateLong': 'Heart rate',
    'vitals.metric.stepsLong': 'Steps',
    'vitals.metric.bloodPressureLong': 'Blood pressure',
    'vitals.metric.spo2Long': 'SpO2',
    'vitals.metric.temperatureLong': 'Temperature',
    'vitals.metric.energyLong': 'Active energy',
    'vitals.range.1d': '1D',
    'vitals.range.1w': '1W',
    'vitals.range.1m': '1M',
    'vitals.range.6m': '6M',
    'vitals.range.1y': '1Y',
    'vitals.range.all': 'ALL',
    'vitals.highest': 'Highest',
    'vitals.lowest': 'Lowest',
    'vitals.trend': 'Trend',
    'vitals.timeline': 'Timeline',
    'vitals.liveUpdates': 'Live updates',
    'vitals.noData': 'No data yet',
    'vitals.source': 'Source',
    'vitals.unit.bpm': 'BPM',
    'vitals.unit.mmHg': 'mmHg',
    'vitals.unit.percent': '%',
    'vitals.unit.celsius': '°C',
    'vitals.unit.fahrenheit': '°F',
    'vitals.unit.kcal': 'kcal',
    'vitals.unit.steps': 'steps',
    'vitals.unit.km': 'km',
    'vitals.unit.m': 'm',
    'vitals.unit.count': 'count',
    'health.title': 'HealthKit',
    'health.subtitle': 'Track and read health data from Apple Health.',
    'health.expoGo.title': 'HealthKit is not available in Expo Go',
    'health.expoGo.subtitle': 'This screen needs the HealthKit native module, so it only runs in a Development Build (dev client / EAS).',
    'health.expoGo.devBuild': 'Run a development build',
    'health.expoGo.openBle': 'Go to BLE',
    'health.iosOnly.title': 'HealthKit is iOS only',
    'health.iosOnly.subtitle': 'Open this screen on an iPhone device or an iOS simulator with HealthKit support.',
    'health.loading': 'Loading HealthKit...',
    'health.error.title': 'Failed to load HealthKit data',
    'health.error.subtitle': 'Check Health permissions or restart the dev build.',
    'health.permission.title': 'Health permissions',
    'health.permission.subtitle': 'The app will request read access to supported metrics.',
    'health.permission.authorized': 'Authorized',
    'health.permission.denied': 'Denied',
    'health.permission.pending': 'Pending authorization',
    'health.refresh': 'Refresh',
    'health.lastUpdated': 'Last updated',
    'health.noSamples': 'No samples yet',
    'health.chart.title': 'Recent heart rate chart',
    'health.chart.subtitle': 'Data refreshes automatically when HealthKit receives new samples.',
    'health.summary.title': 'Metric summary',
    'health.summary.subtitle': 'Metrics synced from Apple Health on this device.',
    'health.metric.heartRate': 'Heart rate',
    'health.metric.hrv': 'HRV SDNN',
    'health.metric.steps': 'Steps',
    'health.metric.activeEnergy': 'Active energy',
    'health.metric.distance': 'Distance walked/run',
    'health.metric.flightsClimbed': 'Flights climbed',
    'health.metric.respiratoryRate': 'Respiratory rate',
    'health.metric.oxygenSaturation': 'SpO2',
    'health.metric.noData': 'No data',
    'health.quick.goBle': 'Open BLE',
    'health.quick.goHome': 'Back to Home',
    'profile.settings': 'Display',
    'profile.language': 'Language',
    'profile.theme': 'Theme',
    'profile.theme.system': 'System',
    'profile.theme.light': 'Light',
    'profile.theme.dark': 'Dark',
    'profile.language.vi': 'Vietnamese',
    'profile.language.en': 'English',
    'profile.title.profileInfo': 'Profile info',
    'profile.title.overview': 'Overview',
    'profile.title.actions': 'Profile actions',
    'profile.title.connectedDevices': 'Connected devices (local)',
    'profile.title.privacy': 'Privacy & local data',
    'profile.emptyDevices': 'No local devices found yet.',
    'profile.exportSummary': 'Export local summary',
    'profile.deleteLocalData': 'Delete local health data',
    'profile.localDataHint': 'All health payloads are stored on-device before sync.',
    'profile.syncNow': 'Sync now',
    'profile.syncing': 'Syncing...',
    'profile.logout': 'Log out',
    'profile.confirmLogoutTitle': 'Log out',
    'profile.confirmLogoutMessage': 'Are you sure you want to log out?',
    'common.cancel': 'Cancel',
    'common.save': 'Save',
    'auth.or': 'OR',
    'auth.serverConfig': 'Server config',
    'auth.serverConfigTitle': 'Server Configuration',
    'auth.error.emailRequired': 'Email is required',
    'auth.error.emailInvalid': 'Please enter a valid email address',
    'auth.error.passwordRequired': 'Password is required',
    'auth.error.loginFailed': 'Sign in failed. Please try again.',
    'auth.error.googleFailed': 'Google Sign-In Failed',
    'auth.success.ok': 'OK',
    'auth.signin.title': 'SIGN IN',
    'auth.signin.welcome': 'WELCOME',
    'auth.signin.subtitle': 'Nice to see you again. Sign in to start exploring.',
    'auth.signin.emailLabel': 'Email',
    'auth.signin.emailPlaceholder': 'Enter your email',
    'auth.signin.passwordLabel': 'Password',
    'auth.signin.passwordPlaceholder': 'Enter your password',
    'auth.signin.rememberMe': 'Remember me',
    'auth.signin.forgotPassword': 'Forgot Password?',
    'auth.signin.button': 'SIGN IN',
    'auth.signin.noAccount': "Don't have an account?",
    'auth.signin.signUp': 'Sign Up',
    'auth.signup.title': 'CREATE ACCOUNT',
    'auth.signup.welcome': "LET'S START!",
    'auth.signup.fullName': 'Full Name',
    'auth.signup.fullNamePlaceholder': 'Enter your name',
    'auth.signup.emailPlaceholder': 'Enter your email',
    'auth.signup.phone': 'Phone Number',
    'auth.signup.phonePlaceholder': 'Enter your phone number',
    'auth.signup.passwordPlaceholder': 'Min. 8 characters',
    'auth.signup.confirmPassword': 'Confirm Password',
    'auth.signup.confirmPlaceholder': 'Confirm your password',
    'auth.signup.button': 'SIGN UP',
    'auth.signup.or': 'or sign up with',
    'auth.signup.hasAccount': 'Already have an account?',
    'auth.signup.signIn': 'Sign In',
    'auth.error.nameRequired': 'Full name is required',
    'auth.error.nameTooShort': 'Name must be at least 2 characters',
    'auth.error.phoneRequired': 'Phone number is required',
    'auth.error.phoneInvalid': 'Please enter a valid phone number (10-11 digits)',
    'auth.error.passwordWeak': 'Password must be 8+ chars, include upper, lower, number, and special char',
    'auth.error.confirmRequired': 'Please confirm your password',
    'auth.error.passwordMismatch': 'Passwords do not match',
    'auth.error.signupFailed': 'Sign Up failed. Please try again.',
    'auth.success.otpSentTitle': 'Success',
    'auth.success.otpSentMessage': 'OTP sent to your email. Please verify to continue.',
    'auth.success.continue': 'Continue',
    'auth.success.googleDone': 'Signed up with Google successfully!',
    'auth.consent.heroTitle': 'Your privacy matters',
    'auth.consent.heroSub': 'Review and accept the terms below to create your account.\nRequired items must be accepted to continue.',
    'auth.consent.requiredLabel': 'required',
    'auth.consent.terms.title': 'Terms of Service',
    'auth.consent.terms.desc': 'You agree to our rules and guidelines for using Boracle.',
    'auth.consent.terms.link': 'Read terms',
    'auth.consent.privacy.title': 'Privacy Policy',
    'auth.consent.privacy.desc': 'How we collect, store, and protect your personal data.',
    'auth.consent.privacy.link': 'Read policy',
    'auth.consent.research.title': 'Medical Research',
    'auth.consent.research.desc': 'Share anonymized health data to help advance medical science. You can opt out anytime.',
    'auth.consent.badge.required': 'Required',
    'auth.consent.badge.optional': 'Optional',
    'auth.consent.agreeBtn': 'Agree & Create Account',
    'auth.consent.agreeBtnPending': 'Accept required items to continue',
    'auth.consent.footnote': "You can review and manage these settings anytime in the app's Privacy settings.",
    'onboarding.slide1.eyebrow': '🏥 Health Hub',
    'onboarding.slide1.title': 'Track Every Heartbeat',
    'onboarding.slide1.body': 'Connect your wearable devices and integrate Apple Health or Google Health Connect. All your vital signs flow seamlessly into one beautiful dashboard.',
    'onboarding.slide2.eyebrow': '⚡ Real-Time Sync',
    'onboarding.slide2.title': 'Live Data Anywhere',
    'onboarding.slide2.body': 'Watch your heart rate, oxygen levels, and activity metrics update instantly. Your health data is always at your fingertips, wherever you go.',
    'onboarding.slide3.eyebrow': '🔒 Privacy First',
    'onboarding.slide3.title': 'Your Data, Your Control',
    'onboarding.slide3.body': 'Every setting is in your hands. Manage permissions, control sync preferences, and keep your health information secure and completely private.',
    'onboarding.skip': 'Skip',
    'onboarding.next': 'Next',
    'onboarding.getStarted': 'Get Started',
    'onboarding.hasAccount': 'I already have an account',
    'auth.verifyOtp.headerTitle': 'VERIFY EMAIL',
    'auth.verifyOtp.welcome': 'CONFIRM YOUR EMAIL',
    'auth.verifyOtp.description': "We've sent a 6-digit verification code to:",
    'auth.verifyOtp.otpLabel': 'Enter OTP Code',
    'auth.verifyOtp.button': 'VERIFY EMAIL',
    'auth.verifyOtp.didntReceive': "Didn't receive the code?",
    'auth.verifyOtp.resendButton': 'Resend OTP',
    'auth.verifyOtp.sending': 'Sending...',
    'auth.verifyOtp.resendCountdown': 'Resend OTP in {n}s',
    'auth.verifyOtp.editEmail': 'Wrong email? Go back to edit',
    'auth.verifyOtp.error.invalidOtp': 'Please enter a valid 6-digit OTP',
    'auth.verifyOtp.error.verifyFailed': 'Failed to verify OTP. Please try again.',
    'auth.verifyOtp.error.resendFailed': 'Failed to resend OTP. Please try again.',
    'auth.verifyOtp.success.resendTitle': 'Success',
    'auth.verifyOtp.success.resendExpiry': 'OTP expires in {n} minutes.',
    'auth.verifyOtp.alert.verifyFailedTitle': 'Verification Failed',
    'auth.verifyOtp.alert.resendFailedTitle': 'Resend Failed',
    'auth.forgotPassword.title': 'Forgot Password?',
    'auth.forgotPassword.subtitleEmail': 'Enter your account email and we will send a reset OTP.',
    'auth.forgotPassword.subtitleReset': 'Enter the OTP and choose a new password.',
    'auth.forgotPassword.subtitleResetWithExpiry': 'Enter the OTP sent within {n} minutes and choose a new password.',
    'auth.forgotPassword.emailLabel': 'Email',
    'auth.forgotPassword.emailPlaceholder': 'Enter your email',
    'auth.forgotPassword.otpLabel': 'OTP Code',
    'auth.forgotPassword.otpPlaceholder': '6-digit OTP',
    'auth.forgotPassword.newPasswordLabel': 'New Password',
    'auth.forgotPassword.newPasswordPlaceholder': 'Enter new password',
    'auth.forgotPassword.confirmPasswordLabel': 'Confirm Password',
    'auth.forgotPassword.confirmPasswordPlaceholder': 'Confirm new password',
    'auth.forgotPassword.sendOtpButton': 'SEND OTP',
    'auth.forgotPassword.resetButton': 'RESET PASSWORD',
    'auth.forgotPassword.resendOtp': 'Resend OTP',
    'auth.forgotPassword.backToSignIn': 'Back to Sign In',
    'auth.forgotPassword.error.invalidEmail': 'Please enter a valid email address.',
    'auth.forgotPassword.error.invalidOtp': 'OTP must be 6 digits.',
    'auth.forgotPassword.error.weakPassword': 'Password must be 8+ chars, include upper, lower, number, and special char.',
    'auth.forgotPassword.error.passwordMismatch': 'Passwords do not match.',
    'auth.forgotPassword.error.sendOtpFailed': 'Unable to request reset OTP.',
    'auth.forgotPassword.error.resetFailed': 'Unable to reset password.',
    'auth.forgotPassword.success.otpSentTitle': 'Check your email',
    'auth.forgotPassword.success.otpSentMessage': 'OTP sent for password reset.',
    'auth.forgotPassword.success.resetTitle': 'Password reset',
    'auth.forgotPassword.success.resetMessage': 'Password reset successful.',
    'auth.forgotPassword.success.signIn': 'Sign in',
  },
};

type AppPreferencesContextValue = {
  language: AppLanguage;
  setLanguage: (language: AppLanguage) => Promise<void>;
  themeMode: AppThemeMode;
  setThemeMode: (mode: AppThemeMode) => Promise<void>;
  resolvedColorScheme: NonNullable<ColorSchemeName>;
  t: (key: AppTranslationKey) => string;
};

const defaultContext: AppPreferencesContextValue = {
  language: 'vi',
  setLanguage: async () => {},
  themeMode: 'system',
  setThemeMode: async () => {},
  resolvedColorScheme: 'light',
  t: (key) => MESSAGES.vi[key] ?? key,
};

const AppPreferencesContext = createContext<AppPreferencesContextValue>(defaultContext);

export function AppPreferencesProvider({ children }: PropsWithChildren) {
  const nativeColorScheme = useNativeColorScheme() ?? 'light';
  const [language, setLanguageState] = useState<AppLanguage>(getDeviceLanguage);
  const [themeMode, setThemeModeState] = useState<AppThemeMode>('system');

  useEffect(() => {
    let cancelled = false;
    const loadPreferences = async () => {
      const [savedLanguage, savedThemeMode] = await Promise.all([
        getLanguagePreference(),
        getThemeModePreference(),
      ]);
      if (cancelled) return;
      setLanguageState(savedLanguage);
      setThemeModeState(savedThemeMode);
    };

    loadPreferences().catch(() => {});

    return () => {
      cancelled = true;
    };
  }, []);

  const setLanguage = useCallback(async (nextLanguage: AppLanguage) => {
    setLanguageState(nextLanguage);
    await setLanguagePreference(nextLanguage);
  }, []);

  const setThemeMode = useCallback(async (nextMode: AppThemeMode) => {
    setThemeModeState(nextMode);
    await setThemeModePreference(nextMode);
  }, []);

  const resolvedColorScheme: NonNullable<ColorSchemeName> =
    themeMode === 'system' ? nativeColorScheme : themeMode;

  const t = useCallback(
    (key: AppTranslationKey) => MESSAGES[language][key] ?? key,
    [language]
  );

  const value = useMemo(
    () => ({
      language,
      setLanguage,
      themeMode,
      setThemeMode,
      resolvedColorScheme,
      t,
    }),
    [language, resolvedColorScheme, setLanguage, setThemeMode, t, themeMode]
  );

  return <AppPreferencesContext.Provider value={value}>{children}</AppPreferencesContext.Provider>;
}

export function useAppPreferences() {
  return useContext(AppPreferencesContext);
}
