import type { HapticKind } from '@/lib/haptics';

/**
 * haptic() inside the Capacitor app: @capacitor/haptics instead of navigator.vibrate (which
 * iOS lacks). NativeBridge plugs it in with setHapticsDriver (lib/haptics.ts).
 */
export async function createNativeHapticsDriver(): Promise<(kind: HapticKind) => void> {
  const { Haptics, ImpactStyle, NotificationType } = await import('@capacitor/haptics');
  return (kind) => {
    const done =
      kind === 'success'
        ? Haptics.notification({ type: NotificationType.Success })
        : Haptics.impact({ style: kind === 'medium' ? ImpactStyle.Medium : ImpactStyle.Light });
    done.catch(() => {
      // Feedback is a nicety: a device without haptics just stays silent.
    });
  };
}
