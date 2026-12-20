import { getLocale, tr } from '@/shared/lib/i18n'

export interface NodeInfo {
  label: string
  viLabel: string
  hint: string
  viHint: string
  group?: string
}

export interface ParamInfo {
  label: string
  viLabel: string
  help?: string
  viHelp?: string
  placeholder?: string
  viPlaceholder?: string
  level?: 'advanced' | 'hidden'
  display?: 'chips' | 'ordered'
  add?: string
  viAdd?: string
  exclude?: string
}

export interface LocalizedParamInfo {
  label: string
  help?: string
  placeholder?: string
  level?: 'advanced' | 'hidden'
  display?: 'chips' | 'ordered'
  add?: string
  exclude?: string
}

export const TRANSFORM_GROUPS = ['Columns', 'Rows', 'Summarize', 'Clean', 'Text', 'Numbers', 'Dates'] as const

const TRANSFORM_GROUP_VI: Record<string, string> = {
  Columns: 'Cột',
  Rows: 'Dòng',
  Summarize: 'Tổng hợp',
  Clean: 'Làm sạch',
  Text: 'Văn bản',
  Numbers: 'Số học',
  Dates: 'Ngày tháng',
  Other: 'Khác',
}

const CATEGORY_VI: Record<string, string> = {
  IO: 'Nhập / Xuất',
  Transform: 'Biến đổi',
  Merge: 'Kết hợp',
  Custom: 'Tùy chỉnh',
}

export function transformGroupLabel(group: string): string {
  return getLocale() === 'vi' ? (TRANSFORM_GROUP_VI[group] ?? group) : group
}

export function categoryLabel(category: string): string {
  return getLocale() === 'vi' ? (CATEGORY_VI[category] ?? category) : category
}

