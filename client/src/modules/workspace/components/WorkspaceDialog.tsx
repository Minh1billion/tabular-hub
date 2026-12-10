import { FormEvent, useState } from 'react'
import { ApiError } from '@/shared/lib/api-client'
import { Button } from '@/shared/components/ui/Button'
import { Input } from '@/shared/components/ui/Input'
import { Modal } from '@/shared/components/ui/Modal'
import { AlertIcon } from '@/shared/components/ui/icons'
import { useLocale } from '@/shared/hooks/useLocale'
import { UpgradeHint } from '@/modules/billing/components/UpgradeHint'
import { useSubscription } from '@/modules/billing/hooks'
import { useCreateWorkspace, useRenameWorkspace } from '../hooks'
import { Workspace } from '../types'

type WorkspaceDialogProps =
  | { mode: 'create'; workspace?: undefined; onClose: () => void; onDone?: (workspaceId: string) => void }
  | { mode: 'rename'; workspace: Pick<Workspace, 'id' | 'name'>; onClose: () => void; onDone?: (workspaceId: string) => void }

export function WorkspaceDialog({ mode, workspace, onClose, onDone }: WorkspaceDialogProps) {
  const { t } = useLocale()
  const create = useCreateWorkspace()
  const rename = useRenameWorkspace()
  const [name, setName] = useState(workspace?.name ?? '')
  const [error, setError] = useState<string | null>(null)
  const [limited, setLimited] = useState(false)
  const { data: subscription } = useSubscription()
  const pending = create.isPending || rename.isPending
  const atLimit = mode === 'create' && subscription != null && subscription.workspace_count >= subscription.max_workspaces

  function handleError(e: unknown) {
    setLimited(e instanceof ApiError && e.status === 402)
    setError(e instanceof Error ? e.message : t('Đã xảy ra lỗi. Vui lòng thử lại.', 'Something went wrong. Please try again.'))
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed || pending || atLimit) return
    setError(null)
    setLimited(false)

    if (mode === 'create') {
      create.mutate(
        { name: trimmed },
        {
          onSuccess: (created) => {
            onDone?.(created.id)
            onClose()
          },
          onError: handleError,
        },
      )
    } else if (workspace) {
      rename.mutate(
        { id: workspace.id, name: trimmed },
        {
          onSuccess: () => {
            onDone?.(workspace.id)
            onClose()
          },
          onError: handleError,
        },
      )
    }
  }

  return (
    <Modal title={mode === 'create' ? t('Tạo Workspace mới', 'New workspace') : t('Đổi tên Workspace', 'Rename workspace')} onClose={onClose}>
      <form onSubmit={handleSubmit}>
        <div className="field">
          <label className="field-label" htmlFor="workspace-name">
            {t('Tên Workspace', 'Workspace name')}
          </label>
          <Input
            id="workspace-name"
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('VD: Phân tích doanh thu Q4', 'e.g. Growth Experiments')}
            maxLength={200}
          />
        </div>
        {atLimit && subscription && (
          <div className="note-bar">
            <AlertIcon />
            <div>
              <p className="m-0">
                {t(
                  `Bạn đã đạt giới hạn ${subscription.max_workspaces} Workspace của gói hiện tại. Hãy xóa Workspace không còn dùng để tạo thêm.`,
                  `You've reached the limit of ${subscription.max_workspaces} workspaces on your plan. Delete a workspace you no longer need to make room.`,
                )}
              </p>
              <UpgradeHint reason="workspaces" subscription={subscription} onNavigate={onClose} className="mt-1" />
            </div>
          </div>
        )}
        {error && (
          <p className="err m-0 mb-3">
            {error}
            {limited && subscription && <UpgradeHint reason="workspaces" subscription={subscription} onNavigate={onClose} className="mt-1" />}
          </p>
        )}
        <div className="modal-actions">
          <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={pending}>
            {t('Hủy', 'Cancel')}
          </Button>
          <Button type="submit" size="sm" loading={pending} disabled={!name.trim() || atLimit}>
            {mode === 'create' ? t('Tạo mới', 'Create') : t('Lưu', 'Save')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
