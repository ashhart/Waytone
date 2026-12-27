import { useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, Linking, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { router, useIsFocused } from 'expo-router'
import { Body, Button, Heading, NavigationButton, Screen, useColors } from '../components/ui'
import { WaytoneSignal } from '../components/WaytoneSignal'
import { Magnifier } from '../components/Magnifier'
import { useAppSettings } from '../lib/SettingsContext'
import { Symbol } from '../components/Symbol'
import { useGuidance } from '../lib/guidance/useGuidance'
import type { GuidanceController } from '../lib/guidance/types'

const questions = [
  {
    label: 'What’s ahead?', icon: 'ahead', question: 'What is ahead?',
    help: 'Point the camera ahead. Waytone describes nearby objects and estimates their distance when depth is available.',
  },
  {
    label: 'Find a seat', icon: 'seat', question: 'Find a free seat',
    help: 'Point toward the seating area. Waytone can describe a seat that looks empty. Check before sitting down.',
  },
  {
    label: 'Read text', icon: 'text', question: 'Read this',
    help: 'Hold the camera steady and face the text directly. Waytone reads the words it can recognise aloud.',
  },
] as const

type Question = typeof questions[number]

function QuickQuestions({ disabled = false, selected, ask }: {
  disabled?: boolean; selected?: Question; ask(item: Question): void
}) {
  const colors = useColors()
  const { width, fontScale } = useWindowDimensions()
  const { settings } = useAppSettings()
  const vertical = settings.largeControls || width / fontScale < 365
  return (
    <View style={{ flexDirection: vertical ? 'column' : 'row', gap: 10 }}>
      {questions.map((item) => (
        <Pressable key={item.icon} accessibilityRole="button" accessibilityLabel={item.label}
          disabled={disabled} accessibilityState={{ disabled }}
          aria-pressed={Platform.OS === 'web' ? selected === item : undefined} onPress={() => ask(item)}
          style={({ pressed }) => [
            styles.question, vertical ? styles.listItem : styles.tile,
            settings.largeControls && { minHeight: 76 },
            settings.highContrast && { borderColor: colors.divider, borderWidth: 2 },
            { backgroundColor: selected === item ? colors.subtle : colors.card, boxShadow: '0 3px 14px ' + colors.shadow },
            pressed && styles.pressed,
          ]}>
          <Symbol name={item.icon} color={disabled ? colors.disabled : colors.accent} size={settings.largeControls ? 34 : vertical ? 25 : 32} />
          <View style={vertical ? { flex: 1 } : styles.tileLabel}>
            <Text style={{
              color: disabled ? colors.disabled : colors.text, fontSize: settings.largeControls ? 22 : vertical ? 17 : 15, fontWeight: '600',
              letterSpacing: -0.3, textAlign: vertical ? 'left' : 'center',
            }}>{item.label}</Text>
          </View>
        </Pressable>
      ))}
    </View>
  )
}

function WebGuide() {
  const [selected, setSelected] = useState<Question>()
  const { height } = useWindowDimensions()
  return (
    <Screen header={<>
      <Heading>Waytone</Heading>
      <NavigationButton label="Settings" icon="settings" onPress={() => router.push('/settings')} />
    </>} footer={<Button secondary label="Back to setup" onPress={() => router.replace('/setup')} />}>
      <View style={styles.status}>
        <WaytoneSignal size={Math.min(236, height * 0.23)} mode="welcome" />
        <Heading center>Explore Waytone</Heading>
        <Body center muted>Camera and voice guidance run on iOS and Android. Choose a shortcut to learn how it works.</Body>
      </View>
      <QuickQuestions selected={selected} ask={setSelected} />
      <View accessibilityLiveRegion="polite" style={{ minHeight: 96 }}>
        {selected && <Body center>{selected.help}</Body>}
      </View>
    </Screen>
  )
}

function Answer({ guide }: { guide: GuidanceController }) {
  const colors = useColors()
  return (
    <View style={[styles.answer, { backgroundColor: colors.card }]}>
      <View style={styles.answerHeader}>
        <Heading small>Last answer</Heading>
        <Pressable accessibilityRole="button" accessibilityLabel="Repeat" onPress={() => void guide.repeat()}
          style={({ pressed }) => [styles.repeat, pressed && styles.pressed]}>
          <Symbol name="repeat" color={colors.accent} size={17} />
          <Text style={{ fontSize: 16, fontWeight: '600', color: colors.accent }}>Repeat</Text>
        </Pressable>
      </View>
      {!!guide.lastTranscript && <Body small muted>{guide.lastTranscript}</Body>}
      <Body>{guide.lastAnswer}</Body>
    </View>
  )
}

function guideTitle(guide: GuidanceController) {
  if (guide.state === 'error') return 'Can’t start Waytone'
  if (guide.state === 'idle' || guide.state === 'starting') return 'Starting Waytone'
  if (guide.state === 'paused') return 'Paused'
  if (guide.processing) return 'Looking now'
  if (guide.speaking) return 'Speaking'
  if (guide.listening) return 'Listening'
  return 'Ready'
}

export default function Guide() {
  return Platform.OS === 'web' ? <WebGuide /> : <PhoneGuide />
}

function PhoneGuide() {
  const guide = useGuidance()
  const { settings, update } = useAppSettings()
  const colors = useColors()
  const focused = useIsFocused()
  const { height, fontScale } = useWindowDimensions()
  const lastAnnouncement = useRef({ limited: false, listening: false })
  const starting = guide.state === 'starting' || guide.state === 'idle'
  const limited = guide.state === 'degraded'
  const active = guide.state === 'active' || limited
  const listening = active && guide.listening
  const unavailable = guide.state === 'error'
  const route = guide.voice?.route
  const displayAnswer = !!guide.lastAnswer && !guide.processing
  const compact = height / fontScale < 740 || displayAnswer
  const size = compact ? 110 : Math.min(250, height * 0.25)
  const lidar = Platform.OS === 'ios' && guide.depthSupported
  const prompt = active && !guide.processing ? 'Tap anywhere to ask or interrupt.' : ''
  const message = guide.alertMessage || guide.trackingIssue || guide.statusMessage || prompt
  const showCamera = active && settings.magnifier && focused
  const alert = !!guide.alertMessage || !!guide.trackingIssue
  const lastTap = useRef(0)
  const reader = useRef(false)
  const pendingTap = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const latestTalk = useRef(talk)
  latestTalk.current = talk

  useEffect(() => {
    void AccessibilityInfo.isScreenReaderEnabled().then(value => { reader.current = value })
    const subscription = AccessibilityInfo.addEventListener('screenReaderChanged', value => { reader.current = value })
    return () => subscription.remove()
  }, [])

  useEffect(() => {
    return () => {
      clearTimeout(pendingTap.current)
      lastTap.current = 0
    }
  }, [focused, active])

  function toggleGuidance() {
    if (!starting && focused) void (active ? guide.stop() : guide.start())
  }

  function talk() {
    if (!active || !focused) return
    if (listening) {
      AccessibilityInfo.announceForAccessibility('Listening. Ask your question.')
      return
    }
    lastAnnouncement.current.listening = false
    void guide.ask()
  }

  function tapSurface() {
    if (reader.current) return active ? talk() : toggleGuidance()
    const now = Date.now()
    clearTimeout(pendingTap.current)
    if (now - lastTap.current < 300) {
      lastTap.current = 0
      toggleGuidance()
    } else {
      lastTap.current = now
      if (guide.speaking || guide.processing) talk()
      else if (active) pendingTap.current = setTimeout(() => latestTalk.current(), 300)
    }
  }

  useEffect(() => {
    if (focused && guide.state === 'idle') void guide.start()
  }, [focused, guide])

  useEffect(() => {
    if (!focused) {
      lastAnnouncement.current = { limited: false, listening: false }
      return
    }
    const previous = lastAnnouncement.current
    const messages = []
    if (limited && !previous.limited && !guide.trackingIssue && !guide.speaking) messages.push('Camera tracking or depth measurements are limited.')
    if (listening && !previous.listening) messages.push('Waytone is listening.')

    // Silent recognizer restarts belong to the same hands-free turn.
    lastAnnouncement.current = { limited, listening: active && (listening || previous.listening) }
    if (messages.length) AccessibilityInfo.announceForAccessibilityWithOptions(messages.join(' '), { queue: true })
  }, [active, focused, limited, listening, guide.trackingIssue, guide.speaking])

  function signalMode() {
    if (unavailable) return 'unavailable'
    if (guide.state === 'paused') return 'paused'
    if (!focused) return 'idle'
    if (starting || guide.processing) return 'processing'
    if (guide.speaking) return 'speaking'
    return listening ? 'listening' : 'idle'
  }

  // VoiceOver reads the action name on Fabric. TalkBack reads its label.
  const actions: { name: string; run: () => void }[] = [
    { name: active ? 'Pause guidance' : 'Resume guidance', run: toggleGuidance },
  ]
  if (active) {
    actions.push(
      { name: 'Scan ahead', run: () => void guide.ask('What is ahead?') },
      { name: 'Read text', run: () => void guide.ask('Read this') },
      { name: 'Find a seat', run: () => void guide.ask('Find a free seat') },
      { name: 'Stop speech', run: () => void guide.stopSpeech() },
    )
  }
  if (guide.liveDepth && lidar) actions.push({ name: 'Measure ahead', run: () => void guide.ask('How far ahead?') })
  if (guide.lastAnswer) actions.push({ name: 'Repeat last answer', run: () => void guide.repeat() })

  const header = (
    <>
      <Heading>Waytone</Heading>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {active && <NavigationButton label={settings.magnifier ? 'Close magnifier' : 'Open magnifier'}
          icon={settings.magnifier ? 'close' : 'magnify'} onPress={() => void update({ magnifier: !settings.magnifier })} />}
        <NavigationButton label="Settings" icon="settings" onPress={() => router.push('/settings')} />
      </View>
    </>
  )

  const controls = (
    <>
      {alert && <Text style={{ color: colors.caution, fontSize: 18, fontWeight: '700', textAlign: 'center' }}
        maxFontSizeMultiplier={1.75}>{guide.alertMessage || (guide.cameraLive ? 'Depth unavailable' : 'Tracking lost')}</Text>}
      <Button
        label={unavailable ? 'Try again' : starting ? 'Starting Waytone' : active ? 'Pause Waytone' : 'Start Waytone'}
        icon={unavailable ? 'repeat' : active ? 'pause' : 'start'} busy={starting}
        hint={active ? 'Stops the camera and microphone' : 'Starts camera and voice guidance'}
        onPress={toggleGuidance}
      />
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Button compact secondary icon="mic" label="Ask by voice"
            disabled={!active || listening}
            hint={guide.speaking ? 'Interrupts speech and starts listening for your question' : 'Starts listening for your question'}
            onPress={talk}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Button compact secondary icon="stop" label="Stop speech"
            disabled={!guide.speaking && !guide.processing} onPress={() => void guide.stopSpeech()} />
        </View>
      </View>
    </>
  )

  return (
    <Screen header={header} footer={controls} onBackgroundPress={starting ? undefined : tapSurface} onMagicTap={toggleGuidance}>
      {showCamera && <Magnifier live={guide.cameraLive} onTalk={tapSurface} />}
      <Pressable
        accessible accessibilityRole="button"
        accessibilityLabel={[guideTitle(guide), limited && 'Limited guidance', message, guide.alignmentHint].filter(Boolean).join('. ')}
        accessibilityHint={active ? 'Activate to interrupt and ask. Use accessibility actions to scan, repeat or pause.' : 'Activate to start guidance.'}
        accessibilityActions={actions.map(({ name }) => ({ name, label: name }))}
        onAccessibilityAction={({ nativeEvent }) => actions.find(action => action.name === nativeEvent.actionName)?.run()}
        onAccessibilityTap={active ? talk : toggleGuidance}
        onMagicTap={toggleGuidance}
        onAccessibilityEscape={() => { if (active) void guide.stop() }}
        onPress={unavailable ? toggleGuidance : tapSurface}
        disabled={starting}
        style={[styles.status, { gap: compact ? 8 : 12 }]}>
        {!showCamera && fontScale < 1.7 && <WaytoneSignal mode={signalMode()} size={size} />}
        <Heading center>{guideTitle(guide)}</Heading>
        {limited && (
          <View style={styles.statusLine} accessible>
            <Symbol name="warning" color={colors.caution} size={18} />
            <Text style={{ color: colors.caution, fontSize: 16, fontWeight: '600' }}>Limited guidance</Text>
          </View>
        )}
        {!!message && !guide.alertMessage && (alert
          ? <Text style={{ color: colors.caution, fontSize: 20, fontWeight: '700', textAlign: 'center' }}>{message}</Text>
          : <Body center muted>{message}</Body>)}
        {!!guide.alignmentHint && !alert && <Body center>{guide.alignmentHint}</Body>}
      </Pressable>
      {lidar && active && (
        <Button compact secondary icon="scan" label={guide.liveDepth ? 'How far ahead?' : 'Waiting for LiDAR'}
          disabled={!guide.liveDepth || guide.processing}
          hint="Measures the distance at the centre of the camera view using LiDAR"
          onPress={() => void guide.ask('How far ahead?')} />
      )}
      {/permission|denied|restricted|device settings/i.test(message) &&
        <Button compact secondary label="Open device settings" onPress={() => void Linking.openSettings()} />}
      <View style={{ gap: 8 }}>
        {guide.voice && !guide.voice.available && guide.voice.reason && guide.voice.reason !== guide.statusMessage &&
          <Body center muted small>{guide.voice.reason}</Body>}
        {route && route !== 'unknown' && (
          <View style={styles.statusLine} accessible>
            <Symbol name={route === 'headphones' ? 'audio' : 'speaker'} color={colors.muted} size={17} />
            <Body muted small>{route === 'headphones' ? 'Headphones connected' : 'Phone speaker'}</Body>
          </View>
        )}
      </View>
      <QuickQuestions disabled={!active || guide.processing} ask={(item) => void guide.ask(item.question)} />
      {displayAnswer && <Answer guide={guide} />}
      <Body center small muted>Keep using your usual mobility aid.</Body>
    </Screen>
  )
}

const styles = StyleSheet.create({
  status: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: 20, paddingHorizontal: 8 },
  statusLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  question: { alignItems: 'center', borderRadius: 23, borderCurve: 'continuous', gap: 12 },
  listItem: { flexDirection: 'row', minHeight: 58, paddingHorizontal: 18, paddingVertical: 12 },
  tile: { flex: 1, paddingTop: 18, paddingBottom: 16, paddingHorizontal: 4, gap: 10 },
  tileLabel: { minHeight: 25, justifyContent: 'center' },
  pressed: { opacity: 0.72, transform: [{ scale: 0.98 }] },
  answer: { borderRadius: 23, borderCurve: 'continuous', padding: 18, paddingTop: 8, gap: 8 },
  answerHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 },
  repeat: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6 },
})
