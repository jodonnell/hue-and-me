/** A repeatable number in 0..1 from two coordinates (for grain that varies but never changes). */
export function hash2(a: number, b: number): number {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453
  return x - Math.floor(x)
}
