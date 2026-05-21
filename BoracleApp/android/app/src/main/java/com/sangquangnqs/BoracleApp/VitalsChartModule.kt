package com.sangquangnqs.BoracleApp

import android.util.Log
import com.facebook.react.bridge.*
import com.sangquangnqs.BoracleApp.database.BoracleDatabase
import com.sangquangnqs.BoracleApp.database.entity.HealthObservationEntity
import com.sangquangnqs.BoracleApp.database.repository.HealthDataRepository
import kotlinx.coroutines.*
import java.text.SimpleDateFormat
import java.util.*
import java.util.UUID

/**
 * VitalsChartModule - Native Module cho Chart & History Operations
 *
 * 3 tính năng chính (xử lý 100% ở tầng SQLite/Kotlin):
 *
 * 1. getDownsampledChart - Downsampling data cho biểu đồ
 *    - DAY:   24 buckets (theo giờ)
 *    - WEEK:  7 buckets (theo ngày)
 *    - MONTH: 28-31 buckets (theo ngày)
 *    - YEAR:  12 buckets (theo tháng)
 *    Luật:
 *    - Tab "Tất cả" (deviceId=null): CHỈ is_canonical=1
 *    - Tab "Nguồn Cụ Thể" (deviceId!=null): Lấy đúng device, bỏ qua canonical flag
 *
 * 2. getActiveSources - Danh sách thiết bị động
 *    SELECT DISTINCT device_id trong khoảng thời gian
 *
 * 3. getHistorySummary + getHistoryDetail - Semantic History List
 *    - Cấp 1: Summary (giờ/ngày/tháng)
 *    - Cấp 2: Drill-down raw records
 *
 * 4. updateManualEntry - Edit giá trị manual entry trong Room DB
 */
class VitalsChartModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        const val NAME = "VitalsChartModule"
        const val TAG = "VitalsChartModule"
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override fun getName(): String = NAME

    // ═════════════════════════════════════════════════════════════════════════════
    // TIME BLOCK FORMATTING
    // ═════════════════════════════════════════════════════════════════════════════

    private enum class ChartMode {
        DAY, WEEK, MONTH, YEAR
    }

    private fun getTimeBlockForMode(mode: ChartMode): String {
        return when (mode) {
            ChartMode.DAY   -> "%Y-%m-%d %H:00:00"   // e.g. "2026-05-18 14:00:00"
            ChartMode.WEEK  -> "%Y-%m-%d"              // e.g. "2026-05-18"
            ChartMode.MONTH -> "%Y-%m-%d"              // e.g. "2026-05-18"
            ChartMode.YEAR  -> "%Y-%m"                 // e.g. "2026-05"
        }
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // FEATURE 1: getDownsampledChart
    // ═════════════════════════════════════════════════════════════════════════════

    /**
     * getDownsampledChart(params: {
     *   metricKey: string,      // "HEART_RATE", "SPO2", etc.
     *   mode: string,          // "DAY" | "WEEK" | "MONTH" | "YEAR"
     *   timestamp: number,     // Thời điểm người dùng đang xem (ms)
     *   deviceId: string|null,  // null = Tab Tất cả, string = Tab Nguồn Cụ Thể
     * }) -> Promise<DownsampledChartData>
     *
     * DownsampledChartData = {
     *   since: number,       // timestamp bắt đầu window
     *   until: number,       // timestamp kết thúc window
     *   mode: string,
     *   metricKey: string,
     *   buckets: Array<{ timeBlock: string, timestamp: number, min: number, max: number, avg: number, count: number }>
     * }
     */
    @ReactMethod
    fun getDownsampledChart(params: ReadableMap, promise: Promise) {
        val metricKey = params.getString("metricKey") ?: run {
            promise.reject("INVALID_PARAMS", "metricKey is required")
            return
        }
        val modeStr = params.getString("mode") ?: run {
            promise.reject("INVALID_PARAMS", "mode is required")
            return
        }
        // JS gửi UTC milliseconds trực tiếp
        val since = params.getDouble("startUtc").toLong()
        val until = params.getDouble("endUtc").toLong()
        val deviceId = if (params.hasKey("deviceId") && !params.isNull("deviceId")) {
            params.getString("deviceId")
        } else null

        val mode = try {
            ChartMode.valueOf(modeStr.uppercase())
        } catch (e: Exception) {
            promise.reject("INVALID_MODE", "mode must be DAY|WEEK|MONTH|YEAR")
            return
        }

        scope.launch {
            try {
                val dao = BoracleDatabase.getHealthObservationDao(reactContext)

                Log.d(TAG, "getDownsampledChart: key=$metricKey mode=$mode since=$since until=$until deviceId=$deviceId")

                val rawPoints = when (mode) {
                    ChartMode.DAY   -> dao.getDownsampledChartDay(metricKey, since, until, deviceId)
                    ChartMode.WEEK  -> dao.getDownsampledChartWeek(metricKey, since, until, deviceId)
                    ChartMode.MONTH -> dao.getDownsampledChartMonth(metricKey, since, until, deviceId)
                    ChartMode.YEAR  -> dao.getDownsampledChartYear(metricKey, since, until, deviceId)
                }

                val ictTimezone = TimeZone.getTimeZone("Asia/Ho_Chi_Minh")
                val dateFormat = when (mode) {
                    ChartMode.DAY   -> SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).apply { timeZone = ictTimezone }
                    ChartMode.WEEK,
                    ChartMode.MONTH -> SimpleDateFormat("yyyy-MM-dd", Locale.US).apply { timeZone = ictTimezone }
                    ChartMode.YEAR  -> SimpleDateFormat("yyyy-MM", Locale.US).apply { timeZone = ictTimezone }
                }

                val buckets = Arguments.createArray()
                for (pt in rawPoints) {
                    // timeBlock is "2026-05-19 07:00:00" (ICT local time from SQLite 'localtime')
                    // SimpleDateFormat with ictTimezone reads it as ICT → JVM epoch returns correct UTC ms
                    val blockTs = try {
                        pt.timeBlock?.let { dateFormat.parse(it)?.time } ?: 0L
                    } catch (e: Exception) { 0L }

                    if (blockTs < since) {
                        Log.d(TAG, "  SKIP bucket: timeBlock=${pt.timeBlock} ts=$blockTs < since=$since")
                        continue
                    }

                    Log.d(TAG, "  bucket: timeBlock=${pt.timeBlock}, ts=$blockTs, min=${pt.minValue}, max=${pt.maxValue}, avg=${pt.avgValue}, count=${pt.count}")

                    buckets.pushMap(Arguments.createMap().apply {
                        putString("timeBlock", pt.timeBlock ?: "")
                        putDouble("timestamp", blockTs.toDouble())
                        putDouble("min", pt.minValue ?: 0.0)
                        putDouble("max", pt.maxValue ?: 0.0)
                        putDouble("avg", pt.avgValue ?: 0.0)
                        putInt("count", pt.count ?: 0)
                    })
                }

                Log.d(TAG, "getDownsampledChart: returning ${rawPoints.size} buckets")

                val result = Arguments.createMap().apply {
                    putDouble("since", since.toDouble())
                    putDouble("until", until.toDouble())
                    putString("mode", modeStr.uppercase())
                    putString("metricKey", metricKey)
                    putArray("buckets", buckets)
                }

                Log.d(TAG, "getDownsampledChart: resolved ${rawPoints.size} buckets")
                promise.resolve(result)

            } catch (e: Exception) {
                Log.e(TAG, "getDownsampledChart failed", e)
                promise.reject("DOWNSAMPLE_ERROR", e.message, e)
            }
        }
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // FEATURE 2: getActiveSources
    // ═════════════════════════════════════════════════════════════════════════════

    /**
     * getActiveSources(params: {
     *   metricKey: string,
     *   mode: string,        // "DAY" | "WEEK" | "MONTH" | "YEAR"
     *   timestamp: number,    // Thời điểm người dùng đang xem
     * }) -> Promise<string[]>
     *
     * Trả về danh sách device_id có dữ liệu trong khoảng thời gian.
     * Luôn CHỈ canonical records.
     */
    @ReactMethod
    fun getActiveSources(params: ReadableMap, promise: Promise) {
        val metricKey = params.getString("metricKey") ?: run {
            promise.reject("INVALID_PARAMS", "metricKey is required")
            return
        }
        // JS gửi UTC milliseconds trực tiếp
        val since = params.getDouble("startUtc").toLong()
        val until = params.getDouble("endUtc").toLong()

        scope.launch {
            try {
                val dao = BoracleDatabase.getHealthObservationDao(reactContext)

                Log.d(TAG, "getActiveSources: key=$metricKey since=$since until=$until")

                val sources = dao.getActiveSources(metricKey, since, until)

                Log.d(TAG, "getActiveSources: raw DAO result = ${sources.joinToString()}")

                val result = Arguments.createArray()
                for (src in sources) {
                    result.pushString(src)
                }

                Log.d(TAG, "getActiveSources: resolved ${sources.size} sources: $sources")
                promise.resolve(result)

            } catch (e: Exception) {
                Log.e(TAG, "getActiveSources failed", e)
                promise.reject("SOURCES_ERROR", e.message, e)
            }
        }
    }

    /**
     * getActiveSourcesWithInfo - Trả về danh sách thiết bị với thông tin name
     * params: { metricKey, startUtc, endUtc }
     * Returns: Array<{ deviceId: string, name: string|null, deviceType: string|null }>
     */
    @ReactMethod
    fun getActiveSourcesWithInfo(params: ReadableMap, promise: Promise) {
        val metricKey = params.getString("metricKey") ?: run {
            promise.reject("INVALID_PARAMS", "metricKey is required")
            return
        }
        val since = params.getDouble("startUtc").toLong()
        val until = params.getDouble("endUtc").toLong()

        scope.launch {
            try {
                val dao = BoracleDatabase.getHealthObservationDao(reactContext)

                Log.d(TAG, "getActiveSourcesWithInfo: key=$metricKey since=$since until=$until")

                val sources = dao.getActiveSourcesWithInfo(metricKey, since, until)

                Log.d(TAG, "getActiveSourcesWithInfo: got ${sources.size} sources")

                val result = Arguments.createArray()
                for (src in sources) {
                    result.pushMap(Arguments.createMap().apply {
                        putString("deviceId", src.deviceId)
                        putString("name", src.name ?: src.deviceId) // Fallback to deviceId if name is null
                        putString("deviceType", src.deviceType)
                    })
                }

                promise.resolve(result)

            } catch (e: Exception) {
                Log.e(TAG, "getActiveSourcesWithInfo failed", e)
                promise.reject("SOURCES_ERROR", e.message, e)
            }
        }
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // FEATURE 3a: getHistorySummary
    // ═════════════════════════════════════════════════════════════════════════════

    /**
     * getHistorySummary(params: {
     *   metricKey: string,
     *   mode: string,       // "DAY" | "WEEK" | "MONTH" | "YEAR"
     *   startUtc: number,   // UTC milliseconds
     *   endUtc: number,     // UTC milliseconds
     * }) -> Promise<HistorySummaryData>
     *
     * HistorySummaryData = {
     *   since: number,
     *   until: number,
     *   mode: string,
     *   metricKey: string,
     *   blocks: Array<{ timeBlock: string, timestamp: number, min: number, max: number, avg: number, count: number }>
     * }
     *
     * Luật: CHỈ canonical = 1
     *
     * DAY mode:   Trả về 24 giờ
     * WEEK mode:  Trả về 7 ngày
     * MONTH mode: Trả về các ngày trong tháng
     * YEAR mode:  Trả về 12 tháng
     */
    @ReactMethod
    fun getHistorySummary(params: ReadableMap, promise: Promise) {
        val metricKey = params.getString("metricKey") ?: run {
            promise.reject("INVALID_PARAMS", "metricKey is required")
            return
        }
        val modeStr = params.getString("mode") ?: run {
            promise.reject("INVALID_PARAMS", "mode is required")
            return
        }
        // JS gửi UTC milliseconds trực tiếp
        val since = params.getDouble("startUtc").toLong()
        val until = params.getDouble("endUtc").toLong()

        val mode = try {
            ChartMode.valueOf(modeStr.uppercase())
        } catch (e: Exception) {
            promise.reject("INVALID_MODE", "mode must be DAY|WEEK|MONTH|YEAR")
            return
        }

        scope.launch {
            try {
                val dao = BoracleDatabase.getHealthObservationDao(reactContext)

                Log.d(TAG, "getHistorySummary: key=$metricKey mode=$mode since=$since until=$until")

                val rawPoints = when (mode) {
                    ChartMode.DAY   -> dao.getHistorySummaryDay(metricKey, since, until)
                    ChartMode.WEEK  -> dao.getHistorySummaryWeek(metricKey, since, until)
                    ChartMode.MONTH -> dao.getHistorySummaryMonth(metricKey, since, until)
                    ChartMode.YEAR  -> dao.getHistorySummaryYear(metricKey, since, until)
                }

                val ictTimezone = TimeZone.getTimeZone("Asia/Ho_Chi_Minh")
                val dateFormat = when (mode) {
                    ChartMode.DAY   -> SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).apply { timeZone = ictTimezone }
                    ChartMode.WEEK,
                    ChartMode.MONTH -> SimpleDateFormat("yyyy-MM-dd", Locale.US).apply { timeZone = ictTimezone }
                    ChartMode.YEAR  -> SimpleDateFormat("yyyy-MM", Locale.US).apply { timeZone = ictTimezone }
                }

                val blocks = Arguments.createArray()
                for (pt in rawPoints) {
                    val blockTs = try {
                        pt.timeBlock?.let { dateFormat.parse(it)?.time } ?: 0L
                    } catch (e: Exception) { 0L }

                    if (blockTs < since) {
                        Log.d(TAG, "  SKIP block: timeBlock=${pt.timeBlock} ts=$blockTs < since=$since")
                        continue
                    }

                    blocks.pushMap(Arguments.createMap().apply {
                        putString("timeBlock", pt.timeBlock ?: "")
                        putDouble("timestamp", blockTs.toDouble())
                        putDouble("min", pt.minValue ?: 0.0)
                        putDouble("max", pt.maxValue ?: 0.0)
                        putDouble("avg", pt.avgValue ?: 0.0)
                        putInt("count", pt.count ?: 0)
                    })
                }

                val result = Arguments.createMap().apply {
                    putDouble("since", since.toDouble())
                    putDouble("until", until.toDouble())
                    putString("mode", modeStr.uppercase())
                    putString("metricKey", metricKey)
                    putArray("blocks", blocks)
                }

                Log.d(TAG, "getHistorySummary: resolved ${rawPoints.size} blocks")
                promise.resolve(result)

            } catch (e: Exception) {
                Log.e(TAG, "getHistorySummary failed", e)
                promise.reject("HISTORY_SUMMARY_ERROR", e.message, e)
            }
        }
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // FEATURE 3b: getHistoryDetail
    // ═════════════════════════════════════════════════════════════════════════════

    /**
     * getHistoryDetail(params: {
     *   metricKey: string,
     *   blockTimestamp: number,  // Timestamp của block (giờ/ngày/tháng)
     *   mode: string,            // "DAY" | "WEEK" | "MONTH" | "YEAR"
     * }) -> Promise<HistoryDetailData>
     *
     * HistoryDetailData = {
     *   blockTimestamp: number,
     *   blockEnd: number,       // Timestamp kết thúc block
     *   mode: string,
     *   metricKey: string,
     *   records: Array<{
     *     observationId: string,
     *     deviceId: string,
     *     value: string,
     *     unit: string|null,
     *     capturedAt: number,
     *     sourcePriority: number,
     *     isManual: boolean,
     *     resolutionStatus: string
     *   }>
     * }
     *
     * Luật: CHỈ canonical = 1
     */
    @ReactMethod
    fun getHistoryDetail(params: ReadableMap, promise: Promise) {
        val metricKey = params.getString("metricKey") ?: run {
            promise.reject("INVALID_PARAMS", "metricKey is required")
            return
        }
        val blockTimestamp = params.getDouble("blockTimestamp").toLong()
        val modeStr = params.getString("mode") ?: run {
            promise.reject("INVALID_PARAMS", "mode is required")
            return
        }

        val mode = try {
            ChartMode.valueOf(modeStr.uppercase())
        } catch (e: Exception) {
            promise.reject("INVALID_MODE", "mode must be DAY|WEEK|MONTH|YEAR")
            return
        }

        scope.launch {
            try {
                val dao = BoracleDatabase.getHealthObservationDao(reactContext)

                // Tính blockEnd từ mode
                val cal = Calendar.getInstance().apply { timeInMillis = blockTimestamp }
                val blockEnd = when (mode) {
                    ChartMode.DAY   -> { cal.add(Calendar.HOUR_OF_DAY, 1); cal.timeInMillis }
                    ChartMode.WEEK  -> { cal.add(Calendar.DAY_OF_MONTH, 1); cal.timeInMillis }
                    ChartMode.MONTH -> { cal.add(Calendar.DAY_OF_MONTH, 1); cal.timeInMillis }
                    ChartMode.YEAR  -> { cal.add(Calendar.MONTH, 1); cal.timeInMillis }
                }

                Log.d(TAG, "getHistoryDetail: key=$metricKey block=$blockTimestamp-$blockEnd mode=$mode")

                val records = dao.getHistoryDetail(metricKey, blockTimestamp, blockEnd)

                val recordsArray = Arguments.createArray()
                for (obs in records) {
                    recordsArray.pushMap(Arguments.createMap().apply {
                        putString("observationId", obs.observationId)
                        putString("deviceId", obs.deviceId)
                        putString("value", obs.value)
                        putString("unit", obs.unit)
                        putDouble("capturedAt", obs.capturedAt.toDouble())
                        putInt("sourcePriority", obs.sourcePriority)
                        putBoolean("isManual", obs.deviceId == "MANUAL_ENTRY")
                        putString("resolutionStatus", obs.resolutionStatus)
                    })
                }

                val result = Arguments.createMap().apply {
                    putDouble("blockTimestamp", blockTimestamp.toDouble())
                    putDouble("blockEnd", blockEnd.toDouble())
                    putString("mode", modeStr.uppercase())
                    putString("metricKey", metricKey)
                    putArray("records", recordsArray)
                }

                Log.d(TAG, "getHistoryDetail: resolved ${records.size} records")
                promise.resolve(result)

            } catch (e: Exception) {
                Log.e(TAG, "getHistoryDetail failed", e)
                promise.reject("HISTORY_DETAIL_ERROR", e.message, e)
            }
        }
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // FEATURE 4: updateManualEntry
    // ═════════════════════════════════════════════════════════════════════════════

    /**
     * updateManualEntry(params: {
     *   observationId: string,
     *   newValue: string,
     *   newUnit: string|null,
     *   newTimestamp: number
     * }) -> Promise<{ success: boolean, rowsUpdated: number }>
     *
     * Chỉ cho phép update manual entries (device_id = 'MANUAL_ENTRY').
     * Nếu không phải manual entry -> reject.
     */
    @ReactMethod
    fun updateManualEntry(params: ReadableMap, promise: Promise) {
        val observationId = params.getString("observationId") ?: run {
            promise.reject("INVALID_PARAMS", "observationId is required")
            return
        }
        val newValue = params.getString("newValue") ?: run {
            promise.reject("INVALID_PARAMS", "newValue is required")
            return
        }
        val newUnit = if (params.hasKey("newUnit") && !params.isNull("newUnit")) {
            params.getString("newUnit")
        } else null
        val newTimestamp = params.getDouble("newTimestamp").toLong()

        scope.launch {
            try {
                val dao = BoracleDatabase.getHealthObservationDao(reactContext)

                // Kiểm tra có phải manual entry không
                val existingId = dao.isManualEntry(observationId)
                if (existingId == null) {
                    promise.reject("NOT_MANUAL_ENTRY", "observationId=$observationId is not a manual entry")
                    return@launch
                }

                Log.d(TAG, "updateManualEntry: id=$observationId value=$newValue timestamp=$newTimestamp")

                val rowsUpdated = dao.updateManualEntry(observationId, newValue, newUnit, newTimestamp)

                val result = Arguments.createMap().apply {
                    putBoolean("success", rowsUpdated > 0)
                    putInt("rowsUpdated", rowsUpdated)
                }

                Log.d(TAG, "updateManualEntry: success=$rowsUpdated")
                promise.resolve(result)

            } catch (e: Exception) {
                Log.e(TAG, "updateManualEntry failed", e)
                promise.reject("UPDATE_ERROR", e.message, e)
            }
        }
    }

    /**
     * deleteManualEntry(observationId: string) -> Promise<{ success: boolean, rowsUpdated: number }>
     */
    @ReactMethod
    fun deleteManualEntry(observationId: String, promise: Promise) {
        scope.launch {
            try {
                val dao = BoracleDatabase.getHealthObservationDao(reactContext)

                val existingId = dao.isManualEntry(observationId)
                if (existingId == null) {
                    promise.reject("NOT_MANUAL_ENTRY", "observationId=$observationId is not a manual entry")
                    return@launch
                }

                Log.d(TAG, "deleteManualEntry: id=$observationId")

                val rowsUpdated = dao.softDeleteManualEntry(observationId)

                val result = Arguments.createMap().apply {
                    putBoolean("success", rowsUpdated > 0)
                    putInt("rowsUpdated", rowsUpdated)
                }

                promise.resolve(result)

            } catch (e: Exception) {
                Log.e(TAG, "deleteManualEntry failed", e)
                promise.reject("DELETE_ERROR", e.message, e)
            }
        }
    }

    // ═════════════════════════════════════════════════════════════════════════════
    // FEATURE 5: insertManualEntry
    // ═════════════════════════════════════════════════════════════════════════════

    /**
     * insertManualEntry(params: {
     *   metricKey: string,
     *   value: string,
     *   unit: string|null,
     *   timestamp: number
     * }) => Promise<{ observationId: string }>
     *
     * Insert 1 manual entry vào Room với is_canonical = 1
     */
    @ReactMethod
    fun insertManualEntry(params: ReadableMap, promise: Promise) {
        val metricKey = params.getString("metricKey") ?: run {
            promise.reject("INVALID_PARAMS", "metricKey is required")
            return
        }
        val value = params.getString("value") ?: run {
            promise.reject("INVALID_PARAMS", "value is required")
            return
        }
        val unit = if (params.hasKey("unit") && !params.isNull("unit")) params.getString("unit") else null
        val timestamp = params.getDouble("timestamp").toLong()

        scope.launch {
            try {
                val observationId = "manual_${System.currentTimeMillis()}_${UUID.randomUUID().toString().take(8)}"

                val entity = HealthObservationEntity(
                    observationId = observationId,
                    deviceId = "MANUAL_ENTRY",
                    rawRef = null,
                    envelopeId = null,
                    metricKey = metricKey,
                    valueType = "numeric",
                    value = value,
                    unit = unit,
                    capturedAt = timestamp,
                    syncStatus = 0,
                    createdAt = System.currentTimeMillis(),
                    sourcePriority = 4,
                    confidenceScore = 1.0,
                    isCanonical = 1,
                    resolutionStatus = "canonical",
                    resolutionReason = "manual_entry",
                    resolutionBatchId = null,
                    spikeState = null
                )

                val repo = HealthDataRepository.getInstance(reactContext)
                val count = repo.insertObservations(listOf(entity))

                Log.d(TAG, "insertManualEntry: id=$observationId count=$count")

                val result = Arguments.createMap().apply {
                    putString("observationId", observationId)
                    putBoolean("success", count > 0)
                }

                promise.resolve(result)

            } catch (e: Exception) {
                Log.e(TAG, "insertManualEntry failed", e)
                promise.reject("INSERT_ERROR", e.message, e)
            }
        }
    }

    /**
     * Debug: In tất cả records trong health_observations, chỉ log (không trả về)
     */
    @ReactMethod
    fun debugPrintAllObservations(promise: Promise) {
        scope.launch {
            try {
                val dao = BoracleDatabase.getHealthObservationDao(reactContext)
                val allObs = dao.getAllObservationsSync()

                Log.d(TAG, "========== DEBUG: ALL OBSERVATIONS (${allObs.size} records) ==========")
                Log.d(TAG, "Local timezone: ${TimeZone.getDefault().id}")

                val dateFormat = SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).apply {
                    timeZone = TimeZone.getDefault()
                }
                val utcDateFormat = SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).apply {
                    timeZone = TimeZone.getTimeZone("UTC")
                }

                for (obs in allObs) {
                    val localTime = dateFormat.format(Date(obs.capturedAt))
                    val utcTime = utcDateFormat.format(Date(obs.capturedAt))
                    Log.d(TAG, "  id=${obs.observationId.take(8)} capturedAt=$localTime (UTC:$utcTime) value=${obs.value} metric=${obs.metricKey} canonical=${obs.isCanonical} device=${obs.deviceId}")
                }
                Log.d(TAG, "========== END DEBUG ==========")

                promise.resolve(allObs.size)
            } catch (e: Exception) {
                Log.e(TAG, "debugPrintAllObservations failed", e)
                promise.reject("DEBUG_ERROR", e.message, e)
            }
        }
    }
}
