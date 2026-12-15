package expo.modules.pawseisland

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.lang.ref.WeakReference
import java.util.Locale

class PawseIslandModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  @Volatile private var listening = false
  private var otherAudio: OtherAudioWatch? = null

  override fun definition() = ModuleDefinition {
    Name("PawseIsland")

    Events("onAction", "onOtherAudio")

    OnCreate { instance = WeakReference(this@PawseIslandModule) }

    OnDestroy {
      if (instance?.get() === this@PawseIslandModule) instance = null
      otherAudio?.stop()
      otherAudio = null
    }

    OnStartObserving("onAction") { listening = true }

    OnStopObserving("onAction") { listening = false }

    Function<Boolean>("hasOverlayPermission") { IslandPill.canDraw(context) }

    Function<String>("manufacturer") { Build.MANUFACTURER.orEmpty().lowercase(Locale.ROOT) }
    // The camera cutout at the top of the screen in dp, so the in-app pet can sit on it; null without one.
    Function("cutout") {
      val activity = appContext.currentActivity ?: return@Function null
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return@Function null
      val rect = activity.window.decorView.rootWindowInsets?.displayCutout?.boundingRects
        ?.firstOrNull { it.top == 0 } ?: return@Function null
      val d = activity.resources.displayMetrics.density
      mapOf(
        "x" to rect.left / d,
        "y" to rect.top / d,
        "width" to rect.width() / d,
        "height" to rect.height() / d,
      )
    }

    AsyncFunction<Boolean>("requestOverlayPermission") {
      Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
        launch(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:${context.packageName}")))
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("show") { state: PillState -> Island.show(context, state.toSnapshot()) }

    AsyncFunction("update") { state: PillState -> Island.update(context, state.toSnapshot()) }

    AsyncFunction<Unit>("hide") { Island.hide() }

    AsyncFunction<Boolean>("openBatterySettings") { openBatterySettings() }.runOnQueue(Queues.MAIN)

    // Emits onOtherAudio { playing, count } whenever the number of active media players changes (Pawse's own included).
    Function<Unit>("startOtherAudioWatch") { otherAudioWatch().start() }

    Function<Unit>("stopOtherAudioWatch") { otherAudio?.stop() }

    Function<Int>("otherAudioCount") { otherAudioWatch().count() }

    // Square, bar-free JPEG in the cache dir for the Now Playing art; works off the shared module queue.
    AsyncFunction("squareArtwork") { urls: List<String>, px: Int, promise: Promise ->
      Artwork.square(context, urls, px) { promise.resolve(it) }
    }
  }

  private fun otherAudioWatch(): OtherAudioWatch =
    otherAudio ?: OtherAudioWatch(context) { n ->
      try {
        sendEvent("onOtherAudio", mapOf("playing" to (n > 0), "count" to n))
      } catch (_: Throwable) {}
    }.also { otherAudio = it }

  /** Opens the vendor autostart screen where there is one, else the system battery list. */
  private fun openBatterySettings(): Boolean {
    val vendor = Build.MANUFACTURER.orEmpty().lowercase(Locale.ROOT)
    val pkg = context.packageName
    val candidates = mutableListOf<Intent>()
    fun component(p: String, c: String) = candidates.add(Intent().setComponent(ComponentName(p, c)))
    when {
      vendor.contains("xiaomi") || vendor.contains("redmi") || vendor.contains("poco") -> {
        candidates.add(
          Intent("miui.intent.action.APP_PERM_EDITOR")
            .setClassName("com.miui.securitycenter", "com.miui.permcenter.permissions.PermissionsEditorActivity")
            .putExtra("extra_pkgname", pkg)
        )
        component("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity")
      }
      vendor.contains("oppo") || vendor.contains("realme") || vendor.contains("oneplus") -> {
        component("com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity")
        component("com.coloros.safecenter", "com.coloros.safecenter.startupapp.StartupAppListActivity")
        component("com.oppo.safe", "com.oppo.safe.permission.startup.StartupAppListActivity")
      }
      vendor.contains("vivo") || vendor.contains("iqoo") -> {
        component("com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity")
        component("com.iqoo.secure", "com.iqoo.secure.ui.phoneoptimize.BgStartUpManager")
      }
    }
    candidates.add(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
    candidates.add(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$pkg")))
    return candidates.any { launch(it) }
  }

  private fun launch(intent: Intent): Boolean {
    val activity = appContext.currentActivity
    return try {
      if (activity != null) {
        activity.startActivity(intent)
      } else {
        context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      }
      true
    } catch (_: Throwable) {
      false
    }
  }

  companion object {
    @Volatile private var instance: WeakReference<PawseIslandModule>? = null

    /** Sends a widget button to JS. False when no JS listener is alive. */
    fun emitAction(action: String): Boolean {
      val module = instance?.get() ?: return false
      if (!module.listening) return false
      return try {
        module.sendEvent("onAction", mapOf("action" to action))
        true
      } catch (_: Throwable) {
        false
      }
    }
  }
}
