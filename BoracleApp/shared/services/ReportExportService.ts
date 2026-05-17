/**
 * ReportExportService
 * Exports health data to HTML/PDF for sharing
 * 
 * Data sources:
 * - 7 days: local_resolved_points (30s data)
 * - 8-14 days: health_analytics HOUR
 * - 15-30 days: health_analytics HOUR
 */

import { expoSqliteService } from '@/services/ExpoSqliteService';
import { Asset } from 'expo-asset';
import * as FileSystem from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';

/**
 * Load logo as base64 for embedding in HTML
 */
async function loadLogoBase64(): Promise<string> {
  try {
    const asset = Asset.fromModule(require('@/assets/images/logo.png'));
    await asset.downloadAsync();
    if (asset.localUri) {
      const base64 = await FileSystem.readAsStringAsync(asset.localUri, {
        encoding: FileSystem.EncodingType.Base64,
      });
      return `data:image/png;base64,${base64}`;
    }
  } catch (e) {
    console.warn('[ReportExport] Could not load logo:', e);
  }
  return '';
}

export type ExportPeriod = '7d' | '14d' | '30d';

export interface ExportRow {
  date: string;      // DD/MM/YYYY
  time: string;      // HH:mm (exact) hoặc "HH:00 - HH:59" (hourly block)
  value: number;     // Giá trị chính (avg hoặc min)
  valueMax?: number; // Giá trị max (nếu là range data từ downsampling)
  isAggregated: boolean; // true = từ downsampling, false = raw data
  tag?: string;
  note?: string;
}

export interface ReportData {
  metricKey: string;
  metricLabel: string;
  unit: string;
  rows: ExportRow[];
  generatedAt: string;
  periodStart: string;
  periodEnd: string;
  totalRecords: number;
  avgValue: number;
  minValue: number;
  maxValue: number;
}

export class ReportExportService {
  
