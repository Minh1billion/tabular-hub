import { apiClient } from '@/shared/lib/api-client'
import {
  AssignableWorkspaceRole,
  CreateWorkspacePayload,
  InviteResult,
  UpdateWorkspacePayload,
  UserSearchItem,
  Workspace,
  WorkspaceListItem,
  WorkspaceMember,
  WorkspaceMembers,
} from './types'

export function listWorkspaces() {
  return apiClient.get<WorkspaceListItem[]>('/workspaces')
}

export function getWorkspace(workspaceId: string) {
  return apiClient.get<Workspace>(`/workspaces/${workspaceId}`)
}

export function createWorkspace(payload: CreateWorkspacePayload) {
  return apiClient.post<Workspace>('/workspaces', payload)
}

export function updateWorkspace(workspaceId: string, payload: UpdateWorkspacePayload) {
  return apiClient.patch<Workspace>(`/workspaces/${workspaceId}`, payload)
}

export function deleteWorkspace(workspaceId: string) {
  return apiClient.delete<void>(`/workspaces/${workspaceId}`)
}

export function listMembers(workspaceId: string) {
  return apiClient.get<WorkspaceMembers>(`/workspaces/${workspaceId}/members`)
}

export function searchUsers(workspaceId: string, q: string) {
  return apiClient.get<UserSearchItem[]>(`/workspaces/${workspaceId}/members/search?q=${encodeURIComponent(q)}`)
}

export function inviteMember(workspaceId: string, email: string, role: AssignableWorkspaceRole) {
  return apiClient.post<InviteResult>(`/workspaces/${workspaceId}/members`, { email, role })
}

export function updateMemberRole(workspaceId: string, userId: string, role: AssignableWorkspaceRole) {
  return apiClient.patch<WorkspaceMember>(`/workspaces/${workspaceId}/members/${userId}`, { role })
}

export function removeMember(workspaceId: string, userId: string) {
  return apiClient.delete<void>(`/workspaces/${workspaceId}/members/${userId}`)
}

export function revokeInvitation(workspaceId: string, invitationId: string) {
  return apiClient.delete<void>(`/workspaces/${workspaceId}/invitations/${invitationId}`)
}