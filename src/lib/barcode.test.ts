import { describe, expect, it } from 'vitest'
import { barcodeProblem } from './barcode'

const REAL = ['3017620422003', '5000159407236', '96385074', '036000291452', '04252614', '10012345678902']

describe('barcodeProblem', () => {
  it.each(REAL)('accepts %s', (code) => {
    expect(barcodeProblem(code)).toBeNull()
  })

  it('catches every single wrong digit in a 13-digit barcode', () => {
    const code = '5000159407236'
    for (let i = 0; i < code.length; i++) {
      for (let d = 0; d <= 9; d++) {
        if (String(d) === code[i]) continue
        expect(barcodeProblem(code.slice(0, i) + d + code.slice(i + 1))).toMatch(/looks wrong/)
      }
    }
  })

  it('says how many digits it got when the length is wrong', () => {
    expect(barcodeProblem('12345')).toMatch(/^That's 5 digits/)
    expect(barcodeProblem('1')).toMatch(/^That's 1 digit\./)
    expect(barcodeProblem('  ')).toMatch(/Type the numbers/)
  })
})
