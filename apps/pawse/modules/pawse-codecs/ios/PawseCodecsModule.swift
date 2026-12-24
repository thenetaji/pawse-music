import CoreMedia
import ExpoModulesCore
import VideoToolbox

public class PawseCodecsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PawseCodecs")

    Constant("hardwareAv1") { VTIsHardwareDecodeSupported(kCMVideoCodecType_AV1) }
  }
}
