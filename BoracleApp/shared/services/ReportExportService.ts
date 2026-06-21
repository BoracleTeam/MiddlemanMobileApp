/**
 * ReportExportService
 * Export báo cáo sức khỏe ra file PDF
 */

import * as Sharing from 'expo-sharing';
import * as Print from 'expo-print';
import * as FileSystem from 'expo-file-system';
import { Image } from 'react-native';
import { sqlitePayloadStore } from '@/shared/storage/SqlitePayloadStore';
import { getCurrentUserProfile } from '@/shared/storage/UserProfileStore';

export type ExportPeriod = '7d' | '14d' | '30d';

const PERIOD_DAYS: Record<ExportPeriod, number> = {
  '7d': 7,
  '14d': 14,
  '30d': 30,
};

// Vitals: group by hour, hiển thị min~max
const HOURLY_METRICS = new Set([
  'HEART_RATE', 'RESTING_HEART_RATE', 'WALKING_HEART_RATE_AVERAGE',
  'BLOOD_PRESSURE', 'BLOOD_PRESSURE_SYSTOLIC', 'BLOOD_PRESSURE_DIASTOLIC',
  'SPO2', 'TEMPERATURE', 'RESPIRATION_RATE',
  'HEART_RATE_VARIABILITY_SDNN', 'BLOOD_GLUCOSE',
]);

// Hoạt động: group by day, hiển thị tổng cộng
const ACTIVITY_METRICS = new Set([
  'STEP_COUNT', 'DISTANCE_WALKING_RUNNING', 'DISTANCE_CYCLING',
  'FLIGHTS_CLIMBED', 'EXERCISE_TIME', 'ACTIVE_ENERGY_BURNED', 'BASAL_ENERGY_BURNED',
  'CYCLING_POWER',
]);

// Còn lại (WEIGHT, HEIGHT, BMI, ...): group by day, hiển thị avg

type GroupingMode = 'hourly' | 'daily-sum' | 'daily-avg';

interface RawObservation {
  timestamp: number;
  value: number;
  unit?: string;
  device_id?: string;
}

interface HourlyRecord {
  date: string;
  hour: number;
  avg: number;
  min: number;
  max: number;
  count: number;
}

interface DailyRecord {
  date: string;
  value: number;
  min: number;
  max: number;
  count: number;
}

export class ReportExportService {
  private static async getHourlyAggregatedData(
    metricKey: string,
    days: number
  ): Promise<HourlyRecord[]> {
    const db = sqlitePayloadStore;
    const now = Date.now();
    const periodStart = now - days * 24 * 60 * 60 * 1000;

    const rows: RawObservation[] = await db.recentByMetric(metricKey, 10000, periodStart);
    if (rows.length === 0) return [];

    const grouped: Record<string, number[]> = {};
    for (const row of rows) {
      const date = new Date(row.timestamp);
      const dateStr = `${date.getDate().toString().padStart(2, '0')}/${(date.getMonth() + 1).toString().padStart(2, '0')}/${date.getFullYear()}`;
      const hour = date.getHours();
      const key = `${dateStr}_${hour}`;
      if (!grouped[key]) grouped[key] = [];
      grouped[key].push(row.value);
    }

    const hourlyData: HourlyRecord[] = [];
    for (const [key, values] of Object.entries(grouped)) {
      const [dateStr, hourStr] = key.split('_');
      hourlyData.push({
        date: dateStr,
        hour: parseInt(hourStr, 10),
        avg: Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10,
        min: Math.min(...values),
        max: Math.max(...values),
        count: values.length,
      });
    }

    hourlyData.sort((a, b) => {
      const dc = a.date.localeCompare(b.date);
      return dc !== 0 ? dc : a.hour - b.hour;
    });
    return hourlyData;
  }

