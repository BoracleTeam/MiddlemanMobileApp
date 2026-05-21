/**
 * ReportExportService
 * Export báo cáo sức khỏe ra file PDF
 */

import * as Sharing from 'expo-sharing';
import * as Print from 'expo-print';
import { sqlitePayloadStore } from '@/shared/storage/SqlitePayloadStore';

export type ExportPeriod = '7d' | '14d' | '30d';

const PERIOD_DAYS: Record<ExportPeriod, number> = {
  '7d': 7,
  '14d': 14,
  '30d': 30,
};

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

export class ReportExportService {
  /**
   * Lấy dữ liệu gom nhóm theo giờ của mỗi ngày
   */
  private static async getHourlyAggregatedData(
    metricKey: string,
    days: number
  ): Promise<HourlyRecord[]> {
    const db = sqlitePayloadStore;
    const now = Date.now();
    const periodStart = now - days * 24 * 60 * 60 * 1000;

    // Lấy raw data từ native
    const rows: RawObservation[] = await db.recentByMetric(metricKey, 10000, periodStart);

    if (rows.length === 0) {
      return [];
    }

    // Group by date-hour
    const grouped: Record<string, number[]> = {};

    for (const row of rows) {
      const date = new Date(row.timestamp);
      const dateStr = `${date.getDate().toString().padStart(2, '0')}/${(date.getMonth() + 1).toString().padStart(2, '0')}/${date.getFullYear()}`;
      const hour = date.getHours();
      const key = `${dateStr}_${hour}`;

      if (!grouped[key]) {
        grouped[key] = [];
      }
      grouped[key].push(row.value);
    }

    // Convert to hourly records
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

    // Sort by date and hour
    hourlyData.sort((a, b) => {
      const dateCompare = a.date.localeCompare(b.date);
      if (dateCompare !== 0) return dateCompare;
      return a.hour - b.hour;
    });

    return hourlyData;
  }

  // ============ HTML Template for PDF ============
  private static readonly METRIC_UNITS: Record<string, string> = {
    HEART_RATE: 'bpm',
    BLOOD_PRESSURE: 'mmHg',
    SPO2: '%',
    TEMPERATURE: '°C',
    WEIGHT: 'kg',
    HEIGHT: 'cm',
    BLOOD_GLUCOSE: 'mg/dL',
  };

  private static readonly METRIC_TITLES: Record<string, { vi: string; en: string }> = {
    HEART_RATE: { vi: 'Nhịp Tim', en: 'Heart Rate' },
    BLOOD_PRESSURE: { vi: 'Huyết Áp', en: 'Blood Pressure' },
    SPO2: { vi: 'Nồng Độ Oxy', en: 'SpO2' },
    TEMPERATURE: { vi: 'Nhiệt Độ', en: 'Temperature' },
    WEIGHT: { vi: 'Cân Nặng', en: 'Weight' },
    HEIGHT: { vi: 'Chiều Cao', en: 'Height' },
    BLOOD_GLUCOSE: { vi: 'Đường Huyết', en: 'Blood Glucose' },
  };

  private static generateHTMLReport(data: {
    metricKey: string;
    metricLabel: string;
    period: string;
    days: number;
    records: Array<{ date: string; hour: number; value: number; unit?: string }>;
    avgValue: number;
    minValue: number;
    maxValue: number;
  }): string {
    const unit = this.METRIC_UNITS[data.metricKey] || data.records[0]?.unit || '';
    const title = this.METRIC_TITLES[data.metricKey]?.vi || data.metricLabel;
    const periodLabel = data.period === '7d' ? '7 ngày' : data.period === '14d' ? '2 tuần' : '30 ngày';

    const tableRows = data.records.map(r => {
      const timeBlock = `${r.hour.toString().padStart(2, '0')}:00 - ${r.hour.toString().padStart(2, '0')}:59`;
      return `<tr><td>${r.date}</td><td>${timeBlock}</td><td>${r.value} ${unit}</td><td>-</td></tr>`;
    }).join('');

    return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<title>${title}</title>
<style>
body { font-family: Arial, sans-serif; padding: 20px; color: #333; }
.header { background: #0b4a6f; color: white; padding: 20px; border-radius: 8px; margin-bottom: 20px; }
h1 { margin: 0 0 10px 0; }
.summary { display: flex; gap: 20px; margin-bottom: 20px; }
.card { background: #f5f5f5; padding: 15px; border-radius: 8px; text-align: center; flex: 1; }
.card-label { font-size: 12px; color: #666; }
.card-value { font-size: 24px; font-weight: bold; color: #0b4a6f; }
table { width: 100%; border-collapse: collapse; }
th { background: #0b4a6f; color: white; padding: 10px; text-align: left; }
td { padding: 8px 10px; border-bottom: 1px solid #ddd; }
tr:nth-child(even) { background: #f9f9f9; }
</style>
</head>
<body>
<div class="header">
  <h1>Báo Cáo ${title}</h1>
  <div>Ngày: ${new Date().toLocaleDateString('vi-VN')} | ${periodLabel}</div>
</div>
<div class="summary">
  <div class="card"><div class="card-label">TRUNG BÌNH</div><div class="card-value">${data.avgValue} ${unit}</div></div>
  <div class="card"><div class="card-label">CAO NHẤT</div><div class="card-value">${data.maxValue} ${unit}</div></div>
  <div class="card"><div class="card-label">THẤP NHẤT</div><div class="card-value">${data.minValue} ${unit}</div></div>
  <div class="card"><div class="card-label">SỐ LẦN ĐO</div><div class="card-value">${data.records.length}</div></div>
</div>
<h2>Chi Tiết Đo Lường</h2>
<table>
  <thead><tr><th>Ngày</th><th>Thời Gian</th><th>Giá Trị</th><th>Ghi Chú</th></tr></thead>
  <tbody>${tableRows}</tbody>
</table>
</body>
</html>`;
  }

  /**
   * Export báo cáo PDF với data gom nhóm theo giờ
   */
  static async exportPDF(
    metricKey: string,
    period: ExportPeriod,
    metricLabel: string,
    language: 'vi' | 'en' = 'vi'
  ): Promise<void> {
    const days = PERIOD_DAYS[period];
    const hourlyData = await this.getHourlyAggregatedData(metricKey, days);

    if (hourlyData.length === 0) {
      throw new Error('No data available for export');
    }

    // Calculate summary stats
    let sum = 0;
    let min = Infinity;
    let max = -Infinity;
    const records: Array<{ date: string; hour: number; value: number }> = [];

    for (const row of hourlyData) {
      sum += row.avg * row.count;
      if (row.min < min) min = row.min;
      if (row.max > max) max = row.max;
      records.push({ date: row.date, hour: row.hour, value: row.avg });
    }

    const totalCount = hourlyData.reduce((acc, r) => acc + r.count, 0);
    const avgValue = totalCount > 0 ? (sum / totalCount).toFixed(1) : '0';

    // Generate HTML
    const html = this.generateHTMLReport({
      metricKey,
      metricLabel,
      period,
      days,
      records,
      avgValue: parseFloat(avgValue),
      minValue: min === Infinity ? 0 : min,
      maxValue: max === -Infinity ? 0 : max,
    });

    // Generate PDF
    const { uri } = await Print.printToFileAsync({
      html,
      base64: false,
    });

    // Share the PDF file directly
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