  /**
   * Get report data for specified period
   * - 7 days: all from local_resolved_points
   * - 14 days: 7 days from local_resolved_points + 7 days from health_analytics HOUR
   * - 30 days: 7 days from local_resolved_points + 23 days from health_analytics HOUR
   */
  static async getReportData(
    metricKey: string,
    period: ExportPeriod
  ): Promise<ReportData> {
    await expoSqliteService.init();
    const db = expoSqliteService.getDatabase();
    if (!db) throw new Error('Database not ready');

    const now = Date.now();
    const msPerDay = 24 * 60 * 60 * 1000;
    
    let periodDays: number;
    switch (period) {
      case '7d': periodDays = 7; break;
      case '14d': periodDays = 14; break;
      case '30d': periodDays = 30; break;
    }

    const periodEnd = new Date(now);
    const periodStart = new Date(now - periodDays * msPerDay);

    const rows: ExportRow[] = [];
    let sumValue = 0;
    let countValue = 0;
    let minValue = Infinity;
    let maxValue = -Infinity;

    // Calculate cutoff for local_resolved_points (7 days)
    const localCutoff = new Date(now - 7 * msPerDay).getTime();

    // 1. Query local_resolved_points (last 7 days only) - Raw data 30s
    // Limit to 1000 rows to avoid PDF size limit
    const MAX_LOCAL_ROWS = 1000;
    if (periodStart.getTime() < localCutoff || period === '7d') {
      const localStart = Math.max(periodStart.getTime(), localCutoff);
      
      console.log('[ReportExport] Query local_resolved_points:', {
        metricKey,
        localStart,
        now,
        localCutoff,
        periodStart: periodStart.getTime()
      });
      
      const localRows = await db.getAllAsync<{
        timestamp: number;
        value: number;
        source: string;
        note: string | null;
      }>(
        `SELECT timestamp, value, source, note 
         FROM local_resolved_points 
         WHERE metric_key = ? 
           AND timestamp >= ? 
           AND timestamp < ?
         ORDER BY timestamp ASC
         LIMIT ?`,
        [metricKey, localStart, now, MAX_LOCAL_ROWS]
      );

      console.log('[ReportExport] localRows count:', localRows.length);
      console.log('[ReportExport] Sample localRows:', localRows.slice(0, 3));

      for (const row of localRows) {
        const date = new Date(row.timestamp);
        rows.push({
          date: this.formatDate(date),
          time: this.formatTime(date),
          value: row.value,
          isAggregated: false, // Raw 30s data
          tag: this.getTagFromSource(row.source),
          note: row.note ?? undefined,
        });
        sumValue += row.value;
        countValue++;
        if (row.value < minValue) minValue = row.value;
        if (row.value > maxValue) maxValue = row.value;
      }
    }

    // 2. Query health_analytics HOUR for days beyond 7 days - Downsampled data
    const analyticsStart = periodStart.getTime();
    const analyticsEnd = Math.min(localCutoff, now);

    if (analyticsEnd > analyticsStart && periodDays > 7) {
      const hourRows = await db.getAllAsync<{
        period_start: number;
        avg_value: number;
        min_value: number;
        max_value: number;
        count: number;
      }>(
        `SELECT period_start, avg_value, min_value, max_value, count
         FROM health_analytics
         WHERE metric_key = ?
           AND period_type = 'HOUR'
           AND period_start >= ?
           AND period_start < ?
         ORDER BY period_start ASC
         LIMIT 500`,
        [metricKey, analyticsStart, analyticsEnd]
      );

      for (const row of hourRows) {
        const date = new Date(row.period_start);
        const startHour = date.getHours();
        const endHour = startHour + 1;
        
        // Dữ liệu downsampling: show range [min - max] cho block giờ
        rows.push({
          date: this.formatDate(date),
          time: `${startHour.toString().padStart(2, '0')}:00 - ${endHour.toString().padStart(2, '0')}:00`,
          value: row.min_value, // Giá trị min của block
          valueMax: row.max_value, // Giá trị max của block
          isAggregated: true, // Downsampled data
          tag: this.getTagFromAnalytics(row.min_value, row.max_value),
          note: `TB: ${row.avg_value?.toFixed(1)} | ${row.count} điểm`,
        });
        
        // Update stats với avg
        sumValue += (row.avg_value ?? row.min_value) * (row.count || 1);
        countValue += row.count || 1;
        if (row.min_value < minValue) minValue = row.min_value;
        if (row.max_value > maxValue) maxValue = row.max_value;
      }
    }

    // Sort all rows by timestamp
    rows.sort((a, b) => {
      const dateA = new Date(`${a.date} ${a.time}`);
      const dateB = new Date(`${b.date} ${b.time}`);
      return dateA.getTime() - dateB.getTime();
    });

    const avgValue = countValue > 0 ? sumValue / countValue : 0;
    if (minValue === Infinity) minValue = 0;
    if (maxValue === -Infinity) maxValue = 0;

    // Get metric label from metric key
    const metricLabels: Record<string, { vi: string; en: string }> = {
      HEART_RATE: { vi: 'Nhịp tim', en: 'Heart Rate' },
      RESTING_HEART_RATE: { vi: 'Nhịp tim nghỉ', en: 'Resting Heart Rate' },
      WALKING_HEART_RATE_AVERAGE: { vi: 'Nhịp tim khi đi bộ', en: 'Walking Heart Rate' },
      BLOOD_PRESSURE: { vi: 'Huyết áp', en: 'Blood Pressure' },
      BLOOD_PRESSURE_SYSTOLIC: { vi: 'Huyết áp số trên', en: 'Systolic Pressure' },
      BLOOD_PRESSURE_DIASTOLIC: { vi: 'Huyết áp số dưới', en: 'Diastolic Pressure' },
      SPO2: { vi: 'Oxy trong máu', en: 'Blood Oxygen' },
      TEMPERATURE: { vi: 'Nhiệt độ', en: 'Temperature' },
      STEP_COUNT: { vi: 'Số bước chân', en: 'Steps' },
      WEIGHT: { vi: 'Cân nặng', en: 'Weight' },
      HEIGHT: { vi: 'Chiều cao', en: 'Height' },
      BODY_MASS_INDEX: { vi: 'BMI', en: 'BMI' },
    };

    const labels = metricLabels[metricKey] ?? { vi: metricKey, en: metricKey };
    const units: Record<string, string> = {
      HEART_RATE: 'bpm',
      RESTING_HEART_RATE: 'bpm',
      WALKING_HEART_RATE_AVERAGE: 'bpm',
      BLOOD_PRESSURE: 'mmHg',
      BLOOD_PRESSURE_SYSTOLIC: 'mmHg',
      BLOOD_PRESSURE_DIASTOLIC: 'mmHg',
      SPO2: '%',
      TEMPERATURE: '°C',
      STEP_COUNT: 'bước',
      WEIGHT: 'kg',
      HEIGHT: 'cm',
      BODY_MASS_INDEX: '',
    };

    return {
      metricKey,
      metricLabel: labels.vi,
      unit: units[metricKey] ?? '',
      rows,
      generatedAt: this.formatDateTime(new Date()),
      periodStart: this.formatDate(periodStart),
      periodEnd: this.formatDate(periodEnd),
      totalRecords: rows.length,
      avgValue,
      minValue,
      maxValue,
    };
  }

