package com.sukirya.phi

import android.graphics.Color
import android.os.Bundle
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.core.view.WindowCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsAnimationCompat

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    AgentBridge.attach(this)
    // The v1 UI is light-only. Edge-to-edge leaves the bars transparent, so the
    // icon appearance must be pinned to light regardless of the system theme.
    window.statusBarColor = Color.TRANSPARENT
    window.navigationBarColor = Color.TRANSPARENT
    WindowCompat.getInsetsController(window, window.decorView).apply {
      isAppearanceLightStatusBars = true
      isAppearanceLightNavigationBars = true
    }
  }

  // Called through AgentBridge; only the bridge is addressed by JNI name.
  fun backgroundAgentApp() {
    runOnUiThread { moveTaskToBack(true) }
  }

  fun requestAgentNotifications() {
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

  override fun onDestroy() {
    AgentBridge.detach(this)
    super.onDestroy()
  }

  override fun onResume() {
    super.onResume()
    android.util.Log.i("PhiLifecycle", "resume pid=${android.os.Process.myPid()}")
  }

  override fun onStop() {
    android.util.Log.i("PhiLifecycle", "stop pid=${android.os.Process.myPid()}")
    super.onStop()
  }

  override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
    super.onRequestPermissionsResult(requestCode, permissions, grantResults)
    if (requestCode == RecentPhotos.REQUEST) {
      galleryWebView?.evaluateJavascript("window.dispatchEvent(new Event('phi-photos'));", null)
    }
  }

  private var galleryWebView: WebView? = null

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    galleryWebView = webView
    // The app is a fixed workspace, not a document: pinch zooming only
    // misaligns the shell. Accessibility text scaling is unaffected.
    webView.settings.setSupportZoom(false)
    webView.settings.builtInZoomControls = false
    webView.settings.displayZoomControls = false
    fun publishViewport(insets: WindowInsetsCompat) {
      val location = IntArray(2)
      webView.getLocationOnScreen(location)
      val ime = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
      val keyboard = ime > 0
      // Window metrics include the IME area even with adjustResize. Using an
      // already-resized decor height here would subtract the keyboard twice.
      val windowHeight = if (android.os.Build.VERSION.SDK_INT >= 30)
        windowManager.currentWindowMetrics.bounds.height() else {
          val metrics = android.util.DisplayMetrics()
          @Suppress("DEPRECATION")
          windowManager.defaultDisplay.getRealMetrics(metrics)
          metrics.heightPixels
        }
      val bottom = if (keyboard) windowHeight - ime else windowHeight
      val height = (minOf(webView.height, bottom - location[1]).coerceAtLeast(1) /
        webView.resources.displayMetrics.density)
      if (webView.url == null) return
      webView.evaluateJavascript(
        "window.__PHI_VIEWPORT__={height:$height,keyboard:$keyboard};" +
          "window.dispatchEvent(new Event('phi-viewport'));", null)
    }
    // Keep Tao's own insets listener intact: observe the WebView instead of
    // replacing the root listener. Progress updates track the IME animation.
    ViewCompat.setOnApplyWindowInsetsListener(webView) { _, insets ->
      publishViewport(insets)
      insets
    }
    ViewCompat.setWindowInsetsAnimationCallback(webView,
      object : WindowInsetsAnimationCompat.Callback(DISPATCH_MODE_CONTINUE_ON_SUBTREE) {
        override fun onProgress(insets: WindowInsetsCompat,
          runningAnimations: MutableList<WindowInsetsAnimationCompat>): WindowInsetsCompat {
          publishViewport(insets)
          return insets
        }
      })
    webView.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ ->
      ViewCompat.getRootWindowInsets(webView)?.let { publishViewport(it) }
    }
    ViewCompat.requestApplyInsets(webView)
  }
}
