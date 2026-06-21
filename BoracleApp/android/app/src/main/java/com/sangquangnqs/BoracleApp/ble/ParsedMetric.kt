package com.sangquangnqs.BoracleApp.ble

/**
 * Represents a single parsed metric from BLE device
 * 
 * @param type Metric type (e.g., "HEART_RATE", "SPO2", "TEMPERATURE")
 * @param value The parsed numeric value
 * @param unit Unit of measurement (e.g., "bpm", "%", "°C")
 */
data class ParsedMetric(
    val type: String,
    val value: Float,
    val unit: String? = null,
    // null = không có quality signal (parser không hỗ trợ hoặc thiết bị không báo cáo)
    // 0.0–1.0 = chất lượng lần đo cụ thể này, tính từ BLE flags
    val qualityScore: Float? = null
)
