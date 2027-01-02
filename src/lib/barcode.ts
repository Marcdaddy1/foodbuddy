/** GS1 check digit: the last digit is worked out from the ones before it. */
function hasValidCheckDigit(digits: string): boolean {
  const body = digits.slice(0, -1)
  let sum = 0
  for (let i = 0; i < body.length; i++) {
    const weight = (body.length - i) % 2 === 1 ? 3 : 1
    sum += Number(body[i]) * weight
  }
  return (10 - (sum % 10)) % 10 === Number(digits.at(-1))
}

/** The 12-digit barcode an 8-digit UPC-E stands for, or null if it is not one. */
function expandUpcE(digits: string): string | null {
  if (!/^[01]\d{7}$/.test(digits)) return null
  const [system, a, b, c, d, e, f, check] = digits
  const body =
    f <= '2'
      ? `${a}${b}${f}0000${c}${d}${e}`
      : f === '3'
        ? `${a}${b}${c}00000${d}${e}`
        : f === '4'
          ? `${a}${b}${c}${d}00000${e}`
          : `${a}${b}${c}${d}${e}0000${f}`
  return `${system}${body}${check}`
}

/**
 * Checks a barcode someone typed. Returns what is wrong in plain words, or null
 * when it is fine. One wrong digit must not open a different product.
 */
export function barcodeProblem(typed: string): string | null {
  const digits = typed.trim()
  if (!digits) return 'Type the numbers under the barcode.'
  if (![8, 12, 13, 14].includes(digits.length)) {
    return `That's ${digits.length} ${digits.length === 1 ? 'digit' : 'digits'}. Barcodes have 8, 12, 13 or 14. Check the numbers under the bars.`
  }
  if (hasValidCheckDigit(digits)) return null
  const upcA = digits.length === 8 ? expandUpcE(digits) : null
  if (upcA && hasValidCheckDigit(upcA)) return null
  return "One of those digits looks wrong. Check them against the pack."
}
