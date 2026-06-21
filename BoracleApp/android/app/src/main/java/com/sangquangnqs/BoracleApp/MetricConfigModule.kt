package com.sangquangnqs.BoracleApp

import android.util.Log
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.sangquangnqs.BoracleApp.database.repository.MetricConfigRepository
import kotlinx.coroutines.*

/**
 * MetricConfigModule - Native Bridge cho MetricConfig Repository
 *
 * Cung cấp APIs cho React Native để:
 * - Lấy cấu hình metric (alerts, goals, baseline, chart domain)
 * - Cập nhật cấu hình
 * - Kiểm tra alert/goal
 * - Sync với server
 *
 * Events:
 * - METRIC_CONFIG_UPDATED: Được bắn khi có cấu hình được cập nhật
 */
class MetricConfigModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        const val NAME = "MetricConfigModule"
        const val TAG = "MetricConfigModule"
        const val EVENT_CONFIG_UPDATED = "com.sangquangnqs.MetricConfig.UPDATED"
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val repository: MetricConfigRepository by lazy {
        MetricConfigRepository.getInstance(reactContext)
    }

    override fun getName(): String = NAME

    private fun sendEvent(eventName: String, params: WritableMap?) {
        reactContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(eventName, params)
    }

    // ============== INITIALIZATION ==============

    /**
     * initializeConfigs() - Khởi tạo database với default configs nếu chưa có
     */
    @ReactMethod
    fun initializeConfigs(promise: Promise) {
        scope.launch {
            try {
                repository.initializeIfNeeded()
                val count = repository.getCount()
                promise.resolve(count)
                Log.d(TAG, "initializeConfigs: initialized with $count configs")
            } catch (e: Exception) {
                Log.e(TAG, "initializeConfigs failed", e)
                promise.reject("INIT_ERROR", e.message, e)
            }
        }
    }

    /**
     * resetToDefaults() - Reset tất cả configs về mặc định
     */
    @ReactMethod
    fun resetToDefaults(promise: Promise) {
        scope.launch {
            try {
                repository.resetToDefaults()
                promise.resolve(true)
                Log.d(TAG, "resetToDefaults: done")
            } catch (e: Exception) {
                Log.e(TAG, "resetToDefaults failed", e)
                promise.reject("RESET_ERROR", e.message, e)
            }
        }
    }

    // ============== GET OPERATIONS ==============

    /**
     * getConfig(metricKey: String) - Lấy config cho một metric cụ thể
     */
    @ReactMethod
    fun getConfig(metricKey: String, promise: Promise) {
        scope.launch {
            try {
                val config = repository.getConfig(metricKey)
                if (config != null) {
                    promise.resolve(configToWritableMap(config))
                } else {
                    promise.resolve(null)
                }
            } catch (e: Exception) {
                Log.e(TAG, "getConfig failed for $metricKey", e)
                promise.reject("GET_ERROR", e.message, e)
            }
        }
    }

    /**
     * getAllConfigs() - Lấy tất cả configs
     */
    @ReactMethod
    fun getAllConfigs(promise: Promise) {
        scope.launch {
            try {
                val configs = repository.getAllConfigs()
                val result = Arguments.createArray()
                for (config in configs) {
                    result.pushMap(configToWritableMap(config))
                }
                promise.resolve(result)
                Log.d(TAG, "getAllConfigs: returned ${configs.size} configs")
            } catch (e: Exception) {
                Log.e(TAG, "getAllConfigs failed", e)
                promise.reject("GET_ALL_ERROR", e.message, e)
            }
        }
    }

    /**
     * getBaseline(metricKey: String) - Lấy baseline cho một metric
     */
    @ReactMethod
    fun getBaseline(metricKey: String, promise: Promise) {
        scope.launch {
            try {
                val baseline = repository.getBaseline(metricKey)
                if (baseline != null) {
                    val result = Arguments.createMap().apply {
                        if (baseline.baselineMin != null) {
                            putDouble("baselineMin", baseline.baselineMin)
                        } else {
                            putNull("baselineMin")
                        }
                        if (baseline.baselineMax != null) {
                            putDouble("baselineMax", baseline.baselineMax)
                        } else {
                            putNull("baselineMax")
                        }
                    }
                    promise.resolve(result)
                } else {
                    promise.resolve(null)
                }
            } catch (e: Exception) {
                Log.e(TAG, "getBaseline failed for $metricKey", e)
                promise.reject("GET_BASELINE_ERROR", e.message, e)
            }
        }
    }

    /**
     * getChartDomain(metricKey: String) - Lấy chart domain cho một metric
     */
    @ReactMethod
    fun getChartDomain(metricKey: String, promise: Promise) {
        scope.launch {
            try {
                val domain = repository.getChartDomain(metricKey)
                if (domain != null) {
                    val result = Arguments.createMap().apply {
                        if (domain.chartDomainYMin != null) {
                            putDouble("yMin", domain.chartDomainYMin)
                        } else {
                            putNull("yMin")
                        }
                        if (domain.chartDomainYMax != null) {
                            putDouble("yMax", domain.chartDomainYMax)
                        } else {
                            putNull("yMax")
                        }
                    }
                    promise.resolve(result)
                } else {
                    promise.resolve(null)
                }
            } catch (e: Exception) {
                Log.e(TAG, "getChartDomain failed for $metricKey", e)
                promise.reject("GET_DOMAIN_ERROR", e.message, e)
            }
        }
    }

    // ============== UPDATE OPERATIONS ==============

    /**
     * saveConfig(config: Map) - Lưu config cho một metric
     */
    @ReactMethod
    fun saveConfig(configMap: ReadableMap, promise: Promise) {
        scope.launch {
            try {
                val config = configMapToEntity(configMap)
                repository.saveConfig(config)

                // Emit update event
                val params = Arguments.createMap().apply {
                    putString("metricKey", config.metricKey)
                    putDouble("timestamp", System.currentTimeMillis().toDouble())
                }
                sendEvent(EVENT_CONFIG_UPDATED, params)

                promise.resolve(true)
                Log.d(TAG, "saveConfig: saved for ${config.metricKey}")
            } catch (e: Exception) {
                Log.e(TAG, "saveConfig failed", e)
                promise.reject("SAVE_ERROR", e.message, e)
            }
        }
    }

    /**
     * updateAlertConfig(metricKey: String, isEnabled: Boolean, alertMin: Double?, alertMax: Double?)
     */
    @ReactMethod
    fun updateAlertConfig(
        metricKey: String,
        isEnabled: Boolean,
        alertMin: Double?,
        alertMax: Double?,
        promise: Promise
    ) {
        scope.launch {
            try {
                repository.updateAlertConfig(metricKey, isEnabled, alertMin, alertMax)

                // Invalidate native alert cache ngay lập tức — không chờ 60s TTL
                BleDataRouter.invalidateAlertCache()

                // Emit update event
                val params = Arguments.createMap().apply {
                    putString("metricKey", metricKey)
                    putString("type", "alert")
                    putBoolean("isEnabled", isEnabled)
                    putDouble("timestamp", System.currentTimeMillis().toDouble())
                }
                sendEvent(EVENT_CONFIG_UPDATED, params)

                promise.resolve(true)
                Log.d(TAG, "updateAlertConfig: $metricKey, isEnabled=$isEnabled, min=$alertMin, max=$alertMax")
            } catch (e: Exception) {
                Log.e(TAG, "updateAlertConfig failed for $metricKey", e)
                promise.reject("UPDATE_ALERT_ERROR", e.message, e)
            }
        }
    }

    /**
     * updateDailyGoal(metricKey: String, dailyGoal: Double?)
     */
    @ReactMethod
    fun updateDailyGoal(metricKey: String, dailyGoal: Double?, promise: Promise) {
        scope.launch {
            try {
                repository.updateDailyGoal(metricKey, dailyGoal)

                // Emit update event
                val params = Arguments.createMap().apply {
                    putString("metricKey", metricKey)
                    putString("type", "goal")
                    putDouble("timestamp", System.currentTimeMillis().toDouble())
                }
                sendEvent(EVENT_CONFIG_UPDATED, params)

                promise.resolve(true)
                Log.d(TAG, "updateDailyGoal: $metricKey = $dailyGoal")
            } catch (e: Exception) {
                Log.e(TAG, "updateDailyGoal failed for $metricKey", e)
                promise.reject("UPDATE_GOAL_ERROR", e.message, e)
            }
        }
    }

    /**
     * updateBaseline(metricKey: String, baselineMin: Double?, baselineMax: Double?)
     */
    @ReactMethod
    fun updateBaseline(
        metricKey: String,
        baselineMin: Double?,
        baselineMax: Double?,
        promise: Promise
    ) {
        scope.launch {
            try {
                repository.updateBaseline(metricKey, baselineMin, baselineMax)

                // Emit update event
                val params = Arguments.createMap().apply {
                    putString("metricKey", metricKey)
                    putString("type", "baseline")
                    putDouble("timestamp", System.currentTimeMillis().toDouble())
                }
                sendEvent(EVENT_CONFIG_UPDATED, params)

                promise.resolve(true)
                Log.d(TAG, "updateBaseline: $metricKey, min=$baselineMin, max=$baselineMax")
            } catch (e: Exception) {
                Log.e(TAG, "updateBaseline failed for $metricKey", e)
                promise.reject("UPDATE_BASELINE_ERROR", e.message, e)
            }
        }
    }

    /**
     * updateChartDomain(metricKey: String, yMin: Double?, yMax: Double?)
     */
    @ReactMethod
    fun updateChartDomain(
        metricKey: String,
        yMin: Double?,
        yMax: Double?,
        promise: Promise
    ) {
        scope.launch {
            try {
                repository.updateChartDomain(metricKey, yMin, yMax)

                // Emit update event
                val params = Arguments.createMap().apply {
                    putString("metricKey", metricKey)
                    putString("type", "chartDomain")
                    putDouble("timestamp", System.currentTimeMillis().toDouble())
                }
                sendEvent(EVENT_CONFIG_UPDATED, params)

                promise.resolve(true)
                Log.d(TAG, "updateChartDomain: $metricKey, yMin=$yMin, yMax=$yMax")
            } catch (e: Exception) {
                Log.e(TAG, "updateChartDomain failed for $metricKey", e)
                promise.reject("UPDATE_DOMAIN_ERROR", e.message, e)
            }
        }
    }

    // ============== CHECK OPERATIONS ==============

    /**
     * checkAlert(metricKey: String, value: Double) - Kiểm tra xem giá trị có trigger alert không
     */
    @ReactMethod
    fun checkAlert(metricKey: String, value: Double, promise: Promise) {
        scope.launch {
            try {
                val result = repository.checkAlert(metricKey, value)
                val map = Arguments.createMap().apply {
                    putBoolean("isTriggered", result.isTriggered)
                    if (result.isTriggered) {
                        putBoolean("isBelowMin", result.isBelowMin)
                        putBoolean("isAboveMax", result.isAboveMax)
                        result.thresholdMin?.let { putDouble("thresholdMin", it) }
                        result.thresholdMax?.let { putDouble("thresholdMax", it) }
                        putDouble("currentValue", result.currentValue)
                    }
                }
                promise.resolve(map)
            } catch (e: Exception) {
                Log.e(TAG, "checkAlert failed for $metricKey", e)
                promise.reject("CHECK_ALERT_ERROR", e.message, e)
            }
        }
    }

    /**
     * checkGoal(metricKey: String, currentValue: Double) - Kiểm tra xem đã đạt goal chưa
     */
    @ReactMethod
    fun checkGoal(metricKey: String, currentValue: Double, promise: Promise) {
        scope.launch {
            try {
                val result = repository.checkGoal(metricKey, currentValue)
                val map = Arguments.createMap().apply {
                    putBoolean("hasGoal", result.hasGoal)
                    if (result.hasGoal) {
                        putDouble("goal", result.goal)
                        putDouble("currentValue", result.currentValue)
                        putDouble("progress", result.progress)
                        putBoolean("isAchieved", result.isAchieved)
                    }
                }
                promise.resolve(map)
            } catch (e: Exception) {
                Log.e(TAG, "checkGoal failed for $metricKey", e)
                promise.reject("CHECK_GOAL_ERROR", e.message, e)
            }
        }
    }

    // ============== SYNC OPERATIONS ==============

    /**
     * getDirtyConfigs() - Lấy tất cả configs cần sync (isDirty = true)
     */
    @ReactMethod
    fun getDirtyConfigs(promise: Promise) {
        scope.launch {
            try {
                val configs = repository.getDirtyConfigs()
                val result = Arguments.createArray()
                for (config in configs) {
                    result.pushMap(configToWritableMap(config))
                }
                promise.resolve(result)
                Log.d(TAG, "getDirtyConfigs: ${configs.size} dirty configs")
            } catch (e: Exception) {
                Log.e(TAG, "getDirtyConfigs failed", e)
                promise.reject("DIRTY_ERROR", e.message, e)
            }
        }
    }

    /**
     * markAsSynced(metricKey: String) - Đánh dấu config là đã sync
     */
    @ReactMethod
    fun markAsSynced(metricKey: String, promise: Promise) {
        scope.launch {
            try {
                repository.markAsSynced(metricKey)
                promise.resolve(true)
            } catch (e: Exception) {
                Log.e(TAG, "markAsSynced failed for $metricKey", e)
                promise.reject("SYNC_ERROR", e.message, e)
            }
        }
    }

    /**
     * markAllAsSynced() - Đánh dấu tất cả configs là đã sync
     */
    @ReactMethod
    fun markAllAsSynced(promise: Promise) {
        scope.launch {
            try {
                repository.markAllAsSynced()
                promise.resolve(true)
                Log.d(TAG, "markAllAsSynced: done")
            } catch (e: Exception) {
                Log.e(TAG, "markAllAsSynced failed", e)
                promise.reject("SYNC_ALL_ERROR", e.message, e)
            }
        }
    }

    // ============== UTILITY ==============

    /**
     * getCount() - Đếm số lượng configs
     */
    @ReactMethod
    fun getCount(promise: Promise) {
        scope.launch {
            try {
                val count = repository.getCount()
                promise.resolve(count)
            } catch (e: Exception) {
                Log.e(TAG, "getCount failed", e)
                promise.reject("COUNT_ERROR", e.message, e)
            }
        }
    }

    /**
     * exists(metricKey: String) - Kiểm tra metric có tồn tại không
     */
    @ReactMethod
    fun exists(metricKey: String, promise: Promise) {
        scope.launch {
            try {
                val exists = repository.exists(metricKey)
                promise.resolve(exists)
            } catch (e: Exception) {
                Log.e(TAG, "exists failed for $metricKey", e)
                promise.reject("EXISTS_ERROR", e.message, e)
            }
        }
    }

    // ============== HELPER FUNCTIONS ==============

    private fun configToWritableMap(config: com.sangquangnqs.BoracleApp.database.entity.MetricConfigEntity): WritableMap {
        return Arguments.createMap().apply {
            putString("metricKey", config.metricKey)
            putBoolean("isAlertEnabled", config.isAlertEnabled)
            config.alertMin?.let { putDouble("alertMin", it) } ?: putNull("alertMin")
            config.alertMax?.let { putDouble("alertMax", it) } ?: putNull("alertMax")
            config.dailyGoal?.let { putDouble("dailyGoal", it) } ?: putNull("dailyGoal")
            config.baselineMin?.let { putDouble("baselineMin", it) } ?: putNull("baselineMin")
            config.baselineMax?.let { putDouble("baselineMax", it) } ?: putNull("baselineMax")
            config.chartDomainYMin?.let { putDouble("chartDomainYMin", it) } ?: putNull("chartDomainYMin")
            config.chartDomainYMax?.let { putDouble("chartDomainYMax", it) } ?: putNull("chartDomainYMax")
            putDouble("updatedAt", config.updatedAt.toDouble())
            putBoolean("isDirty", config.isDirty)
        }
    }

    private fun configMapToEntity(map: ReadableMap): com.sangquangnqs.BoracleApp.database.entity.MetricConfigEntity {
        return com.sangquangnqs.BoracleApp.database.entity.MetricConfigEntity(
            metricKey = map.getString("metricKey") ?: throw IllegalArgumentException("metricKey required"),
            isAlertEnabled = if (map.hasKey("isAlertEnabled")) map.getBoolean("isAlertEnabled") else false,
            alertMin = if (map.hasKey("alertMin") && !map.isNull("alertMin")) map.getDouble("alertMin") else null,
            alertMax = if (map.hasKey("alertMax") && !map.isNull("alertMax")) map.getDouble("alertMax") else null,
            dailyGoal = if (map.hasKey("dailyGoal") && !map.isNull("dailyGoal")) map.getDouble("dailyGoal") else null,
            baselineMin = if (map.hasKey("baselineMin") && !map.isNull("baselineMin")) map.getDouble("baselineMin") else null,
            baselineMax = if (map.hasKey("baselineMax") && !map.isNull("baselineMax")) map.getDouble("baselineMax") else null,
            chartDomainYMin = if (map.hasKey("chartDomainYMin") && !map.isNull("chartDomainYMin")) map.getDouble("chartDomainYMin") else null,
            chartDomainYMax = if (map.hasKey("chartDomainYMax") && !map.isNull("chartDomainYMax")) map.getDouble("chartDomainYMax") else null,
            updatedAt = System.currentTimeMillis(),
            isDirty = true
        )
    }
}
