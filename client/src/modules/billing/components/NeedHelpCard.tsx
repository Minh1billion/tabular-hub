import { ChevronIcon } from '@/shared/components/ui/icons'
import { useLocale } from '@/shared/hooks/useLocale'

export function NeedHelpCard() {
  const { t } = useLocale()
  const faqItems = [
    {
      question: t('Tôi có thể đổi gói bất cứ lúc nào không?', 'Can I switch plans anytime?'),
      answer: t(
        'Có, nâng cấp có hiệu lực ngay lập tức. Hạ gói sẽ áp dụng từ cuối chu kỳ thanh toán hiện tại.',
        'Yes, upgrades apply immediately. Downgrades take effect at the end of your billing period.',
      ),
    },
    {
      question: t('Điều gì xảy ra nếu tôi vượt dung lượng lưu trữ?', 'What happens if I exceed storage?'),
      answer: t(
        'Các lượt tải lên mới sẽ tạm chặn cho đến khi bạn giải phóng dung lượng hoặc nâng cấp lên gói cao hơn.',
        'New uploads are blocked until you free up space or upgrade to a larger plan.',
      ),
    },
    {
      question: t('Làm sao để cập nhật phương thức thanh toán?', 'How do I update my payment method?'),
      answer: t(
        'Nhấn nút "Quản lý thanh toán" ở phía trên để mở cổng quản lý thanh toán Stripe của bạn.',
        'Use the "Manage billing" button above to open your Stripe billing portal.',
      ),
    },
  ]

  return (
    <div className="panel faq">
      <div className="faq-head">
        <h3>{t('Cần hỗ trợ?', 'Need help?')}</h3>
      </div>
      {faqItems.map((item, index) => (
        <details key={item.question} open={index === 0}>
          <summary>
            {item.question}
            <ChevronIcon />
          </summary>
          <p>{item.answer}</p>
        </details>
      ))}
    </div>
  )
}
