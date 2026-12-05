// iOS wants a square, opaque icon (it rounds the corners itself): crop the tile and fill its corners.
import AppKit
let a = CommandLine.arguments
let cg = NSImage(contentsOfFile: a[1])!.cgImage(forProposedRect: nil, context: nil, hints: nil)!
let W = 1024, cs = CGColorSpace(name: CGColorSpace.sRGB)!
let src = CGContext(data: nil, width: W, height: W, bitsPerComponent: 8, bytesPerRow: W*4, space: cs, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
src.draw(cg, in: CGRect(x: 0, y: 0, width: W, height: W))
let p = src.data!.bindMemory(to: UInt8.self, capacity: W*W*4)
// Find the tile: rows/cols where the centre line is fully opaque.
var lo = 0; while p[(512*W+lo)*4+3] < 255 { lo += 1 }
var hi = W-1; while p[(512*W+hi)*4+3] < 255 { hi -= 1 }
let inset = 8, x0 = lo + inset, side = hi - lo + 1 - 2*inset
for y in x0..<(x0+side) {
  let c = (y*W + 512)*4   // an opaque pixel on the same row (top/bottom rows use the nearest opaque row)
  for x in x0..<(x0+side) {
    let i = (y*W+x)*4; let al = Float(p[i+3])/255
    if al < 1 {
      var r = y; while p[(r*W+512)*4+3] < 255 { r += (r < 512 ? 1 : -1) }
      let b = (r*W+512)*4
      for k in 0..<3 { p[i+k] = p[b+k] }
      p[i+3] = 255
    }
  }
  _ = c
}
let crop = src.makeImage()!.cropping(to: CGRect(x: x0, y: W - x0 - side, width: side, height: side))!
let out = CGContext(data: nil, width: W, height: W, bitsPerComponent: 8, bytesPerRow: W*4, space: cs, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
out.interpolationQuality = .high
out.draw(crop, in: CGRect(x: 0, y: 0, width: W, height: W))
try! NSBitmapImageRep(cgImage: out.makeImage()!).representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: a[2]))
print("tile", lo, hi)
