import { useWorkspaces } from '@/modules/workspace/hooks'
import { useSubscription, useWorkspaceSubscription } from './hooks'

export function useWorkspacePlan(workspaceId: string | undefined) {
  const { data: workspaces } = useWorkspaces()
  const ownSubscription = useSubscription()
  const sharedWorkspaceId = workspaces?.find((workspace) => workspace.id === workspaceId && workspace.role !== 'owner')?.id
  const ownerSubscription = useWorkspaceSubscription(sharedWorkspaceId)
  const isShared = Boolean(sharedWorkspaceId)

  return {
    subscription: isShared ? ownerSubscription.data : ownSubscription.data,
    isShared,
  }
}
