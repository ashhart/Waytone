import type { ReactNode } from 'react'
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect'
import {
  ActivityIndicator, Pressable, ScrollView, StatusBar, StyleSheet, Text, View,
  useColorScheme, useWindowDimensions,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Symbol, type SymbolName } from './Symbol'
import { useAppSettings } from '../lib/SettingsContext'

const light = {
  background: '#f6f8fd', grouped: '#f1f2f7', card: '#ffffff', text: '#10131c',
  muted: '#555d70', accent: '#1257de', action: '#105be5', actionText: '#ffffff',
  subtle: '#e6edfc', disabled: '#616a7b', disabledFill: '#e9edf4', divider: '#d7dce6',
  caution: '#985000', shadow: 'rgba(37, 63, 114, 0.09)',
}
const dark = {
  background: '#090b12', grouped: '#000000', card: '#1b1d26', text: '#f9faff',
  muted: '#b3bbce', accent: '#83b5ff', action: '#94baff', actionText: '#031f50',
  subtle: '#192a47', disabled: '#9ba3b5', disabledFill: '#191d28', divider: '#363945',
  caution: '#ffc362', shadow: 'rgba(0, 0, 0, 0.28)',
}

const contrast = {
  ...dark, background: '#000000', grouped: '#000000', text: '#ffffff', card: '#101010',
  muted: '#f3f3f3', accent: '#ffed4a', action: '#ffed4a', actionText: '#000000',
  subtle: '#171717', disabled: '#c7c7c7', disabledFill: '#202020', divider: '#e6e6e6', caution: '#ffed4a',
}

export function useColors() {
  const { settings } = useAppSettings()
  const scheme = useColorScheme()
  if (settings.highContrast) return contrast
  return scheme === 'dark' ? dark : light
}

type ScreenProps = {
  children: ReactNode
  header?: ReactNode
  footer?: ReactNode
  grouped?: boolean
  onBackgroundPress?: () => void
  onMagicTap?: () => void
}

export function Screen({ children, header, footer, grouped = false, onBackgroundPress, onMagicTap }: ScreenProps) {
  const colors = useColors()
  const { width, fontScale } = useWindowDimensions()
  const inset = width < 365 ? 16 : 22
  const frame = [styles.frame, { paddingHorizontal: inset }]
  const content = [frame, styles.content, { paddingTop: header ? 6 : 20, paddingBottom: footer ? 14 : 36 }]
  return (
    // Remount text measurements when Dynamic Type changes while a screen is visible.
    <SafeAreaView key={fontScale} onMagicTap={onMagicTap} style={{ flex: 1, backgroundColor: grouped ? colors.grouped : colors.background }}>
      <StatusBar barStyle={colors === light ? 'dark-content' : 'light-content'} />
      {header && <View style={[frame, styles.navigation]}>{header}</View>}
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1 }}>
        {onBackgroundPress
          ? <Pressable accessible={false} focusable={false} onPress={onBackgroundPress} style={content}>{children}</Pressable>
          : <View style={content}>{children}</View>}
      </ScrollView>
      {footer && <View style={[frame, styles.footer]}>{footer}</View>}
    </SafeAreaView>
  )
}

export function Heading({ children, small = false, center = false }: {
  children: ReactNode; small?: boolean; center?: boolean
}) {
  const colors = useColors()
  const { width } = useWindowDimensions()
  const size = small ? 21 : width < 365 ? 30 : 35
  return (
    <Text accessibilityRole="header" maxFontSizeMultiplier={small ? 2.2 : 1.75} style={{
      color: colors.text, fontSize: size, lineHeight: size + 6, fontWeight: '700',
      letterSpacing: small ? -0.35 : -1.1, textAlign: center ? 'center' : 'left', flexShrink: 1,
    }}>{children}</Text>
  )
}

