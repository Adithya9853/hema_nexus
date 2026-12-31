// Code 128, set B. Alternating black and white widths in modules, per ISO 15417.
const patterns =
  '212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112'.split(
    ' ',
  )
const checksum = (codes: number[]) =>
  codes.reduce((n, c, i) => n + c * (i + 1), 104) % 103
export const isPatientCode = (v: string) => /^HN-[0-9A-F]{16}$/.test(v)
export function barcode(id: string) {
  if (!isPatientCode(id)) throw Error('Invalid patient ID')
  const data = Array.from(id, (c) => c.charCodeAt(0) - 32)
  const bars: [number, number][] = []
  let x = 12
  for (const code of [104, ...data, checksum(data), 106]) {
    Array.from(patterns[code], Number).forEach((w, i) => {
      if (!(i % 2)) bars.push([x, w])
      x += w
    })
  }
  return { bars, width: x + 12 }
}
// Fallback for horizontal labels on browsers without BarcodeDetector.
export function readLabel(pixels: Uint8ClampedArray, w: number, h: number) {
  if (w < 260) return
  // HN- plus 16 hex digits. Each symbol has 6 runs except the 7-run stop.
  const digits = 19,
    symbols = digits + 2,
    stopAt = symbols * 6,
    length = stopAt + 7
  for (let j = 0; j < 40; j++) {
    const y = Math.floor(((((j * 17 + 20) % 40) + 0.5) * h) / 40)
    const row = new Uint8Array(w)
    let max = 0,
      min = 255
    for (let x = 0; x < w; x++) {
      const k = (y * w + x) * 4
      const n = (row[x] = (pixels[k] + pixels[k + 1] * 2 + pixels[k + 2]) / 4)
      max = Math.max(max, n)
      min = Math.min(min, n)
    }
    if (max - min < 60) continue
    for (const level of [0.5, 0.36, 0.65]) {
      const runs: number[] = []
      let black = false,
        len = 0
      for (const n of row) {
        const dark = n < min + (max - min) * level
        if (dark !== black) {
          runs.push(len)
          len = 0
          black = dark
        }
        len++
      }
      runs.push(len)
      if (runs.length < length + 2) continue
      for (let dir = 0; dir < 2; dir++) {
        if (dir) runs.reverse()
        for (let k = 1; k + length <= runs.length; k += 2) {
          if (runs[k - 1] < 5) continue
          const codes: number[] = []
          for (let i = 0; i < symbols; i++) {
            const r = runs.slice(k + 6 * i, k + 6 * i + 6)
            const scale = r.reduce((a, b) => a + b) / 11
            // Adjacent run sums compensate for ink spread on printed labels.
            const code = patterns.findIndex(
              (p, c) =>
                (i ? c <= (i === symbols - 1 ? 102 : 95) : c === 104) &&
                r.every(
                  (n, l) =>
                    Math.abs(n / scale - Number(p[l])) < 0.88 &&
                    (l === 5 ||
                      Math.abs(
                        (n + r[l + 1]) / scale -
                          Number(p[l]) -
                          Number(p[l + 1]),
                      ) < 0.62),
                ),
            )
            if (code < 0) break
            codes.push(code)
          }
          if (
            codes.length !== symbols ||
            checksum(codes.slice(1, -1)) !== codes.at(-1)
          )
            continue
          const stop = runs.slice(k + stopAt, k + length)
          if (stop.length !== 7) continue
          const scale = stop.reduce((a, b) => a + b) / 13
          if (
            !stop.every(
              (n, l) => Math.abs(n / scale - Number(patterns[106][l])) < 0.9,
            )
          )
            continue
          const id = String.fromCharCode(
            ...codes.slice(1, -1).map((v) => v + 32),
          )
          if (isPatientCode(id)) return id
        }
      }
    }
  }
}
