package com.sukirya.phi

import android.graphics.Color
import android.os.Bundle
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.core.view.WindowCompat

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    // The v1 UI is light-only. Edge-to-edge leaves the bars transparent, so the
    // icon appearance must be pinned to light regardless of the system theme.
    window.statusBarColor = Color.TRANSPARENT
    window.navigationBarColor = Color.TRANSPARENT
    WindowCompat.getInsetsController(window, window.decorView).apply {
      isAppearanceLightStatusBars = true
      isAppearanceLightNavigationBars = true
    }
  }

  // JNI entry points; R8 keep rules preserve their names.
  fun backgroundAgentApp() {
    runOnUiThread { moveTaskToBack(true) }
  }

  fun prepareAgentWork(channel: String, text: String, stop: String) {
    AgentWork.prepare(this, channel, text, stop)
    // Notification permission is not required to run an FGS, but without it
    // Android 13+ hides the drawer notification and its stop action.
    runOnUiThread {
      if (android.os.Build.VERSION.SDK_INT >= 33 &&
          checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) !=
            android.content.pm.PackageManager.PERMISSION_GRANTED) {
        val prefs = getSharedPreferences("agent-notifications", MODE_PRIVATE)
        if (!prefs.getBoolean("asked", false)) {
          prefs.edit().putBoolean("asked", true).apply()
          requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS), 1002)
        }
      }
    }
  }

  fun releaseAgentWork() {
    AgentWork.release()
  }

  fun setAgentRun(id: String, active: Boolean) {
    AgentWork.setRun(id, active)
  }

  override fun onResume() {
    super.onResume()
    android.util.Log.i("PhiLifecycle", "resume pid=${android.os.Process.myPid()}")
  }

  override fun onStop() {
    android.util.Log.i("PhiLifecycle", "stop pid=${android.os.Process.myPid()}")
    super.onStop()
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    // The app is a fixed workspace, not a document: pinch zooming only
    // misaligns the shell. Accessibility text scaling is unaffected.
    webView.settings.setSupportZoom(false)
    webView.settings.builtInZoomControls = false
    webView.settings.displayZoomControls = false
  }
}
