// Make the Digital Albums icon from Frameloft's icon: keep its tile, colours and
// brackets, replace the circle with an open book (no spine line), keep the LA.
import AppKit
import CoreGraphics

let args = CommandLine.arguments
let src = args[1], out = args[2]
guard let img = NSImage(contentsOfFile: src),
      let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else { fatalError("can't read \(src)") }
let W = cg.width, H = cg.height
precondition(W == 1024 && H == 1024)
let cs = CGColorSpace(name: CGColorSpace.sRGB)!
let ctx = CGContext(data: nil, width: W, height: H, bitsPerComponent: 8, bytesPerRow: W * 4, space: cs,
                    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
ctx.draw(cg, in: CGRect(x: 0, y: 0, width: W, height: H))
let px = ctx.data!.bindMemory(to: UInt8.self, capacity: W * H * 4)
// Row 0 of the buffer is the top of the image.
func at(_ x: Int, _ y: Int) -> Int { (y * W + x) * 4 }

// 1. Lift the LA out of the circle as a mask (light strokes on the dark tile).
let cx = 510.0, cy = 510.0
var mask = [Float](repeating: 0, count: W * H)
var fg: Float = 0
for y in 330..<700 { for x in 330..<700 {
  let i = at(x, y); fg = max(fg, Float(px[i + 1]))
}}
for y in 0..<H {
  let bg = Float(px[at(270, y) + 1])
  for x in 0..<W {
    let d = hypot(Double(x) - cx, Double(y) - cy)
    guard d < 165 else { continue }
    let g = Float(px[at(x, y) + 1])
    mask[y * W + x] = max(0, min(1, (g - bg) / (fg - bg)))
  }
}
// The stroke colour of the brackets.
let stroke = (px[at(248, 300)], px[at(248, 300) + 1], px[at(248, 300) + 2])

// 2. Paint the middle of the tile back to its background (vertical gradient).
for y in 290..<735 {
  let b = at(270, y)
  for x in 290..<735 { let i = at(x, y); for k in 0..<4 { px[i + k] = px[b + k] } }
}

// 3. Open book, no spine line. Drawn in image coordinates (y down).
ctx.saveGState()
ctx.translateBy(x: 0, y: CGFloat(H)); ctx.scaleBy(x: 1, y: -1)
let book = CGMutablePath()
let sTop = 402.0, oTop = 352.0, oBot = 626.0, sBot = 676.0, half = 200.0, mid = 512.0
for side in [-1.0, 1.0] {
  let ox = mid + side * half
  book.move(to: CGPoint(x: mid, y: sTop))
  book.addCurve(to: CGPoint(x: ox, y: oTop),
                control1: CGPoint(x: mid + side * 52, y: sTop - 40),
                control2: CGPoint(x: mid + side * 132, y: oTop))
  book.addLine(to: CGPoint(x: ox, y: oBot))
  book.addCurve(to: CGPoint(x: mid, y: sBot),
                control1: CGPoint(x: ox - side * 80, y: oBot),
                control2: CGPoint(x: mid + side * 52, y: sBot - 40))
}
ctx.addPath(book)
ctx.setStrokeColor(CGColor(srgbRed: CGFloat(stroke.0) / 255, green: CGFloat(stroke.1) / 255, blue: CGFloat(stroke.2) / 255, alpha: 1))
ctx.setLineWidth(11)
ctx.setLineCap(.round); ctx.setLineJoin(.round)
ctx.strokePath()
ctx.restoreGState()

// 4. Put the LA back, slightly lower so it sits in the middle of the book.
let dy = Int(args.count > 3 ? args[3] : "4")!
for y in 0..<H { for x in 0..<W {
  let a = mask[y * W + x]; guard a > 0 else { continue }
  let ty = y + dy; guard ty < H else { continue }
  let i = at(x, ty)
  px[i] = UInt8(Float(px[i]) * (1 - a) + Float(stroke.0) * a)
  px[i + 1] = UInt8(Float(px[i + 1]) * (1 - a) + Float(stroke.1) * a)
  px[i + 2] = UInt8(Float(px[i + 2]) * (1 - a) + Float(stroke.2) * a)
}}

let result = ctx.makeImage()!
let rep = NSBitmapImageRep(cgImage: result)
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: out))
print("stroke", stroke, "fg", fg)
