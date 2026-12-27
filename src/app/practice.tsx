import { useCallback, useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, AppState, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { router, useIsFocused } from 'expo-router'
import { Body, Button, Heading, NavigationButton, Screen, useColors } from '../components/ui'
import { Symbol, type SymbolName } from '../components/Symbol'
import { useAppSettings } from '../lib/SettingsContext'
import { useGuidance } from '../lib/guidance/useGuidance'
import * as Voice from '../../modules/tensorfold-voice/src'
import * as Haptics from '../../modules/tensorfold-haptics/src'

type Lesson = {
  title: string
  icon: SymbolName
  description: string
  action: string
  sample: string
  haptic?: Haptics.HapticRequest
}

const lessons: Lesson[] = [
  {
    title: 'Talk and interrupt', icon: 'mic', action: 'Tap to interrupt',
    description: 'Stay still. In live guidance, tap the main area to interrupt Waytone and ask a question. Try tapping here while this lesson is speaking.',
    sample: 'You interrupted the lesson. In live guidance, Waytone would listen now.',
  },
  {
    title: 'Pause and resume', icon: 'pause', action: 'Practice pausing',
    description: 'Double-tap the main area to pause or resume. With VoiceOver, use a two-finger double-tap. With TalkBack, choose Pause guidance from the actions menu.',
    sample: 'Practice paused. The camera and microphone are off.',
  },
  {
    title: 'Aim the camera', icon: 'camera', action: 'Hear an alignment cue',
    description: 'Hold the phone upright with the rear camera facing forward. If it tilts too far, Waytone can tell you how to adjust it.',
    sample: 'Practice example. Raise the camera slightly. Camera level.',
  },
  {
    title: 'Obstacle ahead', icon: 'ahead', action: 'Play obstacle warning',
    description: 'One tap indicates straight ahead. Two quick taps at the end mean the warning is urgent. A warning can interrupt an answer.',
    sample: 'Practice warning. Obstacle ahead, about one step.',
    haptic: { cue: 'obstacle', direction: 'ahead', severity: 'urgent' },
  },
  {
    title: 'High in view', icon: 'warning', action: 'Play high obstacle cue',
    description: 'Two quick taps and a longer vibration introduce an obstacle high in the camera view. The direction follows.',
    sample: 'Practice warning. Obstacle high in view to your left.',
    haptic: { cue: 'elevated', direction: 'left', severity: 'caution' },
  },
  {
    title: 'Tracking lost', icon: 'scan', action: 'Play tracking cue',
    description: 'Two long vibrations mean guidance is limited. Check the lens, hold the phone steady and wait for the recovery message. Keep using your usual mobility aid.',
    sample: 'Practice example. Camera tracking lost. Hold the phone steady and check that the lens is uncovered.',
    haptic: { cue: 'sensor', direction: 'unknown', severity: 'caution' },
  },
]

export default function Practice() {
  const { state, stop } = useGuidance()
  const focused = useIsFocused()
  const colors = useColors()
  const { settings } = useAppSettings()
  const [index, setIndex] = useState(0)
  const [feedback, setFeedback] = useState('')
  const [paused, setPaused] = useState(false)
  const [ready, setReady] = useState(false)
  const [silent, setSilent] = useState(false)
  const request = useRef(0)
  const lastTap = useRef(0)
  const pauseRequested = useRef(false)
  const { height, fontScale } = useWindowDimensions()
  const compact = height / fontScale < 760 || settings.largeControls
  const lesson = lessons[index]!
  const last = index === lessons.length - 1
  const pauseLesson = index === 1
  const pauseAction = paused ? 'Resume guidance' : 'Pause guidance'
  const action = pauseLesson && paused ? 'Practice resuming' : lesson.action

  const quiet = useCallback(() => {
    request.current++
    void Voice.stopSpeaking().catch(() => {})
    void Haptics.stop().catch(() => {})
  }, [])

  const narrate = useCallback(async (text: string) => {
    const token = ++request.current
    if (Platform.OS === 'web') return
    const reader = await AccessibilityInfo.isScreenReaderEnabled().catch(() => false)
    if (token !== request.current) return
    if (reader) {
      AccessibilityInfo.announceForAccessibility(text)
      return
    }
    try {
      await Voice.speak(text, {
        interrupt: true, rate: settings.speechRate, priority: 'answer', speakerFallback: settings.speakerFallback,
      })
    } catch {
      if (token === request.current) setSilent(true)
    }
  }, [settings.speakerFallback, settings.speechRate])

  useEffect(() => {
    if (!focused) return
    if (state === 'starting') return
    if (state === 'active' || state === 'degraded') {
      if (!pauseRequested.current) {
        pauseRequested.current = true
        void stop()
      }
      return
    }
    setReady(true)
  }, [focused, state, stop])

  const replay = useCallback(() => {
    quiet()
    setFeedback('')
    setPaused(false)
    lastTap.current = 0
    void narrate(`Practice, ${index + 1} of ${lessons.length}. ${lesson.title}. ${lesson.description}`)
  }, [index, lesson, narrate, quiet])

  useEffect(() => {
    if (!focused || !ready) return
    const token = request.current
    const timer = setTimeout(() => {
      if (token === request.current && AppState.currentState === 'active') replay()
    }, 350)
    const subscription = AppState.addEventListener('change', next => {
      if (next !== 'active') { clearTimeout(timer); quiet() }
    })
    return () => { subscription.remove(); clearTimeout(timer); quiet() }
  }, [focused, ready, replay, quiet])

  function tryCue() {
    if (!ready) return
    quiet()
    const sample = pauseLesson && paused ? 'Practice resumed. You can pause again.' : lesson.sample
    if (pauseLesson) setPaused(!paused)
    setFeedback(sample)
    void narrate(sample)
    const token = request.current
    if (lesson.haptic) {
      void Haptics.play(lesson.haptic).then(result => {
        if (result.status !== 'played' && token === request.current) {
          setFeedback(sample + ' Vibration is unavailable on this device.')
        }
      }).catch(() => {
        if (token === request.current) setFeedback(sample + ' Vibration could not play.')
      })
    }
  }

  function tap() {
    const now = Date.now()
    if (!pauseLesson || now - lastTap.current < 300) {
      tryCue()
      lastTap.current = 0
    } else lastTap.current = now
  }

  function finish() {
    quiet()
    if (router.canGoBack()) router.back()
    else router.replace('/setup')
  }

  function change(next: number) {
    quiet()
    setFeedback('')
    setPaused(false)
    setIndex(next)
  }

  return (
    <Screen header={<>
      <NavigationButton label="Exit practice" icon="close" onPress={finish} />
      <Heading small center>{compact ? 'Practice' : 'Guided practice'}</Heading>
      <View style={{ width: settings.largeControls ? 62 : 46 }} />
    </>} onMagicTap={tryCue} onBackgroundPress={tap} footer={<>
      <Button label={last ? 'Finish practice' : 'Next lesson'} disabled={!ready}
        onPress={() => last ? finish() : change(index + 1)} />
      <View style={styles.row}>
        <View style={styles.flex}><Button compact secondary label="Previous" disabled={index === 0} onPress={() => change(index - 1)} /></View>
        <View style={styles.flex}><Button compact secondary label="Repeat" disabled={!ready} onPress={replay} /></View>
      </View>
    </>}>
      <View style={styles.progress} accessible accessibilityLabel={`Lesson ${index + 1} of ${lessons.length}`}>
        {lessons.map((step, i) => <View key={step.title} style={[styles.bar, { backgroundColor: i <= index ? colors.accent : colors.divider }]} />)}
      </View>
      <View style={[styles.lesson, compact && { gap: 10 }]}>
        {!compact && <View style={[styles.disc, { backgroundColor: colors.subtle }]}>
          <Symbol name={lesson.icon} size={48} color={colors.accent} />
        </View>}
        <Body muted small center>Lesson {index + 1} of {lessons.length}</Body>
        <Heading center>{lesson.title}</Heading>
        <Body center>{feedback && compact ? feedback : lesson.description}</Body>
        <Pressable accessibilityRole="button" accessibilityLabel={action} onPress={tryCue} onMagicTap={tryCue} disabled={!ready}
          onAccessibilityAction={event => { if (event.nativeEvent.actionName === pauseAction) tryCue() }}
          accessibilityActions={pauseLesson ? [{ name: pauseAction, label: pauseAction }] : []}
          style={({ pressed }) => [styles.try, { backgroundColor: colors.card, borderColor: colors.accent, opacity: pressed ? 0.7 : 1 }]}>
          <Text style={{ fontSize: settings.largeControls ? 23 : 18, fontWeight: '600', color: colors.accent, textAlign: 'center' }}>
            {action}
          </Text>
        </Pressable>
        {!!feedback && !compact && <View accessibilityLiveRegion={Platform.OS === 'web' ? 'polite' : 'none'}><Body center>{feedback}</Body></View>}
        {silent && <Body small muted center>Spoken practice is unavailable. Use VoiceOver or TalkBack to read each lesson.</Body>}
      </View>
      <Body center small muted>{ready ? 'Practice only. Camera and microphone off.' : 'Pausing live guidance…'}</Body>
    </Screen>
  )
}

const styles = StyleSheet.create({
  progress: { flexDirection: 'row', gap: 6 },
  bar: { height: 5, borderRadius: 3, flex: 1 },
  lesson: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', gap: 18 },
  disc: { width: 106, height: 106, borderRadius: 53, alignItems: 'center', justifyContent: 'center' },
  try: { width: '100%', borderWidth: 2, borderRadius: 28, padding: 18, minHeight: 68, justifyContent: 'center' },
  row: { flexDirection: 'row', gap: 12 },
  flex: { flex: 1 },
})