const NODES: Record<string, NodeInfo> = {
  fetch_internal: { label: 'Source', viLabel: 'Nguồn', hint: 'Start from a dataset in this workspace.', viHint: 'Bắt đầu từ một dataset có sẵn trong Workspace này.' },
  push_internal: { label: 'Output', viLabel: 'Đầu ra', hint: 'Save the result as a new dataset.', viHint: 'Lưu kết quả xử lý thành một dataset mới.' },
  select: { label: 'Select', viLabel: 'Chọn cột', hint: 'Keep only the columns you choose.', viHint: 'Chỉ giữ lại những cột được chọn.', group: 'Columns' },
  drop: { label: 'Drop', viLabel: 'Bỏ cột', hint: 'Remove the columns you choose.', viHint: 'Loại bỏ những cột được chọn.', group: 'Columns' },
  rename: { label: 'Rename', viLabel: 'Đổi tên cột', hint: 'Give columns new names.', viHint: 'Đặt tên mới cho các cột.', group: 'Columns' },
  cast: { label: 'Change type', viLabel: 'Đổi kiểu', hint: 'Turn columns into text, numbers, dates or true/false.', viHint: 'Chuyển cột sang kiểu văn bản, số, ngày tháng hoặc đúng/sai.', group: 'Columns' },
  derive: { label: 'Formula', viLabel: 'Công thức', hint: 'Add a column computed from other columns.', viHint: 'Thêm cột mới tính toán từ các cột khác.', group: 'Columns' },
  add_row_index: { label: 'Row number', viLabel: 'Số thứ tự', hint: 'Number the rows in a new column.', viHint: 'Đánh số thứ tự từng dòng vào một cột mới.', group: 'Columns' },
  filter: { label: 'Filter', viLabel: 'Lọc dòng', hint: 'Keep only the rows that match a condition.', viHint: 'Chỉ giữ lại các dòng thỏa mãn điều kiện.', group: 'Rows' },
  sort: { label: 'Sort', viLabel: 'Sắp xếp', hint: 'Order the rows by one or more columns.', viHint: 'Sắp xếp thứ tự dòng theo một hoặc nhiều cột.', group: 'Rows' },
  head: { label: 'First rows', viLabel: 'Dòng đầu', hint: 'Keep only the first rows.', viHint: 'Chỉ lấy các dòng đầu tiên.', group: 'Rows' },
  tail: { label: 'Last rows', viLabel: 'Dòng cuối', hint: 'Keep only the last rows.', viHint: 'Chỉ lấy các dòng cuối cùng.', group: 'Rows' },
  limit: { label: 'Limit', viLabel: 'Giới hạn dòng', hint: 'Keep only the first rows.', viHint: 'Giới hạn số lượng dòng đầu tiên được giữ lại.', group: 'Rows' },
  drop_duplicates: { label: 'Deduplicate', viLabel: 'Khử trùng lặp', hint: 'Keep one row for each repeated entry.', viHint: 'Chỉ giữ lại một dòng cho mỗi bản ghi trùng lặp.', group: 'Rows' },
  drop_nulls: { label: 'Drop blanks', viLabel: 'Bỏ dòng trống', hint: 'Drop rows that have empty cells.', viHint: 'Loại bỏ các dòng có chứa ô trống.', group: 'Rows' },
  group_by: { label: 'Group by', viLabel: 'Nhóm dữ liệu', hint: 'One row per group, with totals, averages and more.', viHint: 'Gom mỗi nhóm thành một dòng kèm tổng, trung bình và các phép thống kê.', group: 'Summarize' },
  unpivot: { label: 'Unpivot', viLabel: 'Unpivot', hint: 'Turn several columns into rows.', viHint: 'Xoay nhiều cột dữ liệu thành các dòng.', group: 'Summarize' },
  explode: { label: 'Split to rows', viLabel: 'Tách thành dòng', hint: 'Give each item of a list column its own row.', viHint: 'Tách mỗi phần tử trong cột danh sách thành một dòng riêng.', group: 'Summarize' },
  fill_mean: { label: 'Fill average', viLabel: 'Điền trung bình', hint: 'Replace empty numbers with the column average.', viHint: 'Thay các ô số bị trống bằng giá trị trung bình của cột.', group: 'Clean' },
  fill_null: { label: 'Fill blanks', viLabel: 'Điền ô trống', hint: 'Replace empty cells with a value you choose.', viHint: 'Thay thế các ô trống bằng một giá trị bạn chọn.', group: 'Clean' },
  fill_forward: { label: 'Fill down', viLabel: 'Điền xuống', hint: 'Copy the last known value down.', viHint: 'Sao chép giá trị gần nhất phía trên xuống các ô trống.', group: 'Clean' },
  fill_backward: { label: 'Fill up', viLabel: 'Điền lên', hint: 'Copy the next known value up.', viHint: 'Sao chép giá trị kế tiếp phía dưới lên các ô trống.', group: 'Clean' },
  map_values: { label: 'Replace values', viLabel: 'Ánh xạ giá trị', hint: 'Swap specific values for other values.', viHint: 'Đổi các giá trị cụ thể sang giá trị khác tương ứng.', group: 'Clean' },
  str_case: { label: 'Text case', viLabel: 'Kiểu chữ', hint: 'Make text upper, lower or title case.', viHint: 'Chuyển văn bản sang chữ HOA, chữ thường hoặc Viết Hoa Đầu Từ.', group: 'Text' },
  str_strip: { label: 'Trim', viLabel: 'Cắt khoảng trắng', hint: 'Remove extra spaces around text.', viHint: 'Xóa khoảng trắng dư thừa ở hai đầu văn bản.', group: 'Text' },
  str_replace: { label: 'Replace text', viLabel: 'Thay văn bản', hint: 'Find text and replace it.', viHint: 'Tìm chuỗi ký tự và thay thế bằng chuỗi mới.', group: 'Text' },
  extract_regex: { label: 'Extract', viLabel: 'Trích xuất mẫu', hint: 'Pull part of a text into a new column by pattern.', viHint: 'Tách một phần văn bản sang cột mới theo biểu thức chính quy (Regex).', group: 'Text' },
  abs: { label: 'Absolute', viLabel: 'Trị tuyệt đối', hint: 'Turn negative numbers positive.', viHint: 'Chuyển các số âm thành số dương.', group: 'Numbers' },
  round: { label: 'Round', viLabel: 'Làm tròn', hint: 'Round to a number of decimal places.', viHint: 'Làm tròn số đến số chữ số thập phân mong muốn.', group: 'Numbers' },
  clip: { label: 'Clip', viLabel: 'Giới hạn biên', hint: 'Keep numbers between a minimum and a maximum.', viHint: 'Giới hạn giá trị số nằm trong khoảng tối thiểu và tối đa.', group: 'Numbers' },
  sqrt: { label: 'Square root', viLabel: 'Căn bậc hai', hint: 'Take the square root of numbers.', viHint: 'Tính căn bậc hai của các giá trị số.', group: 'Numbers' },
  power: { label: 'Power', viLabel: 'Lũy thừa', hint: 'Raise numbers to an exponent.', viHint: 'Nâng các giá trị số lên lũy thừa theo số mũ.', group: 'Numbers' },
  log: { label: 'Log', viLabel: 'Logarit', hint: 'Take the logarithm of numbers.', viHint: 'Tính logarit của các giá trị số.', group: 'Numbers' },
  zscore_normalize: { label: 'Z-score', viLabel: 'Z-score', hint: 'Center on zero in units of standard deviation.', viHint: 'Chuẩn hóa dữ liệu quanh 0 theo đơn vị độ lệch chuẩn.', group: 'Numbers' },
  minmax_normalize: { label: 'Min-max', viLabel: 'Min-max', hint: 'Rescale so the smallest is 0 and the largest is 1.', viHint: 'Đưa thang giá trị về đoạn từ 0 (nhỏ nhất) đến 1 (lớn nhất).', group: 'Numbers' },
  bin: { label: 'Bin', viLabel: 'Phân khoảng', hint: 'Sort numbers into ranges such as low, medium, high.', viHint: 'Chia giá trị số vào các khoảng như thấp, trung bình, cao.', group: 'Numbers' },
  rank: { label: 'Rank', viLabel: 'Xếp hạng', hint: 'Rank values from first to last.', viHint: 'Xếp hạng các giá trị theo thứ tự từ đầu đến cuối.', group: 'Numbers' },
  cumulative_sum: { label: 'Running total', viLabel: 'Tổng tích lũy', hint: 'Add up values row by row.', viHint: 'Cộng dồn giá trị lũy kế qua từng dòng.', group: 'Numbers' },
  shift: { label: 'Shift', viLabel: 'Dịch dòng', hint: 'Bring in the value from the previous or next row.', viHint: 'Lấy giá trị từ dòng liền trước hoặc liền sau.', group: 'Numbers' },
  parse_date: { label: 'Parse date', viLabel: 'Đọc ngày tháng', hint: 'Turn text into real dates.', viHint: 'Chuyển chuỗi văn bản sang kiểu ngày tháng thực sự.', group: 'Dates' },
  date_part: { label: 'Date part', viLabel: 'Tách phần ngày', hint: 'Extract year, month, weekday and more.', viHint: 'Trích xuất năm, quý, tháng, thứ trong tuần và hơn thế nữa.', group: 'Dates' },
  union: { label: 'Union', viLabel: 'Union', hint: 'Put the rows of two or more tables together.', viHint: 'Gộp nối các dòng của hai hoặc nhiều bảng lại với nhau.' },
  join: { label: 'Join', viLabel: 'Join', hint: 'Combine two tables on matching columns.', viHint: 'Kết hợp hai bảng dựa trên các cột khóa trùng khớp.' },
}

