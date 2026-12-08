/**
 * A station's name short enough for its tile: the initials of a name of several words ("Supply
 * rack" is "SR"), the first three letters of a one-word name ("Shelf" is "She"), and its number
 * ("Shaker 2" is "Sha 2"). The full name is in its label and tooltip.
 */
export function shortStationName(name: string): string {
  const words = name.split(' ')
  const last = words[words.length - 1]
  const number = words.length > 1 && /^\d+$/.test(last) ? words.pop() : undefined
  const short =
    words.length > 1 ? words.map((w) => w.charAt(0).toUpperCase()).join('') : words[0].slice(0, 3)
  return number ? `${short} ${number}` : short
}
