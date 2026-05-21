package com.sangquangnqs.BoracleApp

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

/**
 * VitalsChartPackage - React Native Package cho VitalsChartModule
 *
 * Đăng ký:
 * - VitalsChartModule: Native bridge cho Chart Downsampling & History
 */
class VitalsChartPackage : ReactPackage {

    override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> {
        return listOf(
            VitalsChartModule(reactContext)
        )
    }

    override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> {
        return emptyList()
    }
}