const COLUMNS_LABEL: ParamInfo = { label: 'Columns', viLabel: 'Các cột' }

const PARAMS: Record<string, Record<string, ParamInfo>> = {
  fetch_internal: { key: { label: 'Dataset', viLabel: 'Dataset' } },
  push_internal: {
    key: { label: 'Dataset name', viLabel: 'Tên Dataset', help: 'The result is saved in this workspace under this name.', viHelp: 'Kết quả sẽ được lưu trong Workspace này dưới tên đã đặt.' },
    chunk_rows: { label: 'Rows per batch', viLabel: 'Số dòng mỗi lô', level: 'hidden' },
    progress_threshold_rows: { label: 'Progress threshold', viLabel: 'Ngưỡng tiến độ', level: 'hidden' },
    progress: { label: 'Progress mode', viLabel: 'Chế độ tiến độ', level: 'hidden' },
  },
  select: {
    columns: {
      label: 'Columns to keep',
      viLabel: 'Các cột giữ lại',
      help: 'The result keeps the columns in this order.',
      viHelp: 'Bảng kết quả giữ các cột theo đúng thứ tự này.',
      display: 'ordered',
    },
  },
  drop: { columns: { label: 'Columns to remove', viLabel: 'Các cột loại bỏ' } },
  explode: { columns: { label: 'Columns to split', viLabel: 'Các cột cần tách' } },
  head: { n: { label: 'Number of rows', viLabel: 'Số lượng dòng' } },
  tail: { n: { label: 'Number of rows', viLabel: 'Số lượng dòng' } },
  limit: { n: { label: 'Number of rows', viLabel: 'Số lượng dòng' } },
  group_by: {
    by: { label: 'Group by', viLabel: 'Nhóm theo', display: 'ordered' },
    aggregations: {
      label: 'Calculate',
      viLabel: 'Phép tính',
      add: 'Add calculation',
      viAdd: 'Thêm phép tính',
      exclude: 'by',
      display: 'ordered',
    },
  },
  log: {
    columns: COLUMNS_LABEL,
    base: { label: 'Base', viLabel: 'Cơ số', help: 'Leave empty for the natural logarithm.', viHelp: 'Để trống để dùng logarit tự nhiên (ln).', level: 'advanced' },
  },
  zscore_normalize: { columns: COLUMNS_LABEL },
  minmax_normalize: { columns: COLUMNS_LABEL },
  fill_mean: { columns: COLUMNS_LABEL },
  fill_null: { columns: COLUMNS_LABEL, value: { label: 'Fill with', viLabel: 'Điền bằng giá trị' } },
  fill_forward: { columns: COLUMNS_LABEL },
  fill_backward: { columns: COLUMNS_LABEL },
  drop_nulls: {
    columns: { label: 'Only check these columns', viLabel: 'Chỉ kiểm tra các cột này', help: 'Leave empty to check every column.', viHelp: 'Để trống để kiểm tra tất cả các cột.' },
  },
  drop_duplicates: {
    subset: {
      label: 'Compare these columns',
      viLabel: 'So sánh các cột này',
      help: 'Leave empty to compare whole rows.',
      viHelp: 'Để trống để so sánh toàn bộ dòng.',
      display: 'chips',
    },
    keep: { label: 'Keep', viLabel: 'Giữ lại' },
  },
  rename: { mapping: { label: 'Rename', viLabel: 'Đổi tên', add: 'Add rename', viAdd: 'Thêm cột đổi tên' } },
  sort: {
    by: {
      label: 'Sort by',
      viLabel: 'Sắp xếp theo',
      help: 'Columns higher in the list are sorted first.',
      viHelp: 'Cột nằm trên được ưu tiên sắp xếp trước.',
      display: 'ordered',
    },
    descending: { label: 'Largest first', viLabel: 'Từ lớn đến nhỏ' },
  },
  cast: { types: { label: 'Convert to', viLabel: 'Chuyển sang kiểu', add: 'Add column', viAdd: 'Thêm cột' } },
  abs: { columns: COLUMNS_LABEL },
  round: {
    columns: COLUMNS_LABEL,
    decimals: { label: 'Decimal places', viLabel: 'Số chữ số thập phân', placeholder: '0' },
  },
  clip: {
    columns: COLUMNS_LABEL,
    lower: {
      label: 'Minimum',
      viLabel: 'Giá trị tối thiểu',
      help: 'Set a minimum, a maximum, or both.',
      viHelp: 'Đặt giá trị tối thiểu, tối đa, hoặc cả hai.',
    },
    upper: { label: 'Maximum', viLabel: 'Giá trị tối đa' },
  },
  sqrt: { columns: COLUMNS_LABEL },
  power: { columns: COLUMNS_LABEL, exponent: { label: 'Exponent', viLabel: 'Số mũ' } },
  str_case: { columns: COLUMNS_LABEL, case: { label: 'Change to', viLabel: 'Chuyển thành' } },
  str_strip: {
    columns: COLUMNS_LABEL,
    characters: { label: 'Characters to trim', viLabel: 'Ký tự cần cắt', help: 'Leave empty to trim spaces.', viHelp: 'Để trống để cắt khoảng trắng.', level: 'advanced' },
  },
  str_replace: {
    columns: COLUMNS_LABEL,
    pattern: { label: 'Find', viLabel: 'Tìm' },
    value: { label: 'Replace with', viLabel: 'Thay bằng' },
    literal: { label: 'Match exact text, not a pattern', viLabel: 'Khớp đúng chuỗi văn bản (không dùng Regex)' },
  },
  rank: {
    columns: COLUMNS_LABEL,
    method: { label: 'Ties', viLabel: 'Xử lý đồng hạng', level: 'advanced' },
    descending: { label: 'Highest value first', viLabel: 'Giá trị cao nhất xếp trước' },
  },
  cumulative_sum: { columns: COLUMNS_LABEL, reverse: { label: 'Start from the bottom', viLabel: 'Cộng ngược từ dưới lên' } },
  shift: {
    columns: COLUMNS_LABEL,
    n: {
      label: 'Rows to shift',
      viLabel: 'Số dòng dịch chuyển',
      help: 'Positive uses the previous row, negative uses the next row.',
      viHelp: 'Số dương lấy từ dòng phía trên, số âm lấy từ dòng phía dưới.',
    },
  },
  add_row_index: {
    index_name: { label: 'Column name', viLabel: 'Tên cột mới', placeholder: 'index' },
    offset: { label: 'Start at', viLabel: 'Bắt đầu từ số', placeholder: '0' },
  },
  bin: {
    column: { label: 'Column', viLabel: 'Cột' },
    breaks: {
      label: 'Ranges',
      viLabel: 'Các khoảng',
      help: 'Each range covers values above the previous boundary, up to and including its own.',
      viHelp: 'Mỗi khoảng gồm các giá trị lớn hơn mốc trước và nhỏ hơn hoặc bằng mốc của nó.',
    },
    labels: { label: 'Range names', viLabel: 'Tên các khoảng', level: 'hidden' },
    output_column: {
      label: 'New column name',
      viLabel: 'Tên cột mới',
      level: 'advanced',
      placeholder: '<column>_bin',
      viPlaceholder: '<tên cột>_bin',
    },
  },
  extract_regex: {
    column: { label: 'Column', viLabel: 'Cột' },
    pattern: {
      label: 'Pattern',
      viLabel: 'Mẫu Regex',
      help: 'A regular expression. Part inside parentheses is extracted.',
      viHelp: 'Biểu thức chính quy. Phần nằm trong dấu ngoặc đơn () sẽ được trích xuất.',
      placeholder: '(\\d+)',
    },
    group: { label: 'Which part', viLabel: 'Nhóm ngoặc cần lấy', level: 'advanced', placeholder: '1' },
    output_column: {
      label: 'New column name',
      viLabel: 'Tên cột mới',
      level: 'advanced',
      placeholder: '<column>_extracted',
      viPlaceholder: '<tên cột>_extracted',
    },
  },
  parse_date: {
    columns: COLUMNS_LABEL,
    format: {
      label: 'Date format',
      viLabel: 'Định dạng ngày',
      help: 'Leave empty to detect it automatically. Example: %d/%m/%Y.',
      viHelp: 'Để trống để tự động nhận diện. Ví dụ: %d/%m/%Y.',
      placeholder: '%Y-%m-%d',
      level: 'advanced',
    },
  },
  date_part: {
    column: { label: 'Date column', viLabel: 'Cột ngày tháng' },
    part: { label: 'Extract', viLabel: 'Phần cần lấy' },
    output_column: {
      label: 'New column name',
      viLabel: 'Tên cột mới',
      level: 'advanced',
      placeholder: '<column>_<part>',
      viPlaceholder: '<tên cột>_<phần>',
    },
  },
  unpivot: {
    index: {
      label: 'Keep as columns',
      viLabel: 'Giữ nguyên làm cột',
      help: 'These columns stay as they are. Leave empty to keep none.',
      viHelp: 'Các cột này được giữ nguyên. Để trống để không giữ cột nào.',
      display: 'ordered',
    },
    on: {
      label: 'Turn into rows',
      viLabel: 'Xoay thành dòng',
      help: 'Leave empty to use every other column.',
      viHelp: 'Để trống để dùng tất cả các cột còn lại.',
      display: 'ordered',
    },
    variable_name: {
      label: 'Column for old column names',
      viLabel: 'Tên cột chứa tên cột cũ',
      level: 'advanced',
      placeholder: 'variable',
    },
    value_name: { label: 'Column for values', viLabel: 'Tên cột chứa giá trị', level: 'advanced', placeholder: 'value' },
  },
  map_values: {
    column: { label: 'Column', viLabel: 'Cột' },
    mapping: { label: 'Replace', viLabel: 'Thay thế', add: 'Add replacement', viAdd: 'Thêm cặp thay thế' },
    default: {
      label: 'Everything else becomes',
      viLabel: 'Các giá trị khác đổi thành',
      help: 'Leave empty to keep other values.',
      viHelp: 'Để trống để giữ nguyên các giá trị còn lại.',
    },
  },
  filter: { expression: { label: 'Condition', viLabel: 'Điều kiện lọc' } },
  derive: {
    column: { label: 'New column name', viLabel: 'Tên cột mới', placeholder: 'revenue_tax' },
    expression: { label: 'Formula', viLabel: 'Công thức' },
  },
  union: { how: { label: 'Columns', viLabel: 'Cách khớp cột' } },
  join: { on: { label: 'Join on', viLabel: 'Cột khóa chung', display: 'chips' }, how: { label: 'Keep', viLabel: 'Kiểu giữ dòng' } },
}

