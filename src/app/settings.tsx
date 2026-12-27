import { useState, type ReactNode } from 'react'
import { AccessibilityInfo, Platform, Pressable, StyleSheet, Switch, Text, View, useWindowDimensions } from 'react-native'
import { router } from 'expo-router'
import { Body, Button, Heading, NavigationButton, Screen, useColors } from '../components/ui'
import { Symbol, type SymbolName } from '../components/Symbol'
import { useAppSettings } from '../lib/SettingsContext'
import { useGuidance } from '../lib/guidance/useGuidance'
import type { EngineCapabilities, EngineStatus } from '../lib/guidance/types'
import * as Haptics from '../../modules/tensorfold-haptics/src'

const statusNames: Record<EngineStatus['state'], string> = {
  'not-installed': 'Not installed', downloading: 'Downloading', installed: 'Installed, not loaded',
  loading: 'Loading', ready: 'Ready on this device', unloading: 'Unloading', error: 'Needs attention',
}

function Model({ title, name, description, status, capabilities, install, cancel, load, unload }: {
  title: string; name: string; description: string; status: EngineStatus; capabilities?: EngineCapabilities
  install(): void; cancel(): void; load(): void; unload(): void
}) {
  const { state, installationId, totalBytes, downloadedBytes = 0 } = status
  const unavailable = capabilities?.available === false
  const bytes = capabilities?.installSizeBytes
  const size = bytes && (bytes >= 1_000_000_000 ? `${(bytes / 1_000_000_000).toFixed(2)} GB` : `${Math.round(bytes / 1_000_000)} MB`)
  if (unavailable && state === 'not-installed') {
    return <View style={styles.detail}>
      <Heading small>{title}</Heading>
      <Body small muted>{Platform.OS === 'web' ? 'Available on supported phones.' : capabilities.reason || 'Unavailable on this device.'}</Body>
    </View>
  }

  return (
    <View style={styles.detail}>
      <Heading small>{title}</Heading>
      <Body small muted>{description}</Body>
      <Body small>{status.message || statusNames[state]}</Body>
      {state === 'downloading' && !!totalBytes && (
        <Body small>{Math.round(downloadedBytes / 1_000_000)} of {Math.round(totalBytes / 1_000_000)} MB</Body>
      )}
      {(state === 'not-installed' || state === 'error') &&
        <Button compact secondary={!!installationId} label={`Download ${name}${size ? ' (' + size + ')' : ''}`} onPress={install} />}
      {state === 'downloading' && <Button compact secondary label="Cancel download" onPress={cancel} />}
      {(state === 'installed' || (state === 'error' && installationId)) &&
        <Button compact label={`Load ${name}`} onPress={load} />}
      {state === 'loading' && <Button compact busy label={`Loading ${name}`} onPress={load} />}
      {state === 'ready' && <Button compact secondary label={`Unload ${name} for now`} onPress={unload} />}
    </View>
  )
}

function Section({ title, children, note }: { title: string; children: ReactNode; note?: string }) {
  const colors = useColors()
  return (
    <View style={{ gap: 8 }}>
      <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.muted }]}>{title}</Text>
      <View style={[styles.group, { backgroundColor: colors.card }]}>{children}</View>
      {note && <View style={styles.note}><Body muted small>{note}</Body></View>}
    </View>
  )
}

type RowProps = {
  icon: SymbolName
  tint: string
  label: string
  value?: string
  onPress(): void
  expanded?: boolean
  checked?: boolean
  first?: boolean
  children?: ReactNode
}

