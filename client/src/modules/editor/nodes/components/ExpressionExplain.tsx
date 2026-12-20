import { useLocale } from '@/shared/hooks/useLocale'
import { explainExpression } from '../lib/formula/explain'

interface ExpressionExplainProps {
  display: string
  nodeType: string
}

export function ExpressionExplain({ display, nodeType }: ExpressionExplainProps) {
  const { t } = useLocale()
  const explained = explainExpression(display, nodeType)
  if (!explained) return null

  return (
    <div className="expr-explain" aria-live="polite">
      <div className="expr-explain-row meaning">
        <span className="expr-explain-tag">{t('Cách hoạt động', 'What this does')}</span>
        <p className="expr-explain-text">{explained.sentence}</p>
      </div>
      <div className="expr-explain-row math">
        <span className="expr-explain-tag">{t('Dạng toán học', 'As math')}</span>
        <code className="expr-explain-math">{explained.math}</code>
      </div>
    </div>
  )
}