export function Body({ children, muted = false, center = false, small = false }: {
  children: ReactNode; muted?: boolean; center?: boolean; small?: boolean
}) {
  const colors = useColors()
  return (
    <Text style={{
      color: muted ? colors.muted : colors.text, fontSize: small ? 15 : 17, lineHeight: small ? 21 : 24,
      textAlign: center ? 'center' : 'left', letterSpacing: -0.17, flexShrink: 1,
    }}>{children}</Text>
  )
}

type ButtonProps = {
  label: string
  onPress(): void
  icon?: SymbolName
  secondary?: boolean
  disabled?: boolean
  busy?: boolean
  compact?: boolean
  hint?: string
}

export function Button({ label, onPress, icon, secondary, disabled, busy, compact, hint }: ButtonProps) {
  const colors = useColors()
  const { settings: { largeControls, highContrast } } = useAppSettings()
  const { width, fontScale } = useWindowDimensions()
  const inactive = !!(disabled || busy)
  const foreground = inactive ? colors.disabled : secondary ? colors.accent : colors.actionText
  const backgroundColor = inactive ? colors.disabledFill : secondary ? colors.subtle : colors.action
  const showIcon = icon && width / fontScale >= (compact ? (largeControls ? 440 : 360) : 210)
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint}
      accessibilityState={{ disabled: inactive, busy: !!busy }} disabled={inactive} onPress={onPress}
      style={({ pressed }) => [
        styles.button, { backgroundColor, minHeight: largeControls ? (compact ? 68 : 78) : (compact ? 52 : 60), paddingHorizontal: compact ? 10 : 20 },
        highContrast && { borderWidth: 2, borderColor: inactive ? colors.disabled : colors.accent },
        !secondary && !inactive && { boxShadow: '0 5px 16px rgba(10, 80, 210, 0.15)' },
        pressed && styles.pressed,
      ]}>
      {busy ? <ActivityIndicator color={foreground} /> : showIcon && <Symbol name={icon} size={compact ? 18 : 20} color={foreground} />}
      <Text maxFontSizeMultiplier={compact ? 1.9 : 2.2}
        style={{ fontSize: largeControls ? (compact ? 20 : 23) : (compact ? 16 : 18), color: foreground, fontWeight: '600', textAlign: 'center', flexShrink: 1 }}>
        {label}
      </Text>
    </Pressable>
  )
}

const glassAvailable = isGlassEffectAPIAvailable() && isLiquidGlassAvailable()

export function NavigationButton({ label, icon, onPress }: { label: string; icon: SymbolName; onPress(): void }) {
  const colors = useColors()
  const { settings } = useAppSettings()
  const size = settings.largeControls ? 62 : 46
  const glass = glassAvailable && !settings.highContrast
  return (
    <Pressable accessibilityLabel={label} accessibilityRole="button" onPress={onPress}
      style={({ pressed }) => [
        styles.circle, { width: size, height: size, borderRadius: size / 2 },
        !glass && { backgroundColor: colors.card, boxShadow: '0 2px 10px ' + colors.shadow },
        settings.highContrast && { borderWidth: 2, borderColor: colors.accent },
        pressed && styles.pressed,
      ]}>
      {glass && <GlassView isInteractive pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: size / 2 }]} />}
      <Symbol name={icon} color={colors.text} size={settings.largeControls ? 30 : 23} />
    </Pressable>
  )
}

export function StatusCard({ title, children }: { title: string; children: ReactNode }) {
  const colors = useColors()
  return (
    <View style={{ padding: 20, borderRadius: 24, borderCurve: 'continuous', backgroundColor: colors.card, gap: 12 }}>
      <Heading small>{title}</Heading>
      {children}
    </View>
  )
}

const styles = StyleSheet.create({
  frame: { width: '100%', maxWidth: 568, alignSelf: 'center' },
  content: { flexGrow: 1, gap: 20 },
  navigation: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    gap: 14, paddingTop: 10, paddingBottom: 8,
  },
  footer: { paddingTop: 10, paddingBottom: 14, gap: 12 },
  button: {
    borderRadius: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: 8, paddingVertical: 12,
  },
  circle: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.72, transform: [{ scale: 0.98 }] },
})
