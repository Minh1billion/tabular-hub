const icon = (d: string) => (
  <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
)

export const ICONS = {
  undo: icon('M6 3 3 6l3 3M3 6h6a4 4 0 0 1 0 8H7'),
  redo: icon('m10 3 3 3-3 3M13 6H7a4 4 0 0 0 0 8h2'),
  trash: icon('M3 4h10M6 4V2h4v2M4.5 4l.5 10h6l.5-10'),
  wider: icon('M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4'),
  unwrap: icon('M5 2H2v12h3M11 2h3v12h-3M6 8h4'),
  discard: icon('M3 3l10 10M13 3 3 13'),
  code: icon('M5 4 1.5 8 5 12M11 4l3.500 4-3.500 4'),
  blocks: icon('M2 2h5v5H2zM9 9h5v5H9zM4.500 7v4.500H9'),
}
