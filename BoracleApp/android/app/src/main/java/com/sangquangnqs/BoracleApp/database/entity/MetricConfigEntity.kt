package com.sangquangnqs.BoracleApp.database.entity

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.PrimaryKey

/**
 * MetricConfig Entity - Cấu hình cho từng loại chỉ số sức khỏe
 *
 * Bảng này thay thế cho hardcoded config trong chartConfig.ts, cho phép:
 * - Cấu hình ngưỡng cảnh báo (alerts) cho nhịp tim, huyết áp, SpO2...
 * - Cấu hình mục tiêu hoạt động (goals) cho bước chân, calo, quãng đường...
 * - Cấu hình baseline/y khoa để vẽ vùng an toàn trên biểu đồ
 * - Cấu hình domain hiển thị biểu đồ (Y axis min/max)
 *
 * Dữ liệu có thể được đồng bộ từ server hoặc cập nhật bởi user
 *
 * Các metric được hỗ trợ:
 * - Vitals: HEART_RATE, RESTING_HEART_RATE, WALKING_HEART_RATE_AVERAGE, SPO2,
 *           TEMPERATURE, RESPIRATION_RATE, HEART_RATE_VARIABILITY_SDNN, BLOOD_GLUCOSE
 * - Blood Pressure: BLOOD_PRESSURE (systolic/diastolic)
 * - Body: WEIGHT, HEIGHT, BODY_MASS_INDEX, LEAN_BODY_MASS, BODY_FAT_PERCENTAGE
 * - Activity: STEP_COUNT, DISTANCE_WALKING_RUNNING, DISTANCE_CYCLING, FLIGHTS_CLIMBED,
 *              EXERCISE_TIME, ACTIVE_ENERGY_BURNED, BASAL_ENERGY_BURNED, CYCLING_POWER
 */
@Entity(tableName = "metric_configs")
data class MetricConfigEntity(
    @PrimaryKey
    @ColumnInfo(name = "metric_key")
    val metricKey: String,

    // ================================================================
    // NHÓM 1: NGƯỠNG CẢNH BÁO (ALERTS)
    // Dành cho Nhịp tim, Huyết áp, SpO2...
    // ================================================================

    /** User có bật cảnh báo cho chỉ số này không? */
    @ColumnInfo(name = "is_alert_enabled")
    val isAlertEnabled: Boolean = false,

    /** Ngưỡng dưới - cảnh báo khi giá trị < alertMin (VD: Nhịp tim < 50) */
    @ColumnInfo(name = "alert_min")
    val alertMin: Double? = null,

    /** Ngưỡng trên - cảnh báo khi giá trị > alertMax (VD: Nhịp tim > 120) */
    @ColumnInfo(name = "alert_max")
    val alertMax: Double? = null,

    // ================================================================
    // NHÓM 2: MỤC TIÊU HOẠT ĐỘNG (GOALS)
    // Dành cho Bước chân, Calo, Quãng đường...
    // ================================================================

    /** Mục tiêu hàng ngày (VD: 10000 bước, 500 kcal) */
    @ColumnInfo(name = "daily_goal")
    val dailyGoal: Double? = null,

    // ================================================================
    // NHÓM 3: BASELINE / Y KHOA (TIÊU CHUẨN)
    // Hệ thống/Server trả về để vẽ vùng an toàn màu xanh lá trên biểu đồ
    // ================================================================

    /** Tiêu chuẩn y khoa dưới - vẽ đường baseline phía dưới */
    @ColumnInfo(name = "baseline_min")
    val baselineMin: Double? = null,

    /** Tiêu chuẩn y khoa trên - vẽ đường baseline phía trên */
    @ColumnInfo(name = "baseline_max")
    val baselineMax: Double? = null,

    // ================================================================
    // NHÓM 4: HIỂN THỊ BIỂU ĐỒ (CHART DOMAINS)
    // ================================================================

    /** Trục Y dưới (VD: Nhịp tim luôn vẽ từ 40) */
    @ColumnInfo(name = "chart_domain_y_min")
    val chartDomainYMin: Double? = null,

    /** Trục Y trên (VD: Nhịp tim vẽ tối đa 200) */
    @ColumnInfo(name = "chart_domain_y_max")
    val chartDomainYMax: Double? = null,

    // ================================================================
    // METADATA
    // ================================================================

    /** Thời gian cập nhật cuối cùng - dùng để sync với Server (chọn bản mới nhất) */
    @ColumnInfo(name = "updated_at")
    val updatedAt: Long = System.currentTimeMillis(),

    /** Cờ đánh dấu cần đồng bộ với Server */
    @ColumnInfo(name = "is_dirty")
    val isDirty: Boolean = false
)
