import { Stack } from 'expo-router'
import { SettingsProvider } from '../lib/SettingsContext'
import { GuidanceProvider } from '../lib/guidance/useGuidance'

export default function RootLayout() {
  return (
    <SettingsProvider>
      <GuidanceProvider>
        <Stack screenOptions={{ headerShown: false, animation: 'fade' }}>
          <Stack.Screen name="settings" options={{ animation: 'default' }} />
        </Stack>
      </GuidanceProvider>
    </SettingsProvider>
  )
}
