import { describe, expect, it } from 'vitest'
import { NodeSchema, SchemaColumn } from '../../types'
import { diffSchema, listSchema, schemaPanelState, shortDtype } from './schemaDiff'

const col = (name: string, dtype = 'Int64'): SchemaColumn => ({ name, dtype, group: dtype === 'String' ? 'string' : 'numeric' })

describe('diffSchema', () => {
  it('marks added, removed, changed and unchanged columns', () => {
    const result = diffSchema([col('a'), col('b', 'String'), col('c')], [col('a', 'Float64'), col('c'), col('total')])

    expect(result.rows).toEqual([
      { name: 'a', change: 'changed', dtype: 'Float64', from: 'Int64' },
      { name: 'c', change: 'same', dtype: 'Int64' },
      { name: 'total', change: 'added', dtype: 'Int64' },
      { name: 'b', change: 'removed', dtype: 'String' },
    ])
    expect(result).toMatchObject({ added: 1, removed: 1, changed: 1, same: 1 })
  })

  it('reports no changes for identical schemas', () => {
    const result = diffSchema([col('a'), col('b')], [col('a'), col('b')])

    expect(result).toMatchObject({ added: 0, removed: 0, changed: 0, same: 2 })
  })

  it('treats a renamed column as one removal and one addition', () => {
    const result = diffSchema([col('old')], [col('new')])

    expect(result).toMatchObject({ added: 1, removed: 1, changed: 0, same: 0 })
  })

  it('handles an empty output', () => {
    const result = diffSchema([col('a')], [])

    expect(result.rows).toEqual([{ name: 'a', change: 'removed', dtype: 'Int64' }])
  })
})

describe('listSchema', () => {
  it('lists every column as unchanged', () => {
    const result = listSchema([col('a'), col('b')])

    expect(result).toMatchObject({ added: 0, removed: 0, changed: 0, same: 2 })
  })
})

describe('schemaPanelState', () => {
  const ready: NodeSchema = { inputs: { in: [col('a')] }, output: [col('a')] }
  const source: NodeSchema = { inputs: {}, output: [col('a')] }
  const blocked: NodeSchema = { inputs: {}, output: null }
  const broken: NodeSchema = { inputs: { in: [col('a')] }, output: null }

  it('has no state before the schema arrives', () => {
    expect(schemaPanelState(undefined, [], false)).toBe('none')
  })

  it('is ready when both input and output are known', () => {
    expect(schemaPanelState(ready, [col('a')], false)).toBe('ready')
  })

  it('is a source when there is output but no input', () => {
    expect(schemaPanelState(source, [], false)).toBe('source')
  })

  it('has failed when the node has errors', () => {
    expect(schemaPanelState(blocked, [], true)).toBe('failed')
  })

  it('has failed when inputs are known but output is not', () => {
    expect(schemaPanelState(broken, [col('a')], false)).toBe('failed')
  })

  it('waits when neither inputs nor errors exist', () => {
    expect(schemaPanelState(blocked, [], false)).toBe('waiting')
  })
})

describe('shortDtype', () => {
  it('keeps short dtypes unchanged', () => {
    expect(shortDtype('Int64')).toBe('Int64')
    expect(shortDtype('List(Int64)')).toBe('List(Int64)')
  })

  it('drops parameters from long dtypes', () => {
    expect(shortDtype("Datetime(time_unit='us', time_zone=None)")).toBe('Datetime')
  })
})
