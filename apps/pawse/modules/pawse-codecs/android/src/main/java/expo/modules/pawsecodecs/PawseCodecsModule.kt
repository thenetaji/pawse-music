package expo.modules.pawsecodecs

import android.media.MediaCodecInfo
import android.media.MediaCodecList
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class PawseCodecsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PawseCodecs")

    Constant("hardwareAv1") { hardwareAv1() }
  }

  private fun hardwareAv1(): Boolean =
    runCatching {
      MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos.any { codec ->
        !codec.isEncoder && isHardware(codec) &&
          codec.supportedTypes.any { it.equals(AV1, ignoreCase = true) } &&
          codec.getCapabilitiesForType(AV1).videoCapabilities?.areSizeAndRateSupported(3840, 2160, 30.0) == true
      }
    }.getOrDefault(false)

  // Before Android 10 only the name tells Google's software decoders apart.
  private fun isHardware(codec: MediaCodecInfo): Boolean =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) codec.isHardwareAccelerated
    else !codec.name.startsWith("OMX.google.") && !codec.name.startsWith("c2.android.")

  private companion object {
    const val AV1 = "video/av01"
  }
}