  /**
   * Generate HTML report with embedded table
   */
  static generateHTML(data: ReportData, logoBase64?: string): string {
    const tableRows = data.rows
      .map((row, index) => {
        // Format giá trị: raw data = single value, aggregated = range [min - max]
        const valueDisplay = row.isAggregated && row.valueMax !== undefined
          ? `<span class="value-range">${row.value.toFixed(1)} - ${row.valueMax.toFixed(1)}</span>`
          : `<span class="value">${row.value.toFixed(1)}</span>`;
        
        // Badge cho biết loại data
        const dataTypeBadge = row.isAggregated 
          ? '<span class="badge badge-agg">Tổng hợp</span>' 
          : '';

        return `
        <tr ${index % 2 === 0 ? 'class="alt-row"' : ''}>
          <td>${row.date}</td>
          <td class="time-cell">${row.time}</td>
          <td class="value-cell">${valueDisplay} ${dataTypeBadge}${data.unit ? ' <span class="unit">' + data.unit + '</span>' : ''}</td>
          <td>${row.tag ?? '-'}</td>
          <td>${row.note ?? '-'}</td>
        </tr>
      `;
      })
      .join('');

    return `
<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Báo cáo sức khỏe - ${data.metricLabel}</title>
  <style>
    * {
      margin: 0;
      padding: 0;
      box-sizing: border-box;
    }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      background: #f8fafc;
      color: #1e293b;
      padding: 20px;
    }
    .container {
      max-width: 900px;
      margin: 0 auto;
      background: #fff;
      border-radius: 12px;
      box-shadow: 0 4px 6px rgba(0,0,0,0.1);
      overflow: hidden;
    }
    .header {
      background: linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%);
      color: #fff;
      padding: 30px;
      text-align: center;
    }
    .header-logo {
      width: 80px;
      height: 80px;
      margin: 0 auto 16px;
      border-radius: 16px;
      object-fit: contain;
    }
    .header h1 {
      font-size: 24px;
      margin-bottom: 8px;
    }
    .header p {
      opacity: 0.9;
      font-size: 14px;
    }
    .meta {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: 16px;
      padding: 24px;
      background: #f1f5f9;
    }
    .meta-item {
      text-align: center;
    }
    .meta-label {
      font-size: 12px;
      color: #64748b;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }
    .meta-value {
      font-size: 20px;
      font-weight: 600;
      color: #1e293b;
    }
    .meta-value.highlight {
      color: #6366f1;
    }
    .table-container {
      padding: 24px;
      overflow-x: auto;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 14px;
    }
    th {
      background: #1e293b;
      color: #fff;
      padding: 12px 16px;
      text-align: left;
      font-weight: 600;
    }
    td {
      padding: 10px 16px;
      border-bottom: 1px solid #e2e8f0;
    }
    tr:hover {
      background: #f8fafc;
    }
    .alt-row {
      background: #f8fafc;
    }
    .alt-row:hover {
      background: #f1f5f9;
    }
    .value {
      font-weight: 600;
      color: #6366f1;
    }
    .value-range {
      font-weight: 700;
      color: #4338ca;
      background: #e0e7ff;
      padding: 2px 8px;
      border-radius: 4px;
    }
    .time-cell {
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .value-cell {
      white-space: nowrap;
    }
    .unit {
      color: #94a3b8;
      font-size: 12px;
    }
    .badge {
      display: inline-block;
      padding: 2px 6px;
      border-radius: 4px;
      font-size: 10px;
      font-weight: 600;
      margin-left: 6px;
    }
    .badge-agg {
      background: #fef3c7;
      color: #d97706;
    }
    .table-legend {
      display: flex;
      gap: 20px;
      margin-bottom: 12px;
      font-size: 12px;
      color: #64748b;
    }
    .legend-item {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .legend-dot {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: #6366f1;
    }
    .legend-agg .legend-dot {
      background: #d97706;
    }
    .footer {
      padding: 20px;
      text-align: center;
      color: #94a3b8;
      font-size: 12px;
      border-top: 1px solid #e2e8f0;
    }
    .tag {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 12px;
      font-size: 12px;
      background: #e0e7ff;
      color: #4338ca;
    }
    @media print {
      body {
        background: #fff;
        padding: 0;
      }
      .container {
        box-shadow: none;
      }
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      ${logoBase64 ? `<img src="${logoBase64}" class="header-logo" alt="Boracle Logo" />` : '<div style="height:80px"></div>'}
      <h1>Báo cáo sức khỏe</h1>
      <p>${data.metricLabel} - ${data.periodStart} đến ${data.periodEnd}</p>
    </div>
    
    <div class="meta">
      <div class="meta-item">
        <div class="meta-label">Thời gian</div>
        <div class="meta-value">${data.periodStart} - ${data.periodEnd}</div>
      </div>
      <div class="meta-item">
        <div class="meta-label">Tổng số bản ghi</div>
        <div class="meta-value highlight">${data.totalRecords.toLocaleString('vi-VN')}</div>
      </div>
      <div class="meta-item">
        <div class="meta-label">Giá trị trung bình</div>
        <div class="meta-value">${data.avgValue.toFixed(1)} ${data.unit}</div>
      </div>
      <div class="meta-item">
        <div class="meta-label">Thấp nhất / Cao nhất</div>
        <div class="meta-value">${data.minValue.toFixed(1)} / ${data.maxValue.toFixed(1)} ${data.unit}</div>
      </div>
    </div>
    
    <div class="table-container">
      <div class="table-legend">
        <span class="legend-item"><span class="legend-dot"></span> Dữ liệu chi tiết (30 giây)</span>
        <span class="legend-item legend-agg"><span class="legend-dot"></span> Dữ liệu tổng hợp theo giờ</span>
      </div>
      <table>
        <thead>
          <tr>
            <th>Ngày</th>
            <th>Thời gian</th>
            <th>${data.metricLabel}</th>
            <th>Nguồn</th>
            <th>Ghi chú</th>
          </tr>
        </thead>
        <tbody>
          ${tableRows}
        </tbody>
      </table>
    </div>
    
    <div class="footer">
      <p>Xuất báo cáo lúc: ${data.generatedAt}</p>
      <p>Ứng dụng Boracle - Cuốn sổ tay sức khỏe</p>
    </div>
  </div>
</body>
</html>
    `;
  }

