import { FormEvent, useState } from 'react'
import { Modal } from '@/shared/components/ui/Modal'
import { Input } from '@/shared/components/ui/Input'
import { Button } from '@/shared/components/ui/Button'
import { Select } from '@/shared/components/ui/Select'
import { Segmented } from '@/shared/components/ui/Segmented'
import { useRegisterNode } from '@/modules/editor/nodes/hooks'
import { NUMBER_PATTERN } from '../lib/expression'

interface RegisterNodeDialogProps {
  workspaceId: string
  onClose: () => void
}

interface Preset {
  id: string
  label: string
  needsNumber: boolean
  build: (amount: string) => string
}

type Mode = 'preset' | 'formula'

const MODE_OPTIONS: { value: Mode; label: string }[] = [
  { value: 'preset', label: 'Simple' },
  { value: 'formula', label: 'Formula' },
]

function literal(amount: string) {
  const text = amount.trim()
  return text.startsWith('-') ? `(0 - ${text.slice(1)})` : text
}

const PRESETS: Preset[] = [
  { id: 'multiply', label: 'Multiply by', needsNumber: true, build: (n) => `value * ${literal(n)}` },
  { id: 'divide', label: 'Divide by', needsNumber: true, build: (n) => `value / ${literal(n)}` },
  { id: 'add', label: 'Add', needsNumber: true, build: (n) => `value + ${literal(n)}` },
  { id: 'subtract', label: 'Subtract', needsNumber: true, build: (n) => `value - ${literal(n)}` },
  { id: 'remainder', label: 'Remainder after dividing by', needsNumber: true, build: (n) => `value % ${literal(n)}` },
  { id: 'atleast', label: 'At least (raise smaller values to)', needsNumber: true, build: (n) => `pl.when(value < ${literal(n)}).then(${literal(n)}).otherwise(value)` },
  { id: 'atmost', label: 'At most (lower larger values to)', needsNumber: true, build: (n) => `pl.when(value > ${literal(n)}).then(${literal(n)}).otherwise(value)` },
  { id: 'greater', label: 'Is greater than (true / false)', needsNumber: true, build: (n) => `value > ${literal(n)}` },
  { id: 'abs', label: 'Absolute value', needsNumber: false, build: () => 'pl.when(value < 0).then(0 - value).otherwise(value)' },
  { id: 'share', label: 'Share of total (%)', needsNumber: false, build: () => 'value / value.sum() * 100' },
  { id: 'center', label: 'Subtract the average', needsNumber: false, build: () => 'value - value.mean()' },
]

const PRESET_OPTIONS = PRESETS.map((preset) => ({ value: preset.id, label: preset.label }))

export function RegisterNodeDialog({ workspaceId, onClose }: RegisterNodeDialogProps) {
  const [name, setName] = useState('')
  const [mode, setMode] = useState<Mode>('preset')
  const [presetId, setPresetId] = useState(PRESETS[0].id)
  const [amount, setAmount] = useState('')
  const [formula, setFormula] = useState('')
  const [description, setDescription] = useState('')
  const registerNode = useRegisterNode(workspaceId)

  const preset = PRESETS.find((item) => item.id === presetId) ?? PRESETS[0]
  const amountValid = !preset.needsNumber || NUMBER_PATTERN.test(amount.trim())
  const expression = mode === 'preset' ? (amountValid ? preset.build(amount) : '') : formula.trim()
  const amountError = mode === 'preset' && preset.needsNumber && amount.trim() !== '' && !amountValid

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    registerNode.mutate({ name: name.trim(), expression, description: description.trim() }, { onSuccess: onClose })
  }

  return (
    <Modal title="New custom node" onClose={onClose}>
      <form onSubmit={handleSubmit}>
        <div className="field">
          <label className="field-label">Name</label>
          <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. double_price" />
          <p className="hint m-0">Letters, digits and underscores only.</p>
        </div>

        <div className="field">
          <label className="field-label">What it does to each column</label>
          <Segmented value={mode} options={MODE_OPTIONS} onChange={setMode} />
        </div>

        {mode === 'preset' ? (
          <div className="field">
            <Select value={presetId} options={PRESET_OPTIONS} onChange={setPresetId} />
            {preset.needsNumber && (
              <div style={{ marginTop: 8 }}>
                <Input value={amount} inputMode="decimal" placeholder="Number" aria-invalid={amountError} onChange={(event) => setAmount(event.target.value)} />
                {amountError && <span className="err">Enter a number, for example 2.5</span>}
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
              Use value for the cells of each column. Arithmetic, comparisons, sum / mean / min / max / median / std / count / first / last and
              when … then … otherwise are available.
            </p>
          </div>
        )}

        <div className="field">
          <label className="field-label">Description</label>
          <Input value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Optional" />
        </div>

        {registerNode.isError && <p className="err m-0">{registerNode.error.message}</p>}

        <div className="modal-actions">
          <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={registerNode.isPending}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="sm" loading={registerNode.isPending} disabled={!name.trim() || !expression}>
            Create
          </Button>
        </div>
      </form>
    </Modal>
  )
}
