import SwiftUI

/// The pet's pose comes from the song's state, so it changes only when Pawse sends an update.
enum PetMood {
  case groove, sleep, happy

  init(_ state: PawseState) {
    if !state.isPlaying {
      self = .sleep
    } else if state.liked == true {
      self = .happy
    } else {
      self = .groove
    }
  }
}

private func furColor(_ hex: String?, _ k: Double, lift: Double = 0) -> Color {
  var c = (0.545, 0.424, 0.839)
  if let hex, hex.count == 7, hex.first == "#", let v = UInt32(hex.dropFirst(), radix: 16) {
    c = (Double((v >> 16) & 0xFF) / 255, Double((v >> 8) & 0xFF) / 255, Double(v & 0xFF) / 255)
  }
  let f = { (x: Double) in min(1, x * k + (1 - x * k) * lift) }
  return Color(red: f(c.0), green: f(c.1), blue: f(c.2))
}

/// Points of a 100 x 100 box, scaled to the view.
private struct Unit {
  let s: CGFloat
  func p(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: x * s / 100, y: y * s / 100) }
  func r(_ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat) -> CGRect {
    CGRect(x: x * s / 100, y: y * s / 100, width: w * s / 100, height: h * s / 100)
  }
}

private struct PetPath: Shape {
  let draw: (inout Path, Unit) -> Void
  func path(in rect: CGRect) -> Path {
    var path = Path()
    draw(&path, Unit(s: min(rect.width, rect.height)))
    return path
  }
}

private let eyeGlow = Color(red: 0.902, green: 0.961, blue: 0.604)
private let earPink = Color(red: 0.957, green: 0.545, blue: 0.659)

/// The island pet's head, the same cat or mouse as the in-app one, posed by the song.
struct PetHead: View {
  let kind: String
  let fur: String?
  let mood: PetMood
  let size: CGFloat
  /// The heart or z beside the head; off where it would run into text.
  var accessory = true

  private var mouse: Bool { kind == "mouse" }

  var body: some View {
    let shade = LinearGradient(
      colors: [furColor(fur, 1, lift: 0.35), furColor(fur, 1), furColor(fur, 0.55)],
      startPoint: .top, endPoint: .bottom)
    ZStack {
      ears.fill(shade)
      innerEars.fill(earPink.opacity(mouse ? 0.9 : 0.75))
      PetPath { p, u in
        p.addEllipse(in: mouse ? u.r(18, 30, 64, 62) : u.r(10, 24, 80, 68))
      }
      .fill(shade)
      eyes
      PetPath { p, u in
        if mouse {
          p.addEllipse(in: u.r(46, 70, 8, 7))
        } else {
          p.move(to: u.p(45, 68))
          p.addLine(to: u.p(55, 68))
          p.addLine(to: u.p(50, 74))
          p.closeSubpath()
        }
      }
      .fill(earPink)
      if accessory && mood == .happy {
        Image(systemName: "heart.fill")
          .font(.system(size: size * 0.3, weight: .bold))
          .foregroundStyle(earPink)
          .offset(x: size * 0.42, y: -size * 0.36)
          .transition(.scale.combined(with: .opacity))
      } else if accessory && mood == .sleep {
        Text(verbatim: "z")
          .font(.system(size: size * 0.3, weight: .heavy, design: .rounded))
          .foregroundStyle(.white.opacity(0.7))
          .offset(x: size * 0.42, y: -size * 0.34)
          .transition(.opacity)
      }
    }
    .frame(width: size, height: size)
    .animation(.spring(duration: 0.5, bounce: 0.35), value: mood)
    .accessibilityHidden(true)
  }

  private var ears: PetPath {
    PetPath { p, u in
      if mouse {
        p.addEllipse(in: u.r(2, 10, 38, 38))
        p.addEllipse(in: u.r(60, 10, 38, 38))
      } else {
        p.move(to: u.p(14, 44))
        p.addLine(to: u.p(22, 4))
        p.addLine(to: u.p(46, 28))
        p.closeSubpath()
        p.move(to: u.p(86, 44))
        p.addLine(to: u.p(78, 4))
        p.addLine(to: u.p(54, 28))
        p.closeSubpath()
      }
    }
  }

  private var innerEars: PetPath {
    PetPath { p, u in
      if mouse {
        p.addEllipse(in: u.r(10, 18, 22, 22))
        p.addEllipse(in: u.r(68, 18, 22, 22))
      } else {
        p.move(to: u.p(21, 36))
        p.addLine(to: u.p(25, 14))
        p.addLine(to: u.p(38, 28))
        p.closeSubpath()
        p.move(to: u.p(79, 36))
        p.addLine(to: u.p(75, 14))
        p.addLine(to: u.p(62, 28))
        p.closeSubpath()
      }
    }
  }

  @ViewBuilder private var eyes: some View {
    let left: CGFloat = mouse ? 38 : 35
    let right: CGFloat = mouse ? 62 : 65
    let y: CGFloat = mouse ? 56 : 54
    switch mood {
    case .groove:
      if mouse {
        PetPath { p, u in
          p.addEllipse(in: u.r(left - 6, y - 6, 12, 12))
          p.addEllipse(in: u.r(right - 6, y - 6, 12, 12))
        }
        .fill(Color.black.opacity(0.85))
        PetPath { p, u in
          p.addEllipse(in: u.r(left - 3, y - 4, 4, 4))
          p.addEllipse(in: u.r(right - 3, y - 4, 4, 4))
        }
        .fill(.white)
      } else {
        PetPath { p, u in
          p.addEllipse(in: u.r(left - 9, y - 9, 18, 18))
          p.addEllipse(in: u.r(right - 9, y - 9, 18, 18))
        }
        .fill(eyeGlow)
        .shadow(color: eyeGlow.opacity(0.8), radius: size * 0.06)
        PetPath { p, u in
          p.addEllipse(in: u.r(left - 2.5, y - 8, 5, 16))
          p.addEllipse(in: u.r(right - 2.5, y - 8, 5, 16))
        }
        .fill(Color.black.opacity(0.85))
      }
    case .sleep, .happy:
      // Sleep curves the lids down; happy curves them up, like ^ ^.
      let up = mood == .happy
      PetPath { p, u in
        for x in [left, right] {
          p.move(to: u.p(x - 8, y + (up ? 3 : -2)))
          p.addQuadCurve(to: u.p(x + 8, y + (up ? 3 : -2)), control: u.p(x, y + (up ? -8 : 7)))
        }
      }
      .stroke(Color.black.opacity(0.8), style: StrokeStyle(lineWidth: size * 0.05, lineCap: .round))
    }
  }
}

/// The pet sitting on the artwork's corner, when one is chosen.
struct PetCorner: View {
  let state: PawseState
  let size: CGFloat

  var body: some View {
    if let pet = state.pet {
      PetHead(kind: pet, fur: state.fur, mood: PetMood(state), size: size, accessory: false)
        .offset(x: size * 0.25, y: size * 0.3)
    }
  }
}
