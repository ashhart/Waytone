import { requireNativeView } from 'expo'
import { Platform, Pressable, StyleSheet, Text, View, useWindowDimensions, type ViewProps } from 'react-native'
import { useAppSettings } from '../lib/SettingsContext'
import { Body, useColors } from './ui'
import { Symbol } from './Symbol'

type PreviewProps = ViewProps & { playing: boolean; zoom: number; outlines: boolean }
const Preview = Platform.OS === 'web' ? null : requireNativeView<PreviewProps>('TensorFoldPerception')

export function Magnifier({ live, onTalk }: { live: boolean; onTalk(): void }) {
  const colors = useColors()
  const { settings, update } = useAppSettings()
  const { width, height, fontScale } = useWindowDimensions()
  const { magnification, outlines, largeControls } = settings
  const compact = width / fontScale < 370 || largeControls
  const controlHeight = largeControls ? 68 : 50
  return (
    <View style={{ gap: 10 }}>
      <Pressable onPress={onTalk} accessibilityRole="button"
        accessibilityLabel={live ? `Live camera, ${magnification} times magnification` : 'Waiting for a live frame'}
        accessibilityHint="Interrupt speech and ask a question"
        style={[styles.preview, { height: Math.min(420, Math.max(152, height * (compact ? 0.30 : 0.36))), borderColor: colors.divider }]}>
        {live && Preview ? (
          <Preview pointerEvents="none" style={StyleSheet.absoluteFill} playing zoom={magnification} outlines={outlines} />
        ) : <Text style={{ color: '#ffffff', fontSize: 18, textAlign: 'center' }}>Waiting for camera…</Text>}
      </Pressable>
      <View style={styles.controls}>
        {([1, 2, 4] as const).map((zoom) => {
          const selected = zoom === magnification
          return (
            <Pressable key={zoom} accessibilityLabel={`${zoom} times magnification`} accessibilityRole="radio"
              aria-checked={selected} onPress={() => void update({ magnification: zoom })}
              style={({ pressed }) => [styles.control, {
                minHeight: controlHeight, backgroundColor: selected ? colors.action : colors.card,
                borderColor: selected ? colors.action : colors.divider, opacity: pressed ? 0.72 : 1,
              }]}>
              <Text style={{ color: selected ? colors.actionText : colors.text, fontSize: largeControls ? 22 : 18, fontWeight: '600' }}>{zoom}×</Text>
            </Pressable>
          )
        })}
        <Pressable accessibilityRole="switch" accessibilityLabel="Highlight edges" aria-checked={outlines}
          onPress={() => void update({ outlines: !outlines })}
          style={[styles.control, { minHeight: controlHeight, backgroundColor: outlines ? '#ffed4a' : colors.card,
            borderColor: outlines ? '#c4ae00' : colors.divider, flexBasis: compact ? 60 : 110 }]}>
          <Symbol name="edges" size={compact ? 28 : 21} color={outlines ? '#000000' : colors.text} />
          {!compact && <Text style={{ color: outlines ? '#000000' : colors.text, fontSize: 16, fontWeight: '600' }}>Edges</Text>}
        </Pressable>
      </View>
      <Body small muted center>{outlines ? 'Yellow lines highlight edges. ' : ''}Zoom changes the preview only.</Body>
    </View>
  )
}

const styles = StyleSheet.create({
  preview: { borderRadius: 24, overflow: 'hidden', borderWidth: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#000000' },
  controls: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  control: { flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', borderRadius: 16,
    flexGrow: 1, flexBasis: 50, paddingVertical: 6, borderWidth: 1.5 },
})
