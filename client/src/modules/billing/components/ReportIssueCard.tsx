import { ArrowRightIcon, MessageIcon } from '@/shared/components/ui/icons'
import { useLocale } from '@/shared/hooks/useLocale'
import { PanelHead } from './PanelHead'

const TABULAR_HUB_ISSUES_URL = 'https://github.com/Minh1billion/tabular-hub/issues'

export function ReportIssueCard() {
  const { t } = useLocale()
  return (
    <div className="panel report">
      <PanelHead icon={MessageIcon} accent="var(--accent-plum)" title={t('Vẫn còn thắc mắc hoặc góp ý?', 'Still have a question or complaint?')} />
      <p>{t('Tạo một issue trên kho mã nguồn Tabular Hub và chúng tôi sẽ phản hồi sớm nhất.', "Open an issue on the Tabular Hub repo and we'll get back to you.")}</p>
      <a href={TABULAR_HUB_ISSUES_URL} target="_blank" rel="noreferrer" className="btn btn-outline btn-sm">
        {t('Báo lỗi / Góp ý', 'Open an issue')}
        <ArrowRightIcon className="w-3.5 h-3.5" />
      </a>
    </div>
  )
}
