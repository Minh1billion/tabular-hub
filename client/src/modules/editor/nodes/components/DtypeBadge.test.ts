import { describe, expect, it } from 'vitest'
import { dtypeGlyph } from './DtypeBadge'

const col = (dtype: string, group = 'numeric') => ({ name: 'c', dtype, group })

describe('dtypeGlyph', () => {
  it('UI-28 tells integers from floats', () => {
    for (const dtype of ['Int64', 'Int32', 'UInt8']) expect(dtypeGlyph(col(dtype))).toBe('123')
    for (const dtype of ['Float64', 'Float32', 'Decimal(10, 2)']) expect(dtypeGlyph(col(dtype))).toBe('1.5')
  })
  it('UI-29 keeps the other glyphs', () => {
    expect(dtypeGlyph(col('Boolean', 'boolean'))).toBe('T/F')
    expect(dtypeGlyph(col('String', 'text'))).toBe('Abc')
  })
})
