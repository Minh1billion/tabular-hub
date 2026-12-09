import { apiClient } from '@/shared/lib/api-client'
import { Features } from './types'

export function getFeatures() {
  return apiClient.get<Features>('/features')
}
