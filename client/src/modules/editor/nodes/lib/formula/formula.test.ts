import { describe, expect, it } from 'vitest'
import { reference } from '../expression'
import { Node } from './ast'
import { explainExpression } from './explain'
import { load, toStored } from './model'

const col = (name: string): Node => ({ k: 'col', name })
const num = (value: string): Node => ({ k: 'num', value })
const str = (value: string): Node => ({ k: 'str', value })

function model(stored: string, want: 'value' | 'cond' = 'value'): Node {
  const loaded = load(stored, want)
  if (!('model' in loaded)) throw new Error(`unsupported: ${stored}`)
  return loaded.model
}

describe('serialize', () => {
  it('UI-05 writes simple arithmetic', () => {
    expect(toStored({ k: 'bin', op: '*', left: col('revenue'), right: num('1.2') })).toBe('df.revenue * 1.2')
  })

  it('UI-06 copies a single column', () => {
    expect(toStored(col('revenue_tax'))).toBe('df.revenue_tax')
  })

  it('UI-07 quotes unusual column names and Python keywords', () => {
    expect(reference('is')).toBe('pl.col("is")')
    expect(reference('net revenue')).toBe('pl.col("net revenue")')
    expect(reference('a"b')).toBe('pl.col("a\\"b")')
  })

  it('UI-08 keeps evaluation order with parentheses', () => {
    const sum: Node = { k: 'bin', op: '+', left: col('a'), right: col('b') }
    expect(toStored({ k: 'bin', op: '*', left: sum, right: col('c') })).toBe('(df.a + df.b) * df.c')
    expect(toStored({ k: 'bin', op: '-', left: col('a'), right: { k: 'bin', op: '-', left: col('b'), right: col('c') } })).toBe('df.a - (df.b - df.c)')
  })

  it('UI-09 parenthesises a comparison nested in a comparison', () => {
    const inner: Node = { k: 'cmp', ops: ['>'], operands: [col('a'), num('1')] }
    expect(toStored({ k: 'cmp', ops: ['=='], operands: [inner, col('flag')] })).toBe('(df.a > 1) == df.flag')
  })

  it('UI-10 wraps string results in pl.lit so polars does not read them as columns', () => {
    const when: Node = {
      k: 'when',
      branches: [{ cond: { k: 'cmp', ops: ['>='], operands: [col('score'), num('50')] }, then: str('pass') }],
      pending: null,
      otherwise: str('fail'),
    }
    expect(toStored(when)).toBe('pl.when(df.score >= 50).then(pl.lit("pass")).otherwise(pl.lit("fail"))')
  })

  it('UI-11 nests an if block inside a calculation', () => {
    const when: Node = {
      k: 'when',
      branches: [{ cond: { k: 'cmp', ops: ['=='], operands: [col('country'), str('VN')] }, then: num('1.08') }],
      pending: null,
      otherwise: num('1.2'),
    }
    expect(toStored({ k: 'bin', op: '*', left: col('revenue'), right: when })).toBe(
      'df.revenue * (pl.when(df.country == "VN").then(1.08).otherwise(1.2))',
    )
  })

  it('UI-12 writes whole-column statistics', () => {
    const share: Node = { k: 'bin', op: '/', left: col('revenue'), right: { k: 'agg', fn: 'sum', arg: col('revenue') } }
    expect(toStored(share)).toBe('df.revenue / df.revenue.sum()')
    expect(toStored({ k: 'agg', fn: 'mean', arg: { k: 'bin', op: '+', left: col('a'), right: col('b') } })).toBe('(df.a + df.b).mean()')
  })

  it('UI-13 wraps formulas with no column in pl.lit', () => {
    expect(toStored(num('5'))).toBe('pl.lit(5)')
    expect(toStored({ k: 'bool', value: true })).toBe('pl.lit(True)')
  })

  it('UI-14 stays empty while any block is unfinished or invalid', () => {
    expect(toStored({ k: 'empty' })).toBe('')
    expect(toStored({ k: 'bin', op: '+', left: col('a'), right: { k: 'empty' } })).toBe('')
    expect(toStored({ k: 'bin', op: '+', left: col('a'), right: num('1.') })).toBe('')
    expect(toStored(col(''))).toBe('')
  })
})

describe('load', () => {
  const samples: [string, 'value' | 'cond'][] = [
    ['df.revenue * 1.2', 'value'],
    ['df.revenue_tax', 'value'],
    ['df.revenue / df.revenue.sum()', 'value'],
    ['df.revenue * (pl.when(df.country == "VN").then(1.08).otherwise(1.2))', 'value'],
    ['pl.when(df.score >= 50).then(pl.lit("pass")).when(df.score >= 30).then(pl.lit("retry")).otherwise(pl.lit("fail"))', 'value'],
    ['pl.when(df.x > 0).then(df.x)', 'value'],
    ['(df.a + df.b).sum() - df.c', 'value'],
    ['df.rating >= 4.5', 'cond'],
    ['df.a > 1 and df.b < 2', 'cond'],
    ['(df.a > 1 or df.b < 2) and df.c == "x"', 'cond'],
    ['not (df.a > 1)', 'cond'],
    ['df.price > df.cost', 'cond'],
    ['df.flag', 'cond'],
    ['pl.col("net revenue") > 10', 'cond'],
    ['pl.col("is") * 2', 'value'],
    ['df.a > 1', 'value'],
  ]

  it.each(samples)('UI-15 round-trips %s', (stored, want) => {
    const first = model(stored, want)
    const rewritten = toStored(first)
    expect(rewritten).not.toBe('')
    expect(model(rewritten, want)).toEqual(first)
  })

  it('UI-16 leaves canonical strings unchanged', () => {
    for (const [stored, want] of samples) {
      const again = toStored(model(stored, want))
      expect(toStored(model(again, want))).toBe(again)
    }
  })

  it('UI-17 turns a chained comparison into two comparisons', () => {
    expect(toStored(model('1 < df.a < 10', 'cond'))).toBe('1 < df.a and df.a < 10')
  })

  it('UI-18 turns unary minus into a multiplication the builder can show', () => {
    expect(toStored(model('-df.a', 'value'))).toBe('-1 * df.a')
    expect(toStored(model('df.a * -2', 'value'))).toBe('df.a * -2')
  })

  it('UI-19 reports syntax it cannot draw instead of dropping it', () => {
    expect(load('df.a.sum(1)', 'value')).toHaveProperty('unsupported')
    expect(load('df.a +', 'value')).toHaveProperty('unsupported')
    expect(load('df.a + 1', 'cond')).toHaveProperty('unsupported')
  })

  it('UI-20 treats an empty string as an empty builder', () => {
    expect(model('')).toEqual({ k: 'empty' })
  })
})

describe('explain', () => {
  it('UI-21 describes a complete filter', () => {
    const explained = explainExpression('[rating] >= 4.5', 'filter')
    expect(explained?.math).toBe('rating ≥ 4.5')
  })

  it('UI-22 keeps parentheses around a comparison inside a comparison', () => {
    expect(explainExpression('([a] > 1) == [b]', 'filter')?.math).toBe('(a > 1) = b')
  })
})
