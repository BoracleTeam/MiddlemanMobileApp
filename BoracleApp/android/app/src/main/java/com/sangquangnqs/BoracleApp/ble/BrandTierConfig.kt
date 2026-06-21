package com.sangquangnqs.BoracleApp.ble

import android.util.Log

/**
 * Maps device brand/source → data priority used in conflict resolution.
 *
 * Priority scale (lower = higher trust):
 *   0 = Manual entry         (user override — luôn thắng mọi nguồn)
 *   1 = Medical grade BLE    (Omron clinical, Contec, Nonin, Mindray)
 *   2 = Specialized BLE      (Polar, Garmin, Wahoo, Withings, Fitbit)
 *   3 = Generic/unknown BLE  (direct sensor, hãng không nhận dạng được)
 *   4 = Health Connect / HealthKit  (aggregated, đã qua trung gian)
 *
 * Lý do BLE generic (3) > Health Connect (4):
 *   BLE direct = 1 hop (sensor → app).
 *   HC/HK = nhiều hop (sensor → 3rd-party app → platform → app), dữ liệu có thể đã qua average/smooth.
 */
object BrandTierConfig {

    private const val TAG = "BrandTierConfig"

    private val MEDICAL = listOf(
        "omron", "contec", "nonin", "mindray", "philips", "beurer medical",
        "rossmax", "microlife", "a&d medical", "welch allyn"
    )

    private val SPECIALIZED = listOf(
        "polar", "garmin", "wahoo", "withings", "fitbit", "suunto",
        "coros", "amazfit", "samsung health", "apple watch", "oura"
    )

    private const val MODE_HEALTH_CONNECT = "HEALTH_CONNECT"
    private const val MODE_HEALTH_KIT     = "HEALTH_KIT"
    private const val MODE_MANUAL         = "MANUAL"

    /**
     * Resolve priority from mode + manufacturer.
     * Call once at device registration — result stored in DeviceEntity.dataPriority.
     *
     * @param mode         DeviceEntity.mode (BLE / HEALTH_CONNECT / HEALTH_KIT / MANUAL)
     * @param manufacturer free-text manufacturer name from BLE scan or user input
     * @param override     explicit override (> 0 skips detection)
     */
    fun resolve(mode: String?, manufacturer: String?, override: Int = 0): Int {
        if (override > 0) return override

        return when (mode?.uppercase()) {
            MODE_HEALTH_CONNECT -> 4
            MODE_HEALTH_KIT     -> 4
            MODE_MANUAL         -> 0
            else                -> detectFromManufacturer(manufacturer)
        }
    }

    // HC/HK source package → brand tier
    // packageName từ record.metadata.dataOrigin.packageName (HC) hoặc source.bundleIdentifier (HK)
    private val HC_MEDICAL = listOf(
        "jp.co.omron.healthcare",  // Omron Connect: jp.co.omron.healthcare.omron_connect
        "com.contec",              // Contec Health Aide: com.contec.android.spo2device
        "com.welchallyn"           // Welch Allyn Home: com.welchallyn.wahome
        // Nonin & Mindray: không có app HC trên Android
    )
    private val HC_SPECIALIZED = listOf(
        "fi.polar",                // Polar Flow: fi.polar.polarflow / Polar Beat: fi.polar.beat
        "com.garmin",              // Garmin Connect: com.garmin.android.apps.connectmobile
        "com.wahoofitness",        // Wahoo Fitness: com.wahoofitness.fitness
        "com.samsung.health", "com.samsung.android.wear", "com.samsung.android.health",
        "com.sec.android.app.shealth", "com.sec.android.app.health",
        "com.google.android.wearable",               // Wear OS / Pixel Watch
        "com.google.android.apps.wearables",         // Pixel Watch companion
        "com.google.android.apps.fitness",           // Google Fit (deprecated)
        "com.fitbit",              // Fitbit: com.fitbit.FitbitMobile
        "com.stt.android.suunto",  // Suunto app (exact package)
        "com.yf.smart.coros",      // Coros: com.yf.smart.coros.dist
        "com.withings",            // Withings Health Mate: com.withings.wiscale2
        "com.ouraring",            // Oura Ring: com.ouraring.oura
        // Chinese brands
        "com.xiaomi.wearable",     // Mi Fitness: Mi Band / Xiaomi Smart Band
        "com.xiaomi.hm.health",    // Zepp Life (formerly Mi Fit)
        "com.huami.watch",         // Zepp / Amazfit: com.huami.watch.hmwatchmanager
        "com.huawei.health",       // Huawei Health: Watch GT4, Watch D2 (CE/FDA blood pressure)
        "com.hihonor.health"       // Honor Health (Honor Watch 4 Pro)
    )

    /**
     * Resolve priority từ dataOriginPackageName của Health Connect record.
     * Dùng thay cho hardcode SOURCE_PRIORITY = 3 trong HCSyncService.
     *
     * @param packageName  record.metadata.dataOrigin.packageName
     */
    fun resolveFromHCSource(packageName: String?): Int {
        if (packageName.isNullOrBlank()) {
            Log.d(TAG, "HC source: null/blank → priority 4 (GENERIC)")
            return 4
        }
        val lower = packageName.lowercase()
        val priority = when {
            HC_MEDICAL.any { lower.startsWith(it) }     -> 1
            HC_SPECIALIZED.any { lower.startsWith(it) } -> 2
            else                                        -> 4
        }
        val tier = when (priority) { 1 -> "MEDICAL"; 2 -> "SPECIALIZED"; else -> "GENERIC" }
        Log.d(TAG, "HC source: $packageName → priority $priority ($tier)")
        return priority
    }

    private fun detectFromManufacturer(manufacturer: String?): Int {
        if (manufacturer.isNullOrBlank()) return 3
        val lower = manufacturer.lowercase().trim()
        return when {
            MEDICAL.any { lower.contains(it) }     -> 1
            SPECIALIZED.any { lower.contains(it) } -> 2
            else                                   -> 3
        }
    }
}
