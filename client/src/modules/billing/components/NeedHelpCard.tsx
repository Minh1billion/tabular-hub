import { ChevronIcon, HelpIcon } from '@/shared/components/ui/icons'
import { useLocale } from '@/shared/hooks/useLocale'
import { PanelHead } from './PanelHead'

export function NeedHelpCard() {
  const { t } = useLocale()
  const faqItems = [
    {
      question: t('Tôi có thể đổi gói bất cứ lúc nào không?', 'Can I switch plans anytime?'),
      answer: t(
        'Có. Nâng cấp có hiệu lực ngay lập tức và được tính phí theo tỷ lệ thời gian còn lại. Để hạ gói hoặc hủy gói, hãy dùng nút "Quản lý thanh toán" ở phía trên.',
        'Yes. Upgrades apply immediately and are billed pro rata. To downgrade or cancel, use the "Manage billing" button above.',
      ),
    },
    {
      question: t('Điều gì xảy ra nếu tôi vượt dung lượng lưu trữ?', 'What happens if I exceed storage?'),
      answer: t(
        'Các lượt tải lên mới bị chặn và kết quả của lượt chạy sẽ không được lưu nếu vượt hạn mức, cho đến khi bạn giải phóng dung lượng hoặc nâng cấp. Nếu mức sử dụng đã vượt hạn mức (ví dụ sau khi hạ gói), bạn có một khoảng thời gian để dọn dẹp trước khi Workspace chuyển sang chỉ đọc; bạn vẫn có thể xem, xuất và xóa dữ liệu.',
        'New uploads are blocked and run outputs that would exceed the limit are not saved until you free up space or upgrade. If your usage is already over the limits (for example after a downgrade), you get a cleanup period before your workspaces become read-only; you can still view, export and delete data.',
      ),
    },
    {
      question: t('Làm sao để cập nhật phương thức thanh toán?', 'How do I update my payment method?'),
      answer: t(
        'Nhấn nút "Quản lý thanh toán" ở phía trên để mở cổng quản lý thanh toán Stripe của bạn. Nút này chỉ hiện khi bạn đang dùng gói trả phí.',
        'Use the "Manage billing" button above to open your Stripe billing portal. The button only appears on paid plans.',
      ),
    },
  ]

  return (
    <div className="panel faq">
      <PanelHead icon={HelpIcon} accent="var(--accent-teal)" title={t('Cần hỗ trợ?', 'Need help?')} />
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