  /**
   * Export to PDF using expo-print
   */
  static async exportToPDF(data: ReportData): Promise<string> {
    console.log('[ReportExport] Data for PDF:', {
      metricLabel: data.metricLabel,
      totalRecords: data.totalRecords,
      rows: data.rows.length,
      sampleRows: data.rows.slice(0, 3)
    });
    
    const logoBase64 = await loadLogoBase64();
    const html = this.generateHTML(data, logoBase64);
    console.log('[ReportExport] HTML length:', html.length);
    console.log('[ReportExport] HTML sample:', html.substring(0, 500));
    
    const { uri } = await Print.printToFileAsync({ html });
    console.log('[ReportExport] PDF URI:', uri);
    return uri;
  }

  /**
   * Share the PDF file to other apps
   * Falls back to showing the file path if sharing is not available (e.g., Expo Go)
   */
  static async sharePDF(pdfUri: string, metricLabel: string): Promise<{ success: boolean; filePath?: string; message?: string }> {
    try {
      const isAvailable = await Sharing.isAvailableAsync();
      if (!isAvailable) {
        console.warn('[ReportExportService] Sharing not available, returning file path');
        return { 
          success: true, 
          filePath: pdfUri, 
          message: `File saved. Copy path manually: ${pdfUri}` 
        };
      }

      await Sharing.shareAsync(pdfUri, {
        mimeType: 'application/pdf',
        dialogTitle: `Chia sẻ báo cáo ${metricLabel}`,
        UTI: 'com.adobe.pdf',
      });
      return { success: true };
    } catch (error) {
      console.error('[ReportExportService] Share error:', error);
      return { 
        success: false, 
        filePath: pdfUri,
        message: `Sharing failed, file saved at: ${pdfUri}` 
      };
    }
  }