  private static async getDailyAggregatedData(
    metricKey: string,
    days: number,
    mode: 'daily-sum' | 'daily-avg'
  ): Promise<DailyRecord[]> {
    const db = sqlitePayloadStore;
    const now = Date.now();
    const periodStart = now - days * 24 * 60 * 60 * 1000;

    const rows: RawObservation[] = await db.recentByMetric(metricKey, 10000, periodStart);
    if (rows.length === 0) return [];

    const grouped: Record<string, number[]> = {};
    for (const row of rows) {
      const date = new Date(row.timestamp);
      const dateStr = `${date.getDate().toString().padStart(2, '0')}/${(date.getMonth() + 1).toString().padStart(2, '0')}/${date.getFullYear()}`;
      if (!grouped[dateStr]) grouped[dateStr] = [];
      grouped[dateStr].push(row.value);
    }

    const dailyData: DailyRecord[] = [];
    for (const [dateStr, values] of Object.entries(grouped)) {
      const sum = values.reduce((a, b) => a + b, 0);
      const avg = Math.round((sum / values.length) * 10) / 10;
      dailyData.push({
        date: dateStr,
        value: mode === 'daily-sum' ? Math.round(sum) : avg,
        min: Math.min(...values),
        max: Math.max(...values),
        count: values.length,
      });
    }

    dailyData.sort((a, b) => a.date.localeCompare(b.date));
    return dailyData;
  }

  // ============ HTML Template for PDF ============
  private static readonly METRIC_UNITS: Record<string, string> = {
    HEART_RATE: 'bpm',
    RESTING_HEART_RATE: 'bpm',
    WALKING_HEART_RATE_AVERAGE: 'bpm',
    BLOOD_PRESSURE: 'mmHg',
    BLOOD_PRESSURE_SYSTOLIC: 'mmHg',
    BLOOD_PRESSURE_DIASTOLIC: 'mmHg',
    SPO2: '%',
    TEMPERATURE: '°C',
    RESPIRATION_RATE: 'br/min',
    HEART_RATE_VARIABILITY_SDNN: 'ms',
    BLOOD_GLUCOSE: 'mg/dL',
    WEIGHT: 'kg',
    HEIGHT: 'cm',
    BODY_MASS_INDEX: 'kg/m²',
    LEAN_BODY_MASS: 'kg',
    BODY_FAT_PERCENTAGE: '%',
    STEP_COUNT: 'bước',
    DISTANCE_WALKING_RUNNING: 'km',
    DISTANCE_CYCLING: 'km',
    FLIGHTS_CLIMBED: 'tầng',
    EXERCISE_TIME: 'phút',
    ACTIVE_ENERGY_BURNED: 'kcal',
    BASAL_ENERGY_BURNED: 'kcal',
    CYCLING_POWER: 'W',
  };

  private static readonly METRIC_TITLES: Record<string, { vi: string; en: string }> = {
    HEART_RATE: { vi: 'Nhịp Tim', en: 'Heart Rate' },
    RESTING_HEART_RATE: { vi: 'Nhịp Tim Lúc Nghỉ', en: 'Resting Heart Rate' },
    WALKING_HEART_RATE_AVERAGE: { vi: 'Nhịp Tim Khi Đi Bộ', en: 'Walking Heart Rate' },
    BLOOD_PRESSURE: { vi: 'Huyết Áp', en: 'Blood Pressure' },
    BLOOD_PRESSURE_SYSTOLIC: { vi: 'Huyết Áp Tâm Thu', en: 'Systolic Blood Pressure' },
    BLOOD_PRESSURE_DIASTOLIC: { vi: 'Huyết Áp Tâm Trương', en: 'Diastolic Blood Pressure' },
    SPO2: { vi: 'Nồng Độ Oxy', en: 'SpO2' },
    TEMPERATURE: { vi: 'Nhiệt Độ', en: 'Temperature' },
    RESPIRATION_RATE: { vi: 'Nhịp Thở', en: 'Respiration Rate' },
    HEART_RATE_VARIABILITY_SDNN: { vi: 'Biến Thiên Nhịp Tim', en: 'HRV SDNN' },
    BLOOD_GLUCOSE: { vi: 'Đường Huyết', en: 'Blood Glucose' },
    WEIGHT: { vi: 'Cân Nặng', en: 'Weight' },
    HEIGHT: { vi: 'Chiều Cao', en: 'Height' },
    BODY_MASS_INDEX: { vi: 'Chỉ Số BMI', en: 'BMI' },
    LEAN_BODY_MASS: { vi: 'Khối Lượng Cơ Nạc', en: 'Lean Body Mass' },
    BODY_FAT_PERCENTAGE: { vi: 'Tỷ Lệ Mỡ Cơ Thể', en: 'Body Fat %' },
    STEP_COUNT: { vi: 'Số Bước Chân', en: 'Step Count' },
    DISTANCE_WALKING_RUNNING: { vi: 'Quãng Đường Đi/Chạy', en: 'Walking & Running Distance' },
    DISTANCE_CYCLING: { vi: 'Quãng Đường Đạp Xe', en: 'Cycling Distance' },
    FLIGHTS_CLIMBED: { vi: 'Số Tầng Leo', en: 'Flights Climbed' },
    EXERCISE_TIME: { vi: 'Thời Gian Tập Luyện', en: 'Exercise Time' },
    ACTIVE_ENERGY_BURNED: { vi: 'Năng Lượng Hoạt Động', en: 'Active Calories' },
    BASAL_ENERGY_BURNED: { vi: 'Năng Lượng Cơ Bản', en: 'Basal Calories' },
    CYCLING_POWER: { vi: 'Công Suất Đạp Xe', en: 'Cycling Power' },
  };

