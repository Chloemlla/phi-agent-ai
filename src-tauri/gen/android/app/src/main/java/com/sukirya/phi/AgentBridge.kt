package com.sukirya.phi

import android.content.Context
import java.lang.ref.WeakReference

/** JNI bridge loaded through the application's class loader, never FindClass. */
object AgentBridge {
  private var activity = WeakReference<MainActivity>(null)

  @Synchronized
  fun attach(value: MainActivity) {
    activity = WeakReference(value)
  }

  @Synchronized
  fun detach(value: MainActivity) {
    if (activity.get() === value) activity.clear()
  }

  @JvmStatic
  @Synchronized
  fun recentPhotos(request: Boolean): String {
    val current = activity.get() ?: return "{\"authorized\":false,\"photos\":[]}"
    return RecentPhotos.read(current, request)
  }

  @JvmStatic
  @Synchronized
  fun backgroundAgentApp() {
    checkNotNull(activity.get()) { "No active Android Activity" }.backgroundAgentApp()
  }

  @JvmStatic
  @Synchronized
  fun prepareAgentWork(context: Context, channel: String, text: String, stop: String) {
    AgentWork.prepare(context, channel, text, stop)
    // Notification permission is best effort; it must not leak the reservation.
    try {
      activity.get()?.requestAgentNotifications()
    } catch (error: RuntimeException) {
      android.util.Log.w("PhiAgentWork", "notification permission request failed", error)
    }
  }

  @JvmStatic
  fun releaseAgentWork() {
    AgentWork.release()
  }

  @JvmStatic
  fun setAgentRun(id: String, active: Boolean) {
    AgentWork.setRun(id, active)
  }
}
