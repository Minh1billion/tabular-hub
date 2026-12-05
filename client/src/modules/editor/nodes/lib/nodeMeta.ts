export interface NodeInfo {
  label: string
  hint: string
  group?: string
}

export interface ParamInfo {
  label: string
  help?: string
  placeholder?: string
  level?: 'advanced' | 'hidden'
  display?: 'chips'
  add?: string
  exclude?: string
}

export const TRANSFORM_GROUPS = ['Columns', 'Rows', 'Summarize', 'Clean', 'Text', 'Numbers', 'Dates'] as const

const NODES: Record<string, NodeInfo> = {
  fetch_internal: { label: 'Load dataset', hint: 'Start from a dataset in this workspace.' },
  push_internal: { label: 'Save as dataset', hint: 'Store the result as a new dataset.' },
  select: { label: 'Keep columns', hint: 'Keep only the columns you choose.', group: 'Columns' },
  drop: { label: 'Remove columns', hint: 'Remove the columns you choose.', group: 'Columns' },
  rename: { label: 'Rename columns', hint: 'Give columns new names.', group: 'Columns' },
  cast: { label: 'Change column type', hint: 'Turn columns into text, numbers, dates or true/false.', group: 'Columns' },
  derive: { label: 'Calculate column', hint: 'Add a column computed from other columns.', group: 'Columns' },
  add_row_index: { label: 'Add row number', hint: 'Number the rows in a new column.', group: 'Columns' },
  filter: { label: 'Filter rows', hint: 'Keep only the rows that match a condition.', group: 'Rows' },
  sort: { label: 'Sort rows', hint: 'Order the rows by one or more columns.', group: 'Rows' },
  head: { label: 'Keep first rows', hint: 'Keep only the first rows.', group: 'Rows' },
  tail: { label: 'Keep last rows', hint: 'Keep only the last rows.', group: 'Rows' },
  limit: { label: 'Limit rows', hint: 'Keep only the first rows.', group: 'Rows' },
  drop_duplicates: { label: 'Remove duplicate rows', hint: 'Keep one row for each repeated entry.', group: 'Rows' },
  drop_nulls: { label: 'Remove rows with empty values', hint: 'Drop rows that have empty cells.', group: 'Rows' },
  group_by: { label: 'Group & summarize', hint: 'One row per group, with totals, averages and more.', group: 'Summarize' },
  unpivot: { label: 'Columns to rows', hint: 'Turn several columns into rows.', group: 'Summarize' },
  explode: { label: 'Split list into rows', hint: 'Give each item of a list column its own row.', group: 'Summarize' },
  fill_mean: { label: 'Fill empty with average', hint: 'Replace empty numbers with the column average.', group: 'Clean' },
  fill_null: { label: 'Fill empty with value', hint: 'Replace empty cells with a value you choose.', group: 'Clean' },
  fill_forward: { label: 'Fill empty from above', hint: 'Copy the last known value down.', group: 'Clean' },
  fill_backward: { label: 'Fill empty from below', hint: 'Copy the next known value up.', group: 'Clean' },
  map_values: { label: 'Replace values', hint: 'Swap specific values for other values.', group: 'Clean' },
  str_case: { label: 'Change text case', hint: 'Make text upper, lower or title case.', group: 'Text' },
  str_strip: { label: 'Trim text', hint: 'Remove extra spaces around text.', group: 'Text' },
  str_replace: { label: 'Replace text', hint: 'Find text and replace it.', group: 'Text' },
  extract_regex: { label: 'Extract text by pattern', hint: 'Pull part of a text into a new column.', group: 'Text' },
  abs: { label: 'Absolute value', hint: 'Turn negative numbers positive.', group: 'Numbers' },
  round: { label: 'Round numbers', hint: 'Round to a number of decimal places.', group: 'Numbers' },
  clip: { label: 'Limit value range', hint: 'Keep numbers between a minimum and a maximum.', group: 'Numbers' },
  sqrt: { label: 'Square root', hint: 'Take the square root of numbers.', group: 'Numbers' },
  power: { label: 'Raise to power', hint: 'Raise numbers to an exponent.', group: 'Numbers' },
  log: { label: 'Logarithm', hint: 'Take the logarithm of numbers.', group: 'Numbers' },
  zscore_normalize: { label: 'Standardize (z-score)', hint: 'Center on zero in units of standard deviation.', group: 'Numbers' },
  minmax_normalize: { label: 'Scale to 0–1', hint: 'Rescale so the smallest is 0 and the largest is 1.', group: 'Numbers' },
  bin: { label: 'Group into ranges', hint: 'Sort numbers into ranges such as low, medium, high.', group: 'Numbers' },
  rank: { label: 'Rank', hint: 'Rank values from first to last.', group: 'Numbers' },
  cumulative_sum: { label: 'Running total', hint: 'Add up values row by row.', group: 'Numbers' },
  shift: { label: 'Previous / next value', hint: 'Bring in the value from a nearby row.', group: 'Numbers' },
  parse_date: { label: 'Text to date', hint: 'Turn text into real dates.', group: 'Dates' },
  date_part: { label: 'Get part of date', hint: 'Extract year, month, weekday and more.', group: 'Dates' },
  union: { label: 'Stack tables', hint: 'Put the rows of two or more tables together.' },
  join: { label: 'Join tables', hint: 'Combine two tables on matching columns.' },
}

