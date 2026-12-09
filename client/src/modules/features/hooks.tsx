import { PropsWithChildren, createContext, useContext } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getFeatures } from './api'
import { Features } from './types'

const DEFAULT_FEATURES: Features = { auth_enabled: true, billing_enabled: true }

const FeaturesContext = createContext<Features>(DEFAULT_FEATURES)

export function useFeatures(): Features {
  return useContext(FeaturesContext)
}

export function FeaturesProvider({ children }: PropsWithChildren) {
  const { data, isLoading } = useQuery({ queryKey: ['features'], queryFn: getFeatures, staleTime: Infinity, retry: 1 })

  if (isLoading) {
    return (
      <div className="splash">
        <div className="spinner" />
      </div>
    )
  }

  return <FeaturesContext.Provider value={data ?? DEFAULT_FEATURES}>{children}</FeaturesContext.Provider>
}