  /**
   * Full export flow: generate PDF and share
   * Returns result info for UI feedback
   */
  static async exportAndShare(
    metricKey: string,
    period: ExportPeriod,
    metricLabel: string
  ): Promise<{ success: boolean; message?: string }> {
    try {
      const data = await this.getReportData(metricKey, period);
      const pdfUri = await this.exportToPDF(data);
      const result = await this.sharePDF(pdfUri, metricLabel);
      
      return {
        success: result.success,
        message: result.message,
      };
    } catch (error) {
      console.error('[ReportExportService] Export error:', error);
      return { success: false, message: 'Export failed' };
    }
  }

  // Helper methods
  private static formatDate(date: Date): string {
    const day = date.getDate().toString().padStart(2, '0');
    const month = (date.getMonth() + 1).toString().padStart(2, '0');
    const year = date.getFullYear();
    return `${day}/${month}/${year}`;
  }

  private static formatTime(date: Date): string {
    const hours = date.getHours().toString().padStart(2, '0');
    const minutes = date.getMinutes().toString().padStart(2, '0');
    return `${hours}:${minutes}`;
  }

  private static formatDateTime(date: Date): string {
    return `${this.formatDate(date)} ${this.formatTime(date)}`;
  }

  private static getTagFromSource(source: string): string {
    if (!source) return '-';
    const sourceLower = source.toLowerCase();
    if (sourceLower.includes('polar')) return 'Polar';
    if (sourceLower.includes('apple') || sourceLower.includes('healthkit')) return 'Apple Health';
    if (sourceLower.includes('google') || sourceLower.includes('healthconnect')) return 'Health Connect';
    if (sourceLower.includes('manual')) return 'Nhập tay';
    return source;
  }

  private static getTagFromAnalytics(minVal: number, maxVal: number): string {
    // Tag based on value range for analytics data
    const avg = (minVal + maxVal) / 2;
    if (avg < 60) return 'Thấp';
    if (avg > 100) return 'Cao';
    return 'Bình thường';
  }
}
