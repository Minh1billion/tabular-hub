import { PropsWithChildren } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClient } from '@/shared/lib/query-client'
import { LoginModalProvider } from '@/modules/auth/components/LoginModal'
import { FeaturesProvider } from '@/modules/features/hooks'
import { TooltipLayer } from '@/shared/components/ui/TooltipLayer'

export function Providers({ children }: PropsWithChildren) {
  return (
    <QueryClientProvider client={queryClient}>
      <FeaturesProvider>
        <LoginModalProvider>{children}</LoginModalProvider>
      </FeaturesProvider>
      <TooltipLayer />
    </QueryClientProvider>
  )
}