const ENUMS: Record<string, Record<string, { en: string; vi: string }>> = {
  'group_by.aggregations': {
    sum: { en: 'Sum', vi: 'Tổng (Sum)' },
    mean: { en: 'Average', vi: 'Trung bình (Mean)' },
    min: { en: 'Minimum', vi: 'Nhỏ nhất (Min)' },
    max: { en: 'Maximum', vi: 'Lớn nhất (Max)' },
    count: { en: 'Count', vi: 'Số lượng (Count)' },
    median: { en: 'Median', vi: 'Trung vị (Median)' },
    std: { en: 'Std deviation', vi: 'Độ lệch chuẩn (Std)' },
    first: { en: 'First', vi: 'Giá trị đầu' },
    last: { en: 'Last', vi: 'Giá trị cuối' },
  },
  'drop_duplicates.keep': {
    first: { en: 'First occurrence', vi: 'Lần xuất hiện đầu tiên' },
    last: { en: 'Last occurrence', vi: 'Lần xuất hiện cuối cùng' },
    any: { en: 'Any one', vi: 'Một dòng bất kỳ' },
    none: { en: 'None (drop every duplicate)', vi: 'Không giữ (xóa hết dòng trùng)' },
  },
  'str_case.case': {
    upper: { en: 'UPPERCASE', vi: 'CHỮ IN HOA' },
    lower: { en: 'lowercase', vi: 'chữ in thường' },
    title: { en: 'Title Case', vi: 'Viết Hoa Đầu Từ' },
  },
  'rank.method': {
    average: { en: 'Average', vi: 'Hạng trung bình' },
    min: { en: 'Lowest', vi: 'Hạng nhỏ nhất' },
    max: { en: 'Highest', vi: 'Hạng lớn nhất' },
    dense: { en: 'Dense', vi: 'Hạng liên tiếp (Dense)' },
    ordinal: { en: 'In order of appearance', vi: 'Theo thứ tự xuất hiện' },
    random: { en: 'Random', vi: 'Ngẫu nhiên' },
  },
  'date_part.part': {
    year: { en: 'Year', vi: 'Năm' },
    quarter: { en: 'Quarter', vi: 'Quý' },
    month: { en: 'Month', vi: 'Tháng' },
    week: { en: 'Week of year', vi: 'Tuần trong năm' },
    weekday: { en: 'Day of week', vi: 'Thứ trong tuần' },
    day: { en: 'Day of month', vi: 'Ngày trong tháng' },
    ordinal_day: { en: 'Day of year', vi: 'Ngày trong năm' },
    hour: { en: 'Hour', vi: 'Giờ' },
    minute: { en: 'Minute', vi: 'Phút' },
    second: { en: 'Second', vi: 'Giây' },
  },
  'union.how': {
    vertical: { en: 'Same columns, strict types', vi: 'Cùng cột, kiểm tra chặt kiểu dữ liệu' },
    vertical_relaxed: { en: 'Same columns', vi: 'Cùng các cột' },
    diagonal: { en: 'All columns, strict types', vi: 'Tất cả cột, kiểm tra chặt kiểu dữ liệu' },
    diagonal_relaxed: { en: 'All columns', vi: 'Tất cả các cột' },
  },
  'join.how': {
    inner: { en: 'Matching rows only', vi: 'Chỉ giữ dòng khớp cả hai bên (Inner)' },
    left: { en: 'All rows from the left', vi: 'Giữ tất cả dòng bảng trái (Left)' },
    right: { en: 'All rows from the right', vi: 'Giữ tất cả dòng bảng phải (Right)' },
    full: { en: 'All rows from both', vi: 'Giữ tất cả dòng cả hai bảng (Full)' },
    semi: { en: 'Left rows that have a match', vi: 'Dòng bảng trái có khớp (Semi)' },
    anti: { en: 'Left rows with no match', vi: 'Dòng bảng trái không khớp (Anti)' },
  },
  'cast.types': {
    String: { en: 'Text', vi: 'Văn bản (String)' },
    Int64: { en: 'Whole number', vi: 'Số nguyên (Int64)' },
    Float64: { en: 'Decimal number', vi: 'Số thập phân (Float64)' },
    Boolean: { en: 'True / False', vi: 'Đúng / Sai (Boolean)' },
    Date: { en: 'Date', vi: 'Ngày (Date)' },
    Datetime: { en: 'Date & time', vi: 'Ngày & giờ (Datetime)' },
  },
}

