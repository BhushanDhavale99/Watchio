import { Toaster as SonnerToaster } from 'sonner'

export function WatchioToaster() {
  return (
    <SonnerToaster
      theme="dark"
      position="bottom-right"
      toastOptions={{
        style: {
          background: '#121627',
          border: '1px solid rgba(255, 255, 255, 0.12)',
          color: '#F8FAFC',
          fontFamily: 'var(--font-sans)'
        }
      }}
    />
  )
}
