import { ComponentType, SVGProps } from 'react'
import { Hotkey, HotkeyHandler } from '@/shared/hooks/useHotkeys'
import {
  CloseIcon,
  CopyIcon,
  DockIcon,
  DuplicateIcon,
  FitIcon,
  HandIcon,
  KeyboardIcon,
  MoreIcon,
  MouseIcon,
  NodesIcon,
  PanelIcon,
  PasteIcon,
  PencilIcon,
  PlayIcon,
  PlusIcon,
  RedoIcon,
  SelectBoxIcon,
  TrashIcon,
  UndoIcon,
  ZoomIcon,
} from '@/shared/components/ui/icons'

export type IconType = ComponentType<SVGProps<SVGSVGElement>>

export type ShortcutGroup = 'General' | 'Canvas'

export const GROUP_ICONS: Record<ShortcutGroup | 'Mouse', IconType> = {
  General: KeyboardIcon,
  Canvas: NodesIcon,
  Mouse: MouseIcon,
}

interface ShortcutDef {
  label: string
  viLabel: string
  group: ShortcutGroup
  icon: IconType
  combos: string[]
  show?: string[]
}

export const SHORTCUTS = {
  run: { label: 'Run pipeline', viLabel: 'Chạy pipeline', group: 'General', icon: PlayIcon, combos: ['mod+enter'] },
  sidebar: { label: 'Toggle tools sidebar', viLabel: 'Đóng / mở thanh công cụ bên trái', group: 'General', icon: PanelIcon, combos: ['mod+b'] },
  panel: { label: 'Toggle bottom panel', viLabel: 'Đóng / mở bảng điều khiển dưới', group: 'General', icon: DockIcon, combos: ['mod+j'] },
  undo: { label: 'Undo', viLabel: 'Hoàn tác', group: 'Canvas', icon: UndoIcon, combos: ['mod+z'] },
  redo: { label: 'Redo', viLabel: 'Làm lại', group: 'Canvas', icon: RedoIcon, combos: ['mod+shift+z', 'mod+y'], show: ['mod+shift+z'] },
  copy: { label: 'Copy selected nodes', viLabel: 'Sao chép các node đã chọn', group: 'Canvas', icon: CopyIcon, combos: ['mod+c'] },
  paste: { label: 'Paste nodes', viLabel: 'Dán node', group: 'Canvas', icon: PasteIcon, combos: ['mod+v'] },
  duplicate: { label: 'Duplicate selected nodes', viLabel: 'Nhân bản các node đã chọn', group: 'Canvas', icon: DuplicateIcon, combos: ['mod+d'] },
  remove: { label: 'Delete selection', viLabel: 'Xóa phần tử đã chọn', group: 'Canvas', icon: TrashIcon, combos: ['delete', 'backspace'], show: ['delete'] },
  rename: { label: 'Rename selected node', viLabel: 'Đổi tên node đang chọn', group: 'Canvas', icon: PencilIcon, combos: ['f2', 'enter'], show: ['f2'] },
  fit: { label: 'Fit whole pipeline in view', viLabel: 'Thu phóng vừa toàn bộ pipeline', group: 'Canvas', icon: FitIcon, combos: ['shift+1'] },
  zoomSelected: { label: 'Zoom to selected node', viLabel: 'Phóng tới node đang chọn', group: 'Canvas', icon: ZoomIcon, combos: ['shift+2'] },
  deselect: { label: 'Clear selection', viLabel: 'Bỏ chọn', group: 'Canvas', icon: CloseIcon, combos: ['escape'] },
} satisfies Record<string, ShortcutDef>

export type ShortcutId = keyof typeof SHORTCUTS

export const MOUSE_HINTS: { label: string; viLabel: string; icon: IconType; keys: string[]; viKeys?: string[] }[] = [
  { label: 'Select several nodes with a box', viLabel: 'Kéo khung chọn nhiều node', icon: SelectBoxIcon, keys: ['Drag empty space'], viKeys: ['Kéo vùng trống'] },
  { label: 'Add or remove from selection', viLabel: 'Thêm hoặc bớt khỏi vùng chọn', icon: PlusIcon, keys: ['mod', 'Click'], viKeys: ['mod', 'Nhấp chuột'] },
  { label: 'Zoom canvas', viLabel: 'Thu phóng canvas', icon: ZoomIcon, keys: ['Scroll'], viKeys: ['Cuộn chuột'] },
  { label: 'Pan canvas', viLabel: 'Di chuyển vùng nhìn canvas', icon: HandIcon, keys: ['Space', 'Drag'], viKeys: ['Space', 'Kéo'] },
  { label: 'Node or connection menu', viLabel: 'Mở menu chuột phải của node / kết nối', icon: MoreIcon, keys: ['Right-click'], viKeys: ['Chuột phải'] },
]

export function bind(id: ShortcutId, handler: HotkeyHandler, allowInInput = false): Hotkey[] {
  return SHORTCUTS[id].combos.map((combo) => ({ combo, handler, allowInInput, lock: id }))
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)

const CAPS: Record<string, string> = {
  mod: isMac ? '⌘' : 'Ctrl',
  shift: isMac ? '⇧' : 'Shift',
  alt: isMac ? '⌥' : 'Alt',
  enter: 'Enter',
  delete: 'Del',
  backspace: '⌫',
  escape: 'Esc',
}

export function formatKey(token: string) {
  const lower = token.toLowerCase()
  return CAPS[lower] ?? (token.length === 1 ? token.toUpperCase() : token)
}

export function formatCombo(combo: string) {
  return combo.split('+').map(formatKey)
}
