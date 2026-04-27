import React, { PropsWithChildren, createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ColorSchemeName, useColorScheme as useNativeColorScheme } from 'react-native';
import {
  AppLanguage,
  AppThemeMode,
  getLanguagePreference,
  getThemeModePreference,
  setLanguagePreference,
  setThemeModePreference,
  getOnboardingCompleted,
  setOnboardingCompleted as persistOnboardingCompleted,
} from './AppPreferencesStore';

type AppTranslationKey =
  | 'tab.home'
  | 'tab.explore'
  | 'tab.vitals'
  | 'tab.ble'
  | 'tab.devices'
  | 'tab.healthkit'
  | 'tab.healthconnect'
  | 'tab.profile'
  | 'home.greeting'
  | 'home.greeting.morning'
  | 'home.greeting.afternoon'
  | 'home.greeting.evening'
  | 'home.userFallback'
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
  | 'home.goal.title'
  | 'home.goal.steps'
  | 'home.goal.calories'
  | 'home.goal.activeMin'
  | 'home.goal.save'
  | 'home.goal.cancel'
  | 'home.goal.dailySteps'
  | 'home.goal.dailyCalories'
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
  | 'common.save';

const MESSAGES: Record<AppLanguage, Record<AppTranslationKey, string>> = {
  vi: {
    'tab.home': 'Trang chủ',
    'tab.explore': 'Vital',
    'tab.vitals': 'Chỉ số',
    'tab.ble': 'BLE',
    'tab.devices': 'Thiết bị',
    'tab.healthkit': 'HealthKit',
    'tab.healthconnect': 'HealthConnect',
    'tab.profile': 'Hồ sơ',
    'home.greeting': 'Xin chào',
    'home.greeting.morning': 'Chào buổi sáng',
    'home.greeting.afternoon': 'Chào buổi chiều',
    'home.greeting.evening': 'Chào buổi tối',
    'home.userFallback': 'Người dùng Boracle',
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
    'home.metric.stepsUnit': 'bước',
    'home.metric.caloriesUnit': 'kcal',
    'home.metric.hrvUnit': 'ms',
    'home.metric.respiratoryRateUnit': 'lần/phút',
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
    'home.goal.title': 'Mục tiêu hàng ngày',
    'home.goal.steps': 'Bước chân',
    'home.goal.calories': 'Năng lượng (kcal)',
    'home.goal.activeMin': 'Phút vận động',
    'home.goal.save': 'Lưu mục tiêu',
    'home.goal.cancel': 'Huỷ',
    'home.goal.dailySteps': 'Mục tiêu bước chân',
    'home.goal.dailyCalories': 'Mục tiêu năng lượng',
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
    'vitals.unit.steps': 'bước',
    'vitals.unit.km': 'km',
    'vitals.unit.m': 'm',
    'vitals.unit.count': 'lần',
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
  },
  en: {
    'tab.home': 'Home',
    'tab.explore': 'Vital',
    'tab.vitals': 'Vitals',
    'tab.ble': 'BLE',
    'tab.devices': 'Devices',
    'tab.healthkit': 'HealthKit',
    'tab.healthconnect': 'HealthConnect',
    'tab.profile': 'Profile',
    'home.greeting': 'Hi',
    'home.greeting.morning': 'Good morning',
    'home.greeting.afternoon': 'Good afternoon',
    'home.greeting.evening': 'Good evening',
    'home.userFallback': 'Boracle User',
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
    'home.metric.respiratoryRateUnit': '/min',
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
    'home.goal.title': 'Daily Goals',
    'home.goal.steps': 'Steps',
    'home.goal.calories': 'Calories (kcal)',
    'home.goal.activeMin': 'Active Minutes',
    'home.goal.save': 'Save Goals',
    'home.goal.cancel': 'Cancel',
    'home.goal.dailySteps': 'Daily steps goal',
    'home.goal.dailyCalories': 'Daily calories goal',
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
  },
};

type AppPreferencesContextValue = {
  language: AppLanguage;
  setLanguage: (language: AppLanguage) => Promise<void>;
  themeMode: AppThemeMode;
  setThemeMode: (mode: AppThemeMode) => Promise<void>;
  resolvedColorScheme: NonNullable<ColorSchemeName>;
  t: (key: AppTranslationKey) => string;
  onboardingCompleted: boolean;
  setOnboardingCompleted: (completed: boolean) => Promise<void>;
};

const defaultContext: AppPreferencesContextValue = {
  language: 'vi',
  setLanguage: async () => {},
  themeMode: 'system',
  setThemeMode: async () => {},
  resolvedColorScheme: 'light',
  t: (key) => MESSAGES.vi[key] ?? key,
  onboardingCompleted: false,
  setOnboardingCompleted: async () => {},
};

const AppPreferencesContext = createContext<AppPreferencesContextValue>(defaultContext);

export function AppPreferencesProvider({ children }: PropsWithChildren) {
  const nativeColorScheme = useNativeColorScheme() ?? 'light';
  const [language, setLanguageState] = useState<AppLanguage>('vi');
  const [themeMode, setThemeModeState] = useState<AppThemeMode>('system');
  const [onboardingCompleted, setOnboardingCompletedState] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const loadPreferences = async () => {
      const [savedLanguage, savedThemeMode, savedOnboarding] = await Promise.all([
        getLanguagePreference(),
        getThemeModePreference(),
        getOnboardingCompleted(),
      ]);
      if (cancelled) return;
      setLanguageState(savedLanguage);
      setThemeModeState(savedThemeMode);
      setOnboardingCompletedState(savedOnboarding);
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

  const setOnboardingCompleted = useCallback(async (completed: boolean) => {
    setOnboardingCompletedState(completed);
    await persistOnboardingCompleted(completed);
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
      onboardingCompleted,
      setOnboardingCompleted,
    }),
    [language, resolvedColorScheme, setLanguage, setThemeMode, t, themeMode, onboardingCompleted, setOnboardingCompleted]
  );

  return <AppPreferencesContext.Provider value={value}>{children}</AppPreferencesContext.Provider>;
}

export function useAppPreferences() {
  return useContext(AppPreferencesContext);
}