const COLUMNS_LABEL: ParamInfo = { label: 'Columns' }

const PARAMS: Record<string, Record<string, ParamInfo>> = {
  fetch_internal: { key: { label: 'Dataset' } },
  push_internal: {
    key: { label: 'Dataset name', help: 'The result is saved in this workspace under this name.' },
    chunk_rows: { label: 'Rows per batch', level: 'hidden' },
    progress_threshold_rows: { label: 'Progress threshold', level: 'hidden' },
  },
  select: { columns: { label: 'Columns to keep' } },
  drop: { columns: { label: 'Columns to remove' } },
  explode: { columns: { label: 'Columns to split' } },
  head: { n: { label: 'Number of rows' } },
  tail: { n: { label: 'Number of rows' } },
  limit: { n: { label: 'Number of rows' } },
  group_by: {
    by: { label: 'Group by', display: 'chips' },
    aggregations: { label: 'Calculate', add: 'Add calculation', exclude: 'by' },
  },
  log: { columns: COLUMNS_LABEL, base: { label: 'Base', help: 'Leave empty for the natural logarithm.', level: 'advanced' } },
  zscore_normalize: { columns: COLUMNS_LABEL },
  minmax_normalize: { columns: COLUMNS_LABEL },
  fill_mean: { columns: COLUMNS_LABEL },
  fill_null: { columns: COLUMNS_LABEL, value: { label: 'Fill with' } },
  fill_forward: { columns: COLUMNS_LABEL },
  fill_backward: { columns: COLUMNS_LABEL },
  drop_nulls: { columns: { label: 'Only check these columns', help: 'Leave empty to check every column.' } },
  drop_duplicates: {
    subset: { label: 'Compare these columns', help: 'Leave empty to compare whole rows.', display: 'chips' },
    keep: { label: 'Keep' },
  },
  rename: { mapping: { label: 'Rename', add: 'Add rename' } },
  sort: { by: { label: 'Sort by', display: 'chips' }, descending: { label: 'Largest first' } },
  cast: { types: { label: 'Convert to', add: 'Add column' } },
  abs: { columns: COLUMNS_LABEL },
  round: { columns: COLUMNS_LABEL, decimals: { label: 'Decimal places' } },
  clip: { columns: COLUMNS_LABEL, lower: { label: 'Minimum' }, upper: { label: 'Maximum' } },
  sqrt: { columns: COLUMNS_LABEL },
  power: { columns: COLUMNS_LABEL, exponent: { label: 'Exponent' } },
  str_case: { columns: COLUMNS_LABEL, case: { label: 'Change to' } },
  str_strip: { columns: COLUMNS_LABEL, characters: { label: 'Characters to trim', help: 'Leave empty to trim spaces.', level: 'advanced' } },
  str_replace: {
    columns: COLUMNS_LABEL,
    pattern: { label: 'Find' },
    value: { label: 'Replace with' },
    literal: { label: 'Match exact text, not a pattern' },
  },
  rank: { columns: COLUMNS_LABEL, method: { label: 'Ties', level: 'advanced' }, descending: { label: 'Highest value first' } },
  cumulative_sum: { columns: COLUMNS_LABEL, reverse: { label: 'Start from the bottom' } },
  shift: { columns: COLUMNS_LABEL, n: { label: 'Rows to shift', help: 'Positive uses the previous row, negative uses the next row.' } },
  add_row_index: {
    index_name: { label: 'Column name', level: 'advanced' },
    offset: { label: 'Start at', level: 'advanced' },
  },
  bin: {
    column: { label: 'Column' },
    breaks: { label: 'Boundaries', help: 'Numbers separated by commas, for example 10, 50, 100.', placeholder: '10, 50, 100' },
    labels: { label: 'Range names', help: 'One more name than boundaries, separated by commas.', level: 'advanced' },
    output_column: { label: 'New column name', level: 'advanced' },
  },
  extract_regex: {
    column: { label: 'Column' },
    pattern: { label: 'Pattern', help: 'A regular expression. Part inside parentheses is extracted.' },
    group: { label: 'Which part', level: 'advanced' },
    output_column: { label: 'New column name', level: 'advanced' },
  },
  parse_date: {
    columns: COLUMNS_LABEL,
    format: { label: 'Date format', help: 'Leave empty to detect it automatically.', level: 'advanced' },
  },
  date_part: {
    column: { label: 'Date column' },
    part: { label: 'Extract' },
    output_column: { label: 'New column name', level: 'advanced' },
  },
  unpivot: {
    index: { label: 'Keep as columns', display: 'chips' },
    on: { label: 'Turn into rows' },
    variable_name: { label: 'Column for old column names', level: 'advanced' },
    value_name: { label: 'Column for values', level: 'advanced' },
  },
  map_values: {
    column: { label: 'Column' },
    mapping: { label: 'Replace', add: 'Add replacement' },
    default: { label: 'Everything else becomes', help: 'Leave empty to keep other values.' },
  },
  filter: { expression: { label: 'Condition' } },
  derive: { column: { label: 'New column name' }, expression: { label: 'Formula' } },
  union: { how: { label: 'Columns' } },
  join: { on: { label: 'Join on', display: 'chips' }, how: { label: 'Keep' } },
}

