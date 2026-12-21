export type Cell = string | number | boolean | null | Cell[]

export interface ExampleTable {
  cols: string[]
  rows: Cell[][]
}

export interface NodeExampleData {
  params: Record<string, unknown>
  in: ExampleTable[]
  out: ExampleTable
}

export type Mark = '' | 'add' | 'mod' | 'del' | 'key' | 'g0' | 'g1' | 'g2' | 'g3'

export interface TableMarks {
  head: Mark[]
  rows: Mark[]
  cells: Mark[][]
}

export type LegendKey = 'removed' | 'sameRow' | 'sameGroup' | 'aggregated' | 'sameSource' | 'first' | 'second' | 'joinKey' | 'joined' | 'added' | 'changed'

export interface ExampleDiff {
  ins: TableMarks[]
  out: TableMarks
  legend: [Mark, LegendKey][]
}

const ROW_FILTERS = ['filter', 'drop_nulls', 'drop_duplicates', 'limit', 'head', 'tail']

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const asList = (value: unknown) => [value].flat() as string[]
const group = (index: number) => `g${index % 4}` as Mark

/** Highlights what a node changed, following the rules of the tabular-manner docs page. */
export function diffExample(type: string, { params, in: inputs, out }: NodeExampleData): ExampleDiff {
  const blank = (table: ExampleTable): TableMarks => ({
    head: table.cols.map(() => ''),
    rows: table.rows.map(() => ''),
    cells: table.rows.map((row) => row.map(() => '')),
  })
  const ins = inputs.map(blank)
  const res = blank(out)
  const [src] = inputs
  const done = (...legend: ExampleDiff['legend']): ExampleDiff => ({ ins, out: res, legend })
  const mark = (table: ExampleTable, marks: TableMarks, name: string, value: Mark) => {
    const index = table.cols.indexOf(name)
    if (index < 0) return
    marks.head[index] = value
    marks.cells.forEach((row) => (row[index] = value))
  }
  const used = new Set<number>()
  const take = (row: Cell[]) => {
    const index = src.rows.findIndex((item, i) => !used.has(i) && same(item, row))
    used.add(index)
    return index
  }

  if (ROW_FILTERS.includes(type)) {
    out.rows.forEach(take)
    ins[0].rows = src.rows.map((_, i) => (used.has(i) ? '' : 'del'))
    return done(['del', 'removed'])
  }
  if (type === 'sort') {
    out.rows.forEach((row, i) => {
      const from = take(row)
      ins[0].rows[from] = res.rows[i] = group(from)
    })
    return done(['g0', 'sameRow'])
  }
  if (type === 'group_by') {
    const keys = asList(params.by)
    const keyOf = (table: ExampleTable, row: Cell[]) => JSON.stringify(keys.map((name) => row[table.cols.indexOf(name)]))
    const groups = out.rows.map((row) => keyOf(out, row))
    ins[0].rows = src.rows.map((row) => group(groups.indexOf(keyOf(src, row))))
    res.rows = groups.map((_, i) => group(i))
    Object.keys(params.aggregations as object).forEach((name) => mark(out, res, name, 'mod'))
    return done(['g0', 'sameGroup'], ['mod', 'aggregated'])
  }
  if (type === 'explode') {
    const column = src.cols.indexOf(asList(params.columns)[0])
    ins[0].rows = src.rows.map((_, i) => group(i))
    res.rows = src.rows.flatMap((row, i) => Array<Mark>([row[column]].flat().length || 1).fill(group(i)))
    return done(['g0', 'sameSource'])
  }
  if (type === 'union') {
    ins.forEach((table, i) => table.rows.fill(group(i)))
    res.rows = out.rows.map((_, i) => group(i < src.rows.length ? 0 : 1))
    return done(['g0', 'first'], ['g1', 'second'])
  }
  if (type === 'join') {
    const keys = asList(params.on)
    inputs[1].cols
      .filter((name) => !keys.includes(name))
      .forEach((name) => {
        mark(inputs[1], ins[1], name, 'add')
        mark(out, res, name, 'add')
      })
    keys.forEach((name) => {
      inputs.forEach((table, i) => mark(table, ins[i], name, 'key'))
      mark(out, res, name, 'key')
    })
    return done(['key', 'joinKey'], ['add', 'joined'])
  }

  src.cols.filter((name) => !out.cols.includes(name)).forEach((name) => mark(src, ins[0], name, 'del'))
  const aligned = src.rows.length === out.rows.length
  out.cols.forEach((name, i) => {
    const from = src.cols.indexOf(name)
    if (from < 0) return mark(out, res, name, 'add')
    out.rows.forEach((row, y) => {
      if (aligned && !same(row[i], src.rows[y][from])) res.cells[y][i] = res.head[i] = 'mod'
    })
  })
  const found = new Set([...ins[0].head, ...res.head])
  const labels: [Mark, LegendKey][] = [['add', 'added'], ['mod', 'changed'], ['del', 'removed']]
  return done(...labels.filter(([value]) => found.has(value)))
}
