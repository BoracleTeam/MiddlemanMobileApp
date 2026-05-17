package com.sangquangnqs.BoracleApp.ble

import android.content.Context
import android.util.Log

/**
 * Detect if app is running in Expo Go / Dev mode
 */
object ExpoModeDetector {
    private const val TAG = "ExpoModeDetector"
    
    // Known Expo Go / Development package names
    private val EXPO_PACKAGES = setOf(
        "host.exp.exponent",        // Expo Go
        "com.facebook.hermes",      // Hermes debugger
        "com.facebook.react.devsupport" // Dev support
    )
    
    /**
     * Check if running in Expo Go or development mode
     */
    fun isExpoGoMode(context: Context): Boolean {
        val packageName = context.packageName
        val isExpoPackage = EXPO_PACKAGES.contains(packageName)
        
        Log.d(TAG, "Package: $packageName, isExpoGo: $isExpoPackage")
        
        // Also check for dev settings
        val isDebuggable = (context.applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0
        Log.d(TAG, "Debuggable: $isDebuggable")
        
        // Expo Go typically has these characteristics
        if (packageName == "host.exp.exponent") {
            Log.d(TAG, "Running in Expo Go mode")
            return true
        }
        
        // Hermes debugger mode
        if (isDebuggable && packageName.contains("hermes")) {
            Log.d(TAG, "Running with Hermes debugger")
            return true
        }
        
        Log.d(TAG, "Running in standalone/production mode")
        return false
    }
    
    /**
     * Get recommended write mode based on environment
     */
    fun getWriteMode(context: Context): WriteMode {
        return if (isExpoGoMode(context)) {
            WriteMode.BRIDGE_TO_JS
        } else {
            WriteMode.NATIVE_DIRECT
        }
    }
    
    enum class WriteMode {
        NATIVE_DIRECT,  // Standalone: Native inserts directly to SQLite
        BRIDGE_TO_JS    // Expo Go: Native sends to Bridge, JS inserts to Expo SQLite
    }
}
