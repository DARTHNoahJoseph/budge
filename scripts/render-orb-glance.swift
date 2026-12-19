// Draws the still orb Budge hands to iOS for the Live Activity and the widget (they can't animate): the B in Rubik
// Black on a soft round glow, the five wordmark dots caught mid-orbit. One image for light, one for dark.
// Run: swift scripts/render-orb-glance.swift <Rubik_900Black.ttf> <out-dir>   (or just: npm run orb:glance)
import AppKit
import CoreText

let args = CommandLine.arguments
guard args.count == 3 else { print("usage: render-orb-glance.swift <font.ttf> <out-dir>"); exit(1) }
let fontURL = URL(fileURLWithPath: args[1]) as CFURL
CTFontManagerRegisterFontsForURL(fontURL, .process, nil)
let px: CGFloat = 144

func hex(_ s: String, _ a: CGFloat = 1) -> NSColor {
  let v = Int(s.dropFirst(), radix: 16)!
  return NSColor(srgbRed: CGFloat((v >> 16) & 255) / 255, green: CGFloat((v >> 8) & 255) / 255, blue: CGFloat(v & 255) / 255, alpha: a)
}

// palette.ts CHARACTER, in the orb's order (nudge, mudge, budge, hudge, judge)
let dotColors = ["#C9962E", "#3FAE58", "#1E8F76", "#1FA6C9", "#C9453A"]
// A frozen moment of the orbit: angle (degrees, clockwise from 12) and how far out (fraction of the half-size).
let dots: [(CGFloat, CGFloat)] = [(-60, 0.80), (20, 0.84), (95, 0.78), (165, 0.82), (240, 0.80)]

func render(teal: String, name: String, dir: String) {
  let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(px), pixelsHigh: Int(px), bitsPerSample: 8,
                             samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
  NSGraphicsContext.saveGraphicsState()
  let ctx = NSGraphicsContext(bitmapImageRep: rep)!
  NSGraphicsContext.current = ctx
  let cg = ctx.cgContext
  let c = CGPoint(x: px / 2, y: px / 2)

  // The round glow: fades to nothing before its edge (no rim).
  let stops: [(CGFloat, CGFloat)] = [(0, 0.40), (0.3, 0.24), (0.6, 0.08), (0.9, 0)]
  let grad = CGGradient(colorsSpace: CGColorSpace(name: CGColorSpace.sRGB),
                        colors: stops.map { hex(teal, $0.1).cgColor } as CFArray, locations: stops.map { $0.0 })!
  cg.drawRadialGradient(grad, startCenter: c, startRadius: 0, endCenter: c, endRadius: px * 0.48, options: [])

  // The B.
  let font = NSFont(name: "Rubik-Black", size: px * 0.54) ?? NSFont.boldSystemFont(ofSize: px * 0.54)
  let b = NSAttributedString(string: "B", attributes: [.font: font, .foregroundColor: hex(teal)])
  let line = CTLineCreateWithAttributedString(b)
  let bounds = CTLineGetBoundsWithOptions(line, .useGlyphPathBounds)
  cg.textPosition = CGPoint(x: c.x - bounds.midX, y: c.y - bounds.midY)
  CTLineDraw(line, cg)

  // The five dots.
  let r = px * 0.055
  for (i, d) in dots.enumerated() {
    let a = d.0 * .pi / 180
    let p = CGPoint(x: c.x + sin(a) * d.1 * px / 2, y: c.y + cos(a) * d.1 * px / 2 * 0.86)
    cg.setFillColor(hex(dotColors[i]).cgColor)
    cg.fillEllipse(in: CGRect(x: p.x - r, y: p.y - r, width: r * 2, height: r * 2))
  }
  NSGraphicsContext.restoreGraphicsState()
  try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: "\(dir)/\(name)"))
}

render(teal: "#1E8F76", name: "orb-glance-light.png", dir: args[2])
render(teal: "#5FD4BC", name: "orb-glance-dark.png", dir: args[2])
print("ok")