  private static async loadLogoBase64(): Promise<string> {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const source = Image.resolveAssetSource(require('../../assets/images/logo.png'));
      if (!source?.uri) return '';
      let uri = source.uri;
      if (!uri.startsWith('file://')) {
        const dest = `${FileSystem.cacheDirectory}boracle_logo_report.png`;
        const dl = await FileSystem.downloadAsync(uri, dest);
        uri = dl.uri;
      }
      const base64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
      return `data:image/png;base64,${base64}`;
    } catch {
      return '';
    }
  }

  private static calcAge(birthDate?: string): number | null {
    if (!birthDate) return null;
    const birth = new Date(birthDate);
    const now = new Date();
    let age = now.getFullYear() - birth.getFullYear();
    const m = now.getMonth() - birth.getMonth();
    if (m < 0 || (m === 0 && now.getDate() < birth.getDate())) age--;
    return age;
  }

  private static genderLabel(gender?: string, lang: 'vi' | 'en' = 'vi'): string {
    if (!gender) return lang === 'vi' ? 'Chưa cập nhật' : 'Not specified';
    const map: Record<string, { vi: string; en: string }> = {
      male: { vi: 'Nam', en: 'Male' },
      female: { vi: 'Nữ', en: 'Female' },
      other: { vi: 'Khác', en: 'Other' },
    };
    return map[gender]?.[lang] ?? gender;
  }

  private static generateHTMLReport(data: {
    metricKey: string;
    metricLabel: string;
    period: string;
    grouping: GroupingMode;
    lang: 'vi' | 'en';
    logoDataUri: string;
    userInfo: { name: string; age: string; gender: string } | null;
    records: Array<{ date: string; timeLabel: string; value: number; min: number; max: number; count: number; unit?: string }>;
    avgValue: number;
    minValue: number;
    maxValue: number;
    totalRecords: number;
  }): string {
    const unit = this.METRIC_UNITS[data.metricKey] || data.records[0]?.unit || '';
    const title = this.METRIC_TITLES[data.metricKey]?.vi || data.metricLabel;
    const periodLabel = data.period === '7d' ? '7 ngày' : data.period === '14d' ? '2 tuần' : '30 ngày';
    const isActivity = data.grouping === 'daily-sum';
    const isVi = data.lang === 'vi';
    const year = new Date().getFullYear();

    const summaryLabel = isActivity ? 'TỔNG TB/NGÀY' : 'TRUNG BÌNH';

    const logoHtml = data.logoDataUri
      ? `<img src="${data.logoDataUri}" style="height:36px;object-fit:contain;" alt="Boracle" />`
      : `<span style="font-size:22px;font-weight:700;letter-spacing:-0.5px;">Boracle</span>`;

    const tableRows = data.records.map(r => {
      let displayValue: string;
      if (isActivity) {
        displayValue = `${r.value} ${unit}`;
      } else {
        displayValue = r.min !== r.max ? `${r.min} ~ ${r.max} ${unit}` : `${r.value} ${unit}`;
      }
      return `<tr><td>${r.date}</td><td>${r.timeLabel}</td><td>${displayValue}</td><td>-</td></tr>`;
    }).join('');

    const userSection = data.userInfo ? `
<div class="user-info">
  <div class="user-info-title">${isVi ? 'Thông Tin Cá Nhân' : 'Personal Information'}</div>
  <div class="user-info-grid">
    <div class="user-info-item"><span class="ui-label">${isVi ? 'Họ tên' : 'Full name'}</span><span class="ui-value">${data.userInfo.name}</span></div>
    <div class="user-info-item"><span class="ui-label">${isVi ? 'Tuổi' : 'Age'}</span><span class="ui-value">${data.userInfo.age}</span></div>
    <div class="user-info-item"><span class="ui-label">${isVi ? 'Giới tính' : 'Gender'}</span><span class="ui-value">${data.userInfo.gender}</span></div>
  </div>
</div>` : '';

    return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<title>${title}</title>
<style>
* { margin: 0; padding: 0; box-sizing: border-box; }
body { font-family: Arial, sans-serif; background: #f8fafc; color: #1e293b; }
.page { max-width: 800px; margin: 0 auto; background: #fff; }
.header { background: linear-gradient(135deg, #0b4a6f 0%, #1565a8 100%); color: white; padding: 24px 32px; }
.header-top { display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; }
.header-badge { background: rgba(255,255,255,0.2); padding: 4px 12px; border-radius: 20px; font-size: 12px; font-weight: 500; }
.header h1 { font-size: 24px; font-weight: 700; margin-bottom: 6px; }
.header-meta { font-size: 13px; opacity: 0.85; }
.user-info { background: #f0f7ff; border: 1px solid #bfdbfe; padding: 14px 24px; }
.user-info-title { font-size: 11px; font-weight: 700; color: #0b4a6f; text-transform: uppercase; letter-spacing: 0.6px; margin-bottom: 10px; }
.user-info-grid { display: flex; gap: 40px; flex-wrap: wrap; }
.user-info-item { display: flex; flex-direction: column; gap: 2px; }
.ui-label { font-size: 11px; color: #64748b; text-transform: uppercase; letter-spacing: 0.4px; }
.ui-value { font-size: 15px; font-weight: 600; color: #1e293b; }
.summary { display: flex; gap: 0; background: #f8fafc; border-bottom: 1px solid #e2e8f0; }
.card { padding: 16px 20px; flex: 1; border-right: 1px solid #e2e8f0; }
.card:last-child { border-right: none; }
.card-label { font-size: 11px; color: #64748b; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 4px; }
.card-value { font-size: 22px; font-weight: 700; color: #0b4a6f; }
.content { padding: 24px 32px; }
h2 { font-size: 16px; font-weight: 600; color: #1e293b; margin-bottom: 14px; padding-left: 10px; border-left: 3px solid #0b4a6f; }
table { width: 100%; border-collapse: collapse; font-size: 13px; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden; }
thead { background: linear-gradient(135deg, #0b4a6f 0%, #1565a8 100%); }
th { color: white; padding: 10px 14px; text-align: left; font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.4px; }
td { padding: 10px 14px; border-bottom: 1px solid #e2e8f0; }
tr:last-child td { border-bottom: none; }
tbody tr:nth-child(even) { background: #f8fafc; }
.footer { background: #f1f5f9; border-top: 1px solid #e2e8f0; padding: 14px 32px; display: flex; justify-content: space-between; align-items: center; }
.footer-left { display: flex; align-items: center; gap: 12px; }
.footer-logo { font-size: 14px; font-weight: 700; color: #0b4a6f; }
.footer-copy { font-size: 11px; color: #94a3b8; }
.footer-right { font-size: 11px; color: #94a3b8; text-align: right; }
</style>
</head>
<body>
<div class="page">
  <div class="header">
    <div class="header-top">
      ${logoHtml}
      <span class="header-badge">${isVi ? 'Báo Cáo Sức Khỏe' : 'Health Report'}</span>
    </div>
    <h1>${isVi ? 'Báo Cáo' : 'Report'}: ${title}</h1>
    <div class="header-meta">${isVi ? 'Ngày xuất' : 'Generated'}: ${new Date().toLocaleDateString('vi-VN')} &nbsp;|&nbsp; ${isVi ? 'Khoảng thời gian' : 'Period'}: ${periodLabel}</div>
  </div>
  ${userSection}
  <div class="summary">
    <div class="card"><div class="card-label">${summaryLabel}</div><div class="card-value">${data.avgValue} ${unit}</div></div>
    <div class="card"><div class="card-label">${isVi ? 'Cao Nhất' : 'Max'}</div><div class="card-value">${data.maxValue} ${unit}</div></div>
    <div class="card"><div class="card-label">${isVi ? 'Thấp Nhất' : 'Min'}</div><div class="card-value">${data.minValue} ${unit}</div></div>
    <div class="card"><div class="card-label">${isVi ? 'Số Lần Đo' : 'Records'}</div><div class="card-value">${data.totalRecords}</div></div>
  </div>
  <div class="content">
    <h2>${isVi ? 'Chi Tiết Đo Lường' : 'Measurement Details'}</h2>
    <table>
      <thead><tr><th>${isVi ? 'Ngày' : 'Date'}</th><th>${isVi ? 'Thời Gian' : 'Time'}</th><th>${isVi ? 'Giá Trị' : 'Value'}</th><th>${isVi ? 'Ghi Chú' : 'Note'}</th></tr></thead>
      <tbody>${tableRows}</tbody>
    </table>
  </div>
  <div class="footer">
    <div class="footer-left">
      <span class="footer-logo">Boracle</span>
      <span class="footer-copy">&copy; ${year} Boracle. ${isVi ? 'Bảo lưu mọi quyền.' : 'All rights reserved.'}</span>
    </div>
    <div class="footer-right">
      ${isVi ? 'Báo cáo được tạo tự động bởi ứng dụng Boracle' : 'Report auto-generated by Boracle app'}
    </div>
  </div>
</div>
</body>
</html>`;
  }

  static async exportPDF(
    metricKey: string,
    period: ExportPeriod,
    metricLabel: string,
    language: 'vi' | 'en' = 'vi'
  ): Promise<void> {
    const days = PERIOD_DAYS[period];

    const grouping: GroupingMode = HOURLY_METRICS.has(metricKey)
      ? 'hourly'
      : ACTIVITY_METRICS.has(metricKey)
        ? 'daily-sum'
        : 'daily-avg';

    let sumForAvg = 0;
    let globalMin = Infinity;
    let globalMax = -Infinity;
    let totalRawCount = 0;
    const records: Array<{ date: string; timeLabel: string; value: number; min: number; max: number; count: number }> = [];

    if (grouping === 'hourly') {
      const hourlyData = await this.getHourlyAggregatedData(metricKey, days);
      if (hourlyData.length === 0) throw new Error('No data available for export');

      for (const row of hourlyData) {
        sumForAvg += row.avg * row.count;
        totalRawCount += row.count;
        if (row.min < globalMin) globalMin = row.min;
        if (row.max > globalMax) globalMax = row.max;
        const timeLabel = `${row.hour.toString().padStart(2, '0')}:00 - ${row.hour.toString().padStart(2, '0')}:59`;
        records.push({ date: row.date, timeLabel, value: row.avg, min: row.min, max: row.max, count: row.count });
      }
    } else {
      const dailyData = await this.getDailyAggregatedData(metricKey, days, grouping);
      if (dailyData.length === 0) throw new Error('No data available for export');

      for (const row of dailyData) {
        sumForAvg += row.value;
        totalRawCount += row.count;
        if (row.min < globalMin) globalMin = row.min;
        if (row.max > globalMax) globalMax = row.max;
        records.push({ date: row.date, timeLabel: 'Cả ngày', value: row.value, min: row.min, max: row.max, count: row.count });
      }
    }

    const avgValue = grouping === 'hourly'
      ? parseFloat((sumForAvg / totalRawCount).toFixed(1))
      : parseFloat((sumForAvg / records.length).toFixed(1));

    const [profile, logoDataUri] = await Promise.all([
      getCurrentUserProfile(),
      this.loadLogoBase64(),
    ]);
    const age = this.calcAge(profile?.birthDate);
    const userInfo = profile ? {
      name: profile.fullName || (language === 'vi' ? 'Chưa cập nhật' : 'Not specified'),
      age: age != null ? `${age} ${language === 'vi' ? 'tuổi' : 'years old'}` : (language === 'vi' ? 'Chưa cập nhật' : 'Not specified'),
      gender: this.genderLabel(profile.gender, language),
    } : null;

    const html = this.generateHTMLReport({
      metricKey,
      metricLabel,
      period,
      grouping,
      lang: language,
      logoDataUri,
      userInfo,
      records,
      avgValue,
      minValue: globalMin === Infinity ? 0 : globalMin,
      maxValue: globalMax === -Infinity ? 0 : globalMax,
      totalRecords: totalRawCount,
    });

    const { uri } = await Print.printToFileAsync({ html, base64: false });

    const isAvailable = await Sharing.isAvailableAsync();
    if (isAvailable) {
      await Sharing.shareAsync(uri, {
        mimeType: 'application/pdf',
        dialogTitle: language === 'vi' ? `Chia sẻ báo cáo ${metricLabel}` : `Share report ${metricLabel}`,
        UTI: 'public.pdf',
      });
    } else {
      throw new Error('Sharing is not available on this device');
    }
  }
}
