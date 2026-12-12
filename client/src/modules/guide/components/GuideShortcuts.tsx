import { useLocale } from '@/shared/hooks/useLocale'
import { GROUP_ICONS, MOUSE_HINTS, SHORTCUTS, ShortcutGroup, formatKey } from '@/modules/editor/shortcuts'
import { KeyAlternatives } from './KeyCaps'

const GROUPS: ShortcutGroup[] = ['General', 'Canvas']

export function GuideShortcuts() {
  const { isVi, t } = useLocale()
  const groupTitle = (group: ShortcutGroup) => (group === 'General' ? t('Chung', 'General') : 'Canvas')

  return (
    <div className="gd-sc">
      {GROUPS.map((group) => {
        const GroupIcon = GROUP_ICONS[group]
        return (
          <section key={group} className="gd-sc-group">
            <h3>
              <GroupIcon />
              {groupTitle(group)}
            </h3>
            <ul>
              {Object.values(SHORTCUTS)
                .filter((shortcut) => shortcut.group === group)
                .map((shortcut) => {
                  const combos: readonly string[] = 'show' in shortcut ? shortcut.show : shortcut.combos
                  const Icon = shortcut.icon
                  return (
                    <li key={shortcut.label}>
                      <span className="gd-sc-label">
                        <i>
                          <Icon />
                        </i>
                        {isVi ? shortcut.viLabel : shortcut.label}
                      </span>
                      <KeyAlternatives combos={combos} />
                    </li>
                  )
                })}
            </ul>
          </section>
        )
      })}

      <section className="gd-sc-group">
        <h3>
          <GROUP_ICONS.Mouse />
          {t('Chuột', 'Mouse')}
        </h3>
        <ul>
          {MOUSE_HINTS.map((hint) => (
            <li key={hint.label}>
              <span className="gd-sc-label">
                <i>
                  <hint.icon />
                </i>
                {isVi ? hint.viLabel : hint.label}
              </span>
              <span className="gd-combo">
                {(isVi && hint.viKeys ? hint.viKeys : hint.keys).map((key) => (
                  <kbd key={key}>{formatKey(key)}</kbd>
                ))}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}