function Row({ icon, tint, label, value, onPress, expanded, checked, first, children }: RowProps) {
  const colors = useColors()
  const { settings: { largeControls, highContrast } } = useAppSettings()
  const { width, fontScale } = useWindowDimensions()
  const stacked = largeControls || width / fontScale < 360
  const toggle = checked !== undefined
  return (
    <View>
      {!first && <View style={[styles.separator, { backgroundColor: colors.divider }]} />}
      <Pressable
        accessibilityRole={toggle ? 'switch' : 'button'} accessibilityLabel={label}
        accessibilityValue={value ? { text: value } : undefined}
        aria-expanded={expanded} aria-checked={checked} onPress={onPress}
        style={({ pressed }) => [styles.row, largeControls && { minHeight: 76 }, pressed && { backgroundColor: colors.subtle }]}>
        {fontScale < 1.8 && <View style={[styles.rowIcon, largeControls && { width: 38, height: 38 }, { backgroundColor: highContrast ? colors.accent : tint }]}>
          <Symbol name={icon} size={largeControls ? 25 : 19} color={highContrast ? '#000000' : '#ffffff'} />
        </View>}
        <View style={[styles.rowText, !stacked && styles.inline]}>
          <Text style={{ color: colors.text, fontSize: largeControls ? 21 : 17, letterSpacing: -0.22, flexShrink: 1 }}>{label}</Text>
          {value && <Text style={{ color: colors.muted, fontSize: largeControls ? 20 : 16, flexShrink: 1 }}>{value}</Text>}
        </View>
        {toggle && Platform.OS === 'web' && (
          <View style={[styles.webSwitch, { backgroundColor: checked ? '#168657' : '#818799' }]}>
            <View style={[styles.thumb, { alignSelf: checked ? 'flex-end' : 'flex-start' }]} />
          </View>
        )}
        {toggle && Platform.OS !== 'web' && (
          <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
            <Switch accessible={false} value={checked} thumbColor={Platform.OS === 'android' ? '#fff' : undefined}
              trackColor={{ true: '#168657', false: '#818799' }} />
          </View>
        )}
        {expanded !== undefined && <Symbol name={expanded ? 'collapse' : 'expand'} size={17} color={colors.muted} />}
      </Pressable>
      {expanded && <View style={styles.options}>{children}</View>}
    </View>
  )
}

function Option({ label, selected, onPress }: { label: string; selected: boolean; onPress(): void }) {
  const colors = useColors()
  const { settings: { largeControls } } = useAppSettings()
  return (
    <Pressable accessibilityRole="radio" accessibilityLabel={label} aria-checked={selected}
      onPress={onPress} style={({ pressed }) => [styles.option, largeControls && { minHeight: 66 }, pressed && { backgroundColor: colors.subtle }]}>
      <Text style={{ fontSize: largeControls ? 21 : 17, color: selected ? colors.accent : colors.text, flexShrink: 1 }}>{label}</Text>
      {selected && <Symbol name="check" size={20} color={colors.accent} />}
    </Pressable>
  )
}

const directions = [
  ['ahead', 'up'], ['behind', 'down'], ['left', 'left'], ['right', 'right'],
] as const

function HapticPractice() {
  const [message, setMessage] = useState('')
  async function play(direction: typeof directions[number][0]) {
    let feedback: string
    try {
      const result = await Haptics.play({ direction, severity: 'caution' })
      if (result.status === 'played') {
        feedback = `Played the ${direction} pattern${result.amplitudeControl === false ? ' without intensity control' : ''}.`
      } else {
        feedback = result.reason || 'Haptics are unavailable on this device.'
      }
    } catch (error) {
      feedback = error instanceof Error ? error.message : 'Haptic playback failed.'
    }
    setMessage(feedback)
    AccessibilityInfo.announceForAccessibility(feedback)
  }

  if (Platform.OS === 'web') return <Body small muted>Try the vibration patterns on your phone.</Body>
  return (
    <View style={styles.detail}>
      <Body small muted>Practice while stationary. Waytone also speaks each direction.</Body>
      <View style={styles.directions}>
        {directions.map(([direction, icon]) => (
          <View key={direction} style={{ flexGrow: 1, flexBasis: '45%' }}>
            <Button compact secondary icon={icon} label={`Feel ${direction}`} onPress={() => void play(direction)} />
          </View>
        ))}
      </View>
      {!!message && <Body small>{message}</Body>}
    </View>
  )
}

