import { FormEvent, useState } from 'react'
import { Modal } from '@/shared/components/ui/Modal'
import { Input } from '@/shared/components/ui/Input'
import { Button } from '@/shared/components/ui/Button'
import { Select } from '@/shared/components/ui/Select'
import { Segmented } from '@/shared/components/ui/Segmented'
import { useLocale } from '@/shared/hooks/useLocale'
import { useRegisterNode } from '@/modules/editor/nodes/hooks'
import { NUMBER_PATTERN } from '../lib/expression'

interface RegisterNodeDialogProps {
  workspaceId: string
  onClose: () => void
}

interface Preset {
  id: string
  label: string
  viLabel: string
  needsNumber: boolean
  build: (amount: string) => string
}

type Mode = 'preset' | 'formula'

function literal(amount: string) {
  const text = amount.trim()
  return text.startsWith('-') ? `(0 - ${text.slice(1)})` : text
}

const PRESETS: Preset[] = [
  { id: 'multiply', label: 'Multiply by', viLabel: 'Nhân với', needsNumber: true, build: (n) => `value * ${literal(n)}` },
  { id: 'divide', label: 'Divide by', viLabel: 'Chia cho', needsNumber: true, build: (n) => `value / ${literal(n)}` },
  { id: 'add', label: 'Add', viLabel: 'Cộng thêm', needsNumber: true, build: (n) => `value + ${literal(n)}` },
  { id: 'subtract', label: 'Subtract', viLabel: 'Trừ đi', needsNumber: true, build: (n) => `value - ${literal(n)}` },
  { id: 'remainder', label: 'Remainder after dividing by', viLabel: 'Lấy phần dư khi chia cho', needsNumber: true, build: (n) => `value % ${literal(n)}` },
  { id: 'atleast', label: 'At least (raise smaller values to)', viLabel: 'Tối thiểu (nâng giá trị nhỏ hơn lên)', needsNumber: true, build: (n) => `pl.when(value < ${literal(n)}).then(${literal(n)}).otherwise(value)` },
  { id: 'atmost', label: 'At most (lower larger values to)', viLabel: 'Tối đa (hạ giá trị lớn hơn xuống)', needsNumber: true, build: (n) => `pl.when(value > ${literal(n)}).then(${literal(n)}).otherwise(value)` },
  { id: 'greater', label: 'Is greater than (true / false)', viLabel: 'Lớn hơn (kết quả Đúng / Sai)', needsNumber: true, build: (n) => `value > ${literal(n)}` },
  { id: 'abs', label: 'Absolute value', viLabel: 'Giá trị tuyệt đối', needsNumber: false, build: () => 'pl.when(value < 0).then(0 - value).otherwise(value)' },
  { id: 'share', label: 'Share of total (%)', viLabel: 'Tỷ trọng trên tổng (%)', needsNumber: false, build: () => 'value / value.sum() * 100' },
  { id: 'center', label: 'Subtract the average', viLabel: 'Trừ đi giá trị trung bình', needsNumber: false, build: () => 'value - value.mean()' },
]

export function RegisterNodeDialog({ workspaceId, onClose }: RegisterNodeDialogProps) {
  const { isVi, t } = useLocale()
  const [name, setName] = useState('')
  const [mode, setMode] = useState<Mode>('preset')
  const [presetId, setPresetId] = useState(PRESETS[0].id)
  const [amount, setAmount] = useState('')
  const [formula, setFormula] = useState('')
  const [description, setDescription] = useState('')
  const registerNode = useRegisterNode(workspaceId)

  const modeOptions: { value: Mode; label: string }[] = [
    { value: 'preset', label: t('Đơn giản', 'Simple') },
    { value: 'formula', label: t('Công thức', 'Formula') },
  ]
  const presetOptions = PRESETS.map((item) => ({ value: item.id, label: isVi ? item.viLabel : item.label }))

  const preset = PRESETS.find((item) => item.id === presetId) ?? PRESETS[0]
  const amountValid = !preset.needsNumber || NUMBER_PATTERN.test(amount.trim())
  const expression = mode === 'preset' ? (amountValid ? preset.build(amount) : '') : formula.trim()
  const amountError = mode === 'preset' && preset.needsNumber && amount.trim() !== '' && !amountValid

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    registerNode.mutate({ name: name.trim(), expression, description: description.trim() }, { onSuccess: onClose })
  }

  return (
    <Modal title={t('Tạo node tùy chỉnh mới', 'New custom node')} onClose={onClose}>
      <form onSubmit={handleSubmit}>
        <div className="field">
          <label className="field-label">{t('Tên node', 'Name')}</label>
          <Input value={name} onChange={(event) => setName(event.target.value)} placeholder={t('VD: double_price', 'e.g. double_price')} />
          <p className="hint m-0">{t('Chỉ dùng chữ cái không dấu, chữ số và dấu gạch dưới (_).', 'Letters, digits and underscores only.')}</p>
        </div>

        <div className="field">
          <label className="field-label">{t('Thao tác thực hiện trên từng cột', 'What it does to each column')}</label>
          <Segmented value={mode} options={modeOptions} onChange={setMode} />
        </div>

        {mode === 'preset' ? (
          <div className="field">
            <Select value={presetId} options={presetOptions} onChange={setPresetId} />
            {preset.needsNumber && (
              <div style={{ marginTop: 8 }}>
                <Input value={amount} inputMode="decimal" placeholder={t('Nhập số', 'Number')} aria-invalid={amountError} onChange={(event) => setAmount(event.target.value)} />
                {amountError && <span className="err">{t('Vui lòng nhập một số, ví dụ 2.5', 'Enter a number, for example 2.5')}</span>}
              </div>
            )}
          </div>
        ) : (
          <div className="field">
            <textarea
              value={formula}
              onChange={(event) => setFormula(event.target.value)}
              placeholder="value * 2"
              rows={4}
              spellCheck={false}
              className="input expr-input"
            />
            <p className="hint m-0">
              {t(
                'Dùng biến value đại diện cho ô dữ liệu của mỗi cột. Hỗ trợ các phép tính số học, so sánh, sum / mean / min / max / median / std / count / first / last và biểu thức pl.when(...) .then(...) .otherwise(...).',
                'Use value for the cells of each column. Arithmetic, comparisons, sum / mean / min / max / median / std / count / first / last and when … then … otherwise are available.',
              )}
            </p>
          </div>
        )}

        <div className="field">
          <label className="field-label">{t('Mô tả', 'Description')}</label>
          <Input value={description} onChange={(event) => setDescription(event.target.value)} placeholder={t('Không bắt buộc', 'Optional')} />
        </div>

        {registerNode.isError && <p className="err m-0">{registerNode.error.message}</p>}

        <div className="modal-actions">
          <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={registerNode.isPending}>
            {t('Hủy', 'Cancel')}
          </Button>
          <Button type="submit" variant="primary" size="sm" loading={registerNode.isPending} disabled={!name.trim() || !expression}>
            {t('Tạo mới', 'Create')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