export function humanize(name: string) {
  const text = name.replace(/_/g, ' ').trim()
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export function nodeLabel(type: string) {
  const info = NODES[type]
  if (!info) return humanize(type)
  return getLocale() === 'vi' ? info.viLabel : info.label
}

export function nodeHint(type: string) {
  const info = NODES[type]
  if (!info) return ''
  return getLocale() === 'vi' ? info.viHint : info.hint
}

export function nodeSearchText(type: string) {
  const info = NODES[type]
  if (!info) return type
  return `${type} ${info.label} ${info.viLabel} ${info.hint} ${info.viHint}`.toLowerCase()
}

export function nodeGroup(type: string) {
  return NODES[type]?.group
}

export function paramInfo(type: string, field: string): LocalizedParamInfo | undefined {
  const raw = PARAMS[type]?.[field]
  if (!raw) return undefined
  const vi = getLocale() === 'vi'
  return {
    label: vi ? raw.viLabel : raw.label,
    help: vi ? (raw.viHelp ?? raw.help) : raw.help,
    placeholder: vi ? (raw.viPlaceholder ?? raw.placeholder) : raw.placeholder,
    level: raw.level,
    display: raw.display,
    add: vi ? (raw.viAdd ?? raw.add) : raw.add,
    exclude: raw.exclude,
  }
}

export function paramLabel(type: string, field: string) {
  return paramInfo(type, field)?.label ?? humanize(field)
}

const FIELD_SECTIONS: Record<string, Record<string, { title: string; viTitle: string; note: string; viNote: string }>> = {
  derive: {
    column: { title: 'Column', viTitle: 'Cột', note: 'The new column this node adds.', viNote: 'Cột mới mà node này thêm vào.' },
    expression: { title: 'Expression', viTitle: 'Biểu thức', note: 'How each value of that column is calculated.', viNote: 'Cách tính giá trị của cột đó trên từng dòng.' },
  },
}

export function fieldSection(type: string, field: string): { title: string; note: string } | undefined {
  const section = FIELD_SECTIONS[type]?.[field]
  if (!section) return undefined
  return getLocale() === 'vi' ? { title: section.viTitle, note: section.viNote } : { title: section.title, note: section.note }
}

const FIELD_ORDER: Record<string, string[]> = {
  derive: ['column', 'expression'],
}

export function orderFields<T extends { name: string }>(type: string, fields: T[]): T[] {
  const order = FIELD_ORDER[type]
  if (!order) return fields
  const rank = (name: string) => {
    const index = order.indexOf(name)
    return index === -1 ? order.length : index
  }
  return [...fields].sort((a, b) => rank(a.name) - rank(b.name))
}

const DTYPE_GROUP_LABELS: Record<string, { en: string; vi: string }> = {
  numeric: { en: 'number', vi: 'số' },
  string: { en: 'text', vi: 'văn bản' },
  text: { en: 'text', vi: 'văn bản' },
  temporal: { en: 'date', vi: 'ngày giờ' },
  boolean: { en: 'true/false', vi: 'đúng/sai' },
}

export function dtypeGroupLabel(group: string) {
  const entry = DTYPE_GROUP_LABELS[group]
  if (!entry) return group
  return getLocale() === 'vi' ? entry.vi : entry.en
}

const PORT_LABELS: Record<string, { en: string; vi: string }> = {
  left: { en: 'Left table', vi: 'Bảng trái' },
  right: { en: 'Right table', vi: 'Bảng phải' },
}

export function portLabel(port: string) {
  const entry = PORT_LABELS[port]
  if (!entry) return humanize(port)
  return getLocale() === 'vi' ? entry.vi : entry.en
}

export function paramLevel(type: string, field: string): 'normal' | 'advanced' | 'hidden' {
  if (field === 'bucket') return 'hidden'
  return PARAMS[type]?.[field]?.level ?? 'normal'
}

export function enumLabel(type: string, field: string, option: string) {
  const entry = ENUMS[`${type}.${field}`]?.[option]
  if (!entry) return option
  return getLocale() === 'vi' ? entry.vi : entry.en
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
  const custom = paramInfo(type, field)?.placeholder
  if (custom) return custom
  if (typeName === 'int' || typeName === 'float') return tr('Nhập số', 'Number')
  if (typeName.startsWith('list[')) return tr('Phân cách bằng dấu phẩy', 'Separate with commas')
  return ''
}