const ENUMS: Record<string, Record<string, string>> = {
  'group_by.aggregations': {
    sum: 'Sum',
    mean: 'Average',
    min: 'Minimum',
    max: 'Maximum',
    count: 'Count',
    median: 'Median',
    std: 'Std deviation',
    first: 'First',
    last: 'Last',
  },
  'drop_duplicates.keep': { first: 'First occurrence', last: 'Last occurrence', any: 'Any one', none: 'None (drop every duplicate)' },
  'str_case.case': { upper: 'UPPERCASE', lower: 'lowercase', title: 'Title Case' },
  'rank.method': { average: 'Average', min: 'Lowest', max: 'Highest', dense: 'Dense', ordinal: 'In order of appearance', random: 'Random' },
  'date_part.part': {
    year: 'Year',
    quarter: 'Quarter',
    month: 'Month',
    week: 'Week of year',
    weekday: 'Day of week',
    day: 'Day of month',
    ordinal_day: 'Day of year',
    hour: 'Hour',
    minute: 'Minute',
    second: 'Second',
  },
  'union.how': {
    vertical: 'Same columns, strict types',
    vertical_relaxed: 'Same columns',
    diagonal: 'All columns, strict types',
    diagonal_relaxed: 'All columns',
  },
  'join.how': {
    inner: 'Matching rows only',
    left: 'All rows from the left',
    right: 'All rows from the right',
    full: 'All rows from both',
    semi: 'Left rows that have a match',
    anti: 'Left rows with no match',
  },
  'cast.types': {
    String: 'Text',
    Int64: 'Whole number',
    Float64: 'Decimal number',
    Boolean: 'True / False',
    Date: 'Date',
    Datetime: 'Date & time',
  },
}

export function humanize(name: string) {
  const text = name.replace(/_/g, ' ').trim()
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export function nodeLabel(type: string) {
  return NODES[type]?.label ?? humanize(type)
}

export function nodeHint(type: string) {
  return NODES[type]?.hint ?? ''
}

export function nodeGroup(type: string) {
  return NODES[type]?.group
}

export function paramInfo(type: string, field: string): ParamInfo | undefined {
  return PARAMS[type]?.[field]
}

export function paramLabel(type: string, field: string) {
  return PARAMS[type]?.[field]?.label ?? humanize(field)
}

export function paramLevel(type: string, field: string): 'normal' | 'advanced' | 'hidden' {
  if (field === 'bucket') return 'hidden'
  return PARAMS[type]?.[field]?.level ?? 'normal'
}

export function enumLabel(type: string, field: string, option: string) {
  return ENUMS[`${type}.${field}`]?.[option] ?? option
}

export function orderedEnum(type: string, field: string, options: string[]) {
  const labels = ENUMS[`${type}.${field}`]
  if (!labels) return options
  return [...options.filter((option) => option in labels), ...options.filter((option) => !(option in labels))]
}

export function defaultMapValue(type: string, field: string, group: string | undefined): string | undefined {
  if (type === 'group_by' && field === 'aggregations') return group === 'numeric' ? 'sum' : 'count'
  return undefined
}

export function placeholderFor(type: string, field: string, typeName: string) {
  const custom = PARAMS[type]?.[field]?.placeholder
  if (custom) return custom
  if (typeName === 'int' || typeName === 'float') return 'Number'
  if (typeName.startsWith('list[')) return 'Separate with commas'
  return ''
}
