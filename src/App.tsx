import { ErrorBoundary } from './components/ErrorBoundary'
import { AuthGate } from './features/auth/AuthGate'
import { AppShell } from './features/shell/AppShell'
import { ThemeProvider } from './lib/theme'

export default function App() {
  return (
    <ThemeProvider>
      <ErrorBoundary>
        <AuthGate>{(session) => <AppShell session={session} />}</AuthGate>
      </ErrorBoundary>
    </ThemeProvider>
  )
}
