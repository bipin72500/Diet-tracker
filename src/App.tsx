import { AuthGate } from './features/auth/AuthGate'
import { AppShell } from './features/shell/AppShell'
import { ThemeProvider } from './lib/theme'

export default function App() {
  return (
    <ThemeProvider>
      <AuthGate>{(session) => <AppShell session={session} />}</AuthGate>
    </ThemeProvider>
  )
}