type Panel = 'audio' | 'speed' | 'steps' | 'haptics' | 'models' | 'privacy'

export default function Settings() {
  const { settings, update } = useAppSettings()
  const guide = useGuidance()
  const [open, setOpen] = useState<Panel | null>(null)
  const depthName = Platform.OS === 'ios' ? 'LiDAR' : 'Depth'
  const running = guide.state === 'active' || guide.state === 'degraded'
  const depthStatus = !running ? 'Paused' : guide.liveDepth ? 'Measuring' : guide.depthSupported === false ? 'Unavailable' : 'Waiting for depth'

  function disclosure(panel: Panel) {
    return { expanded: open === panel, onPress: () => setOpen(open === panel ? null : panel) }
  }

  async function repeatSetup() {
    if (guide.state === 'active' || guide.state === 'degraded') await guide.stop()
    await update({ onboardingComplete: false })
    router.replace('/setup')
  }

  const audioNote = settings.continuousListening
    ? 'Waytone listens for your next question after each answer.'
    : 'Tap Ask by voice each time you want to speak.'

  return (
    <Screen grouped header={<>
      <NavigationButton icon="back" label="Back to Waytone" onPress={() => router.canGoBack() ? router.back() : router.replace('/')} />
      <Heading small center>Settings</Heading>
      <View style={{ width: settings.largeControls ? 62 : 46 }} />
    </>}>
      <Section title="Accessibility">
        <Row first label="Guided practice" icon="practice" tint="#1768d8"
          onPress={() => router.push('/practice')} />
        <Row label="High contrast" icon="contrast" tint="#364264" checked={settings.highContrast}
          onPress={() => void update({ highContrast: !settings.highContrast })} />
        <Row label="Large controls" icon="size" tint="#7551cf" checked={settings.largeControls}
          onPress={() => void update({ largeControls: !settings.largeControls })} />
        <Row label="Spoken camera alignment" icon="camera" tint="#107b92" checked={settings.cameraGuidance}
          onPress={() => void update({ cameraGuidance: !settings.cameraGuidance })} />
      </Section>

      {Platform.OS !== 'web' && <Section title="Magnifier" note="Zoom changes the live preview. Edge highlighting traces contrast and can miss objects.">
        <Row first label="Show live camera" icon="magnify" tint="#1768d8" checked={settings.magnifier}
          onPress={() => void update({ magnifier: !settings.magnifier })} />
        <Row label="Highlight edges" icon="edges" tint="#107b92" checked={settings.outlines}
          onPress={() => void update({ outlines: !settings.outlines })} />
      </Section>}

      <Section title="Voice and audio" note={audioNote}>
        <Row first label="Audio output" icon="audio" tint="#1768d8"
          value={settings.speakerFallback ? 'Automatic' : 'Headphones only'} {...disclosure('audio')}>
          <Option label="Automatic" selected={settings.speakerFallback} onPress={() => void update({ speakerFallback: true })} />
          <Option label="Headphones only" selected={!settings.speakerFallback} onPress={() => void update({ speakerFallback: false })} />
          <Body small muted>{settings.speakerFallback
            ? 'Waytone uses connected headphones or the phone speaker.'
            : 'Guidance pauses if your headphones disconnect.'}</Body>
          {guide.voice?.route === 'headphones' && <Body small>Headphones connected</Body>}
          {guide.voice?.route === 'speaker' && <Body small>Using the phone speaker</Body>}
          {Platform.OS !== 'web' && !!guide.voice?.reason && <Body small muted>{guide.voice.reason}</Body>}
        </Row>
        <Row label="Voice speed" icon="speed" tint="#7551cf" value={`${settings.speechRate}×`} {...disclosure('speed')}>
          {[0.6, 0.8, 1, 1.25, 1.5].map((rate) => (
            <Option key={rate} label={rate === 1 ? '1× (Normal)' : `${rate}×`} selected={settings.speechRate === rate}
              onPress={() => void update({ speechRate: rate })} />
          ))}
        </Row>
        <Row label="Continuous listening" icon="mic" tint="#15835e" checked={settings.continuousListening}
          onPress={() => void update({ continuousListening: !settings.continuousListening })} />
      </Section>

      <Section title="Guidance">
        {Platform.OS !== 'web' && <View style={styles.row} accessible accessibilityLabel={`${depthName}. ${depthStatus}`}>
          <View style={[styles.rowIcon, { backgroundColor: '#1768d8' }]}><Symbol name="scan" size={19} color="#fff" /></View>
          <View style={[styles.rowText, { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }]}>
            <Body>{depthName}</Body>
            <Body muted>{depthStatus}</Body>
          </View>
        </View>}
        <Row first={Platform.OS === 'web'} label="Step length" icon="steps" tint="#107b92" value={`${settings.stepLengthMeters.toFixed(2)} m`}
          {...disclosure('steps')}>
          {[0.5, 0.65, 0.75, 0.9].map((length) => (
            <Option key={length} label={`${length.toFixed(2)} m`} selected={settings.stepLengthMeters === length}
              onPress={() => void update({ stepLengthMeters: length })} />
          ))}
          <Body small muted>Waytone uses your step length to estimate how many steps away an object is.</Body>
        </Row>
        <Row label="Warning haptics" icon="warning" tint="#bf5911" checked={settings.urgentHaptics}
          onPress={() => void update({ urgentHaptics: !settings.urgentHaptics })} />
        <Row label="Practice vibrations" icon="haptics" tint="#7551cf" {...disclosure('haptics')}>
          <HapticPractice />
        </Row>
      </Section>

      <Section title="About Waytone">
        <Row first label="On-device models" icon="models" tint="#1768d8" {...disclosure('models')}>
          <Body small muted>Download once to use offline. Installed models load when Waytone opens. Depth alerts work independently.</Body>
          <Model title="SmolVLM2-500M" name="visual model" description="Names objects in a single camera image when you ask a question."
            status={guide.visionStatus} capabilities={guide.vision}
            install={guide.installVisionModel} cancel={guide.cancelVisionInstall} load={guide.loadVisionModel} unload={guide.unloadVisionModel} />
          <Model title="Qwen3.5-2B" name="conversation" description="Answers open questions using details from the current scene."
            status={guide.engineStatus} capabilities={guide.engine}
            install={guide.installModel} cancel={guide.cancelModelInstall} load={guide.loadModel} unload={guide.unloadModel} />
        </Row>
        <Row label="Privacy and limits" icon="privacy" tint="#15835e" {...disclosure('privacy')}>
          <Body small muted>Images and voice stay on your device. Waytone releases the captured frame after each visual question.</Body>
          <Body small muted>Keep using your usual mobility aid. Waytone can miss hazards and can’t tell you when to cross.</Body>
        </Row>
        <Row label="Repeat spoken setup" icon="setup" tint="#586477" onPress={() => void repeatSetup()} />
      </Section>
    </Screen>
  )
}

const styles = StyleSheet.create({
  group: { borderRadius: 22, borderCurve: 'continuous', overflow: 'hidden' },
  sectionTitle: { fontSize: 15, fontWeight: '600', paddingHorizontal: 14, marginTop: 5 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingVertical: 11, paddingHorizontal: 15, gap: 12 },
  rowText: { flex: 1, gap: 3 },
  inline: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  rowIcon: { width: 30, height: 30, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  webSwitch: { width: 48, height: 29, padding: 3, borderRadius: 15 },
  thumb: { width: 23, height: 23, borderRadius: 12, backgroundColor: '#ffffff' },
  separator: { marginLeft: 57, height: StyleSheet.hairlineWidth },
  options: { gap: 4, paddingHorizontal: 18, paddingBottom: 18 },
  option: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 9, minHeight: 46, gap: 12 },
  detail: { gap: 10, paddingTop: 10 },
  note: { paddingHorizontal: 14 },
  directions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
})
