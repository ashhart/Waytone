import { useEffect, useState } from 'react'
import { Platform, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { router, useIsFocused } from 'expo-router'
import { useAppSettings } from '../lib/SettingsContext'
import { useGuidance } from '../lib/guidance/useGuidance'
import { Body, Button, Heading, Screen, useColors } from '../components/ui'
import { WaytoneSignal } from '../components/WaytoneSignal'
import { Symbol, type SymbolName } from '../components/Symbol'
import * as Voice from '../../modules/tensorfold-voice/src'

function Feature({ icon, title, detail }: { icon: SymbolName; title: string; detail: string }) {
  const colors = useColors()
  const { fontScale } = useWindowDimensions()
  return (
    <View accessible accessibilityLabel={`${title}. ${detail}`} style={styles.feature}>
      {fontScale < 1.6 && <View style={styles.icon}><Symbol name={icon} color={colors.accent} size={30} /></View>}
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={{ fontSize: 18, fontWeight: '600', color: colors.text, letterSpacing: -0.25 }}>{title}</Text>
        <Body muted>{detail}</Body>
      </View>
    </View>
  )
}

export default function Setup() {
  const { settings, update } = useAppSettings()
  const guide = useGuidance()
  const focused = useIsFocused()
  const [speechUnavailable, setSpeechUnavailable] = useState(false)
  const { height, fontScale } = useWindowDimensions()
  const compact = height / fontScale < 740
  const shortScreen = height < 700 && fontScale < 1.3
  const listening = settings.continuousListening
    ? 'Waytone listens after each answer.'
    : 'Tap Ask by voice to speak.'

  useEffect(() => {
    if (!focused || Platform.OS === 'web') return
    void Voice.speak(`Welcome to Waytone. Keep using your usual mobility aid. Choose Guided practice to learn the controls before turning on the camera. Choose Start Waytone to begin. Tap the main area to ask or interrupt. ${listening} Pause stops the camera and microphone.`, {
      rate: settings.speechRate, priority: 'answer', interrupt: true, speakerFallback: settings.speakerFallback,
    }).catch(() => setSpeechUnavailable(true))
    return () => { void Voice.stopSpeaking().catch(() => {}) }
  }, [focused, listening, settings.speechRate, settings.speakerFallback])

  async function finish() {
    await update({ onboardingComplete: true })
    router.dismissTo('/guide')
    if (Platform.OS !== 'web' && (guide.state === 'paused' || guide.state === 'error')) {
      void guide.start()
    }
  }

  return (
    <Screen footer={<>
      <Button compact secondary icon="practice" label="Guided practice" hint="Try the controls with the camera and microphone off" onPress={() => router.push('/practice')} />
      <Button label="Start Waytone" hint="Opens camera and voice guidance" onPress={() => void finish()} />
    </>}>
      <View style={[styles.welcome, { gap: compact ? 18 : 34 }]}>
        <View style={{ alignItems: 'center', justifyContent: 'center', flexDirection: shortScreen ? 'row' : 'column', gap: 14 }}>
          {fontScale < 1.6 && <WaytoneSignal mode="welcome" size={shortScreen ? 56 : compact ? 96 : Math.min(184, height * 0.18)} />}
          <Heading center>{shortScreen ? 'Waytone' : 'Welcome to Waytone'}</Heading>
        </View>
        <View style={{ gap: compact ? 18 : 24 }}>
          <Feature icon="scan" title="Point your camera"
            detail="Hear what’s ahead, look for a free seat or read a sign aloud." />
          <Feature icon="voice" title={settings.continuousListening ? 'Speak hands-free' : 'Ask by voice'}
            detail={`${listening} Pause stops the camera and mic.`} />
          <Feature icon="privacy" title="Private by design"
            detail="Waytone processes images and speech on your device." />
          {speechUnavailable && <Body center muted>Spoken setup is unavailable. You can continue with VoiceOver or TalkBack.</Body>}
        </View>
      </View>
      <Body center muted small>Keep using your usual mobility aid. Waytone can miss hazards and can’t tell you when to cross.</Body>
    </Screen>
  )
}

const styles = StyleSheet.create({
  welcome: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 6, paddingBottom: 8 },
  feature: { flexDirection: 'row', alignItems: 'flex-start', gap: 16 },
  icon: { width: 36, paddingTop: 4, alignItems: 'center' },
})
