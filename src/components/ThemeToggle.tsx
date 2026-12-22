import { Moon, Sun } from 'lucide-react'
import { useTheme } from '../lib/themeContext'

interface ThemeToggleProps {
  compact?: boolean
}

export function ThemeToggle({ compact = false }: ThemeToggleProps) {
  const { theme, setTheme } = useTheme()

  if (compact) {
    return (
      <button
        type="button"
        onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
        aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
        className="theme-transition inline-flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] active:scale-95"
      >
        {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
      </button>
    )
  }

  return (
    <div
      role="group"
      aria-label="Appearance theme"
      className="theme-transition inline-flex items-center rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-1"
    >
      <button
        type="button"
        onClick={() => setTheme('dark')}
        aria-pressed={theme === 'dark'}
        className={`theme-transition inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${
          theme === 'dark'
            ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)] shadow-xs'
            : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
        }`}
      >
        <Moon className="h-3.5 w-3.5" />
        Dark
      </button>
      <button
        type="button"
        onClick={() => setTheme('light')}
        aria-pressed={theme === 'light'}
        className={`theme-transition inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${
          theme === 'light'
            ? 'bg-[var(--surface)] text-[var(--text-primary)] shadow-xs'
            : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
        }`}
      >
        <Sun className="h-3.5 w-3.5" />
        Light
      </button>
    </div>
  )
}
