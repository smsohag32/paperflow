import * as React from 'react'
import { usePreferences } from '@/stores/preferences'

/** Keeps the `dark` and `reduce-motion` classes on <html> in step with user preferences. */
export function useThemeSync() {
  const theme = usePreferences((s) => s.theme)
  const reduceMotion = usePreferences((s) => s.reduceMotion)

  React.useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && mq.matches)
      document.documentElement.classList.toggle('dark', dark)
    }
    apply()
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [theme])

  React.useEffect(() => {
    document.documentElement.classList.toggle('reduce-motion', reduceMotion)
  }, [reduceMotion])
}
