import { Link } from 'react-router-dom'
import { Button } from '@/shared/components/ui/Button'
import { useLocale } from '@/shared/hooks/useLocale'
import { useSeo } from '@/shared/hooks/useSeo'

export function NotFoundPage() {
  const { t } = useLocale()
  useSeo({ title: t('Không tìm thấy trang | Tabular Hub', 'Page not found | Tabular Hub'), noindex: true })

  return (
    <div className="h-full flex flex-col items-center justify-center gap-3 px-6 text-center bg-surface">
      <div className="rise panel card" style={{ padding: '32px 40px', maxWidth: 420 }}>
        <div className="kicker mb-2">404</div>
        <h1 className="m-0 mb-2 text-[24px] font-bold tracking-tight">{t('Không tìm thấy trang', 'Page not found')}</h1>
        <p className="m-0 mb-5 text-[14px] text-slate">
          {t('Trang bạn đang tìm không tồn tại hoặc đã được chuyển sang đường dẫn khác.', "The page you're looking for doesn't exist or hasn't been built yet.")}
        </p>
        <Link to="/">
          <Button>{t('Về trang chủ', 'Back to home')}</Button>
        </Link>
      </div>
    </div>
  )
}
