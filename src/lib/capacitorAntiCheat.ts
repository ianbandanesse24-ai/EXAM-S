// Jembatan anti-nyontek khusus Android (Capacitor Native Runtime)
// Ketika berjalan di APK Capacitor, modul ini memanggil plugin native FLAG_SECURE & KeepAwake jika tersedia.

interface CapacitorWindow extends Window {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    getPlatform?: () => string;
    Plugins?: {
      PrivacyScreen?: { enable?: () => Promise<void>; disable?: () => Promise<void> };
      KeepAwake?: { keepAwake?: () => Promise<void>; allowSleep?: () => Promise<void> };
      StatusBar?: { hide?: () => Promise<void>; show?: () => Promise<void> };
    };
  };
}

export function isCapacitorAndroid(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as CapacitorWindow;
  return Boolean(w.Capacitor?.isNativePlatform?.() && w.Capacitor?.getPlatform?.() === 'android');
}

export function isAndroidBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /android/i.test(navigator.userAgent);
}

export async function enableAndroidExamProtection(): Promise<{
  flagSecureActive: boolean;
  keepAwakeActive: boolean;
}> {
  const w = window as CapacitorWindow;
  let flagSecureActive = false;
  let keepAwakeActive = false;

  try {
    if (w.Capacitor?.Plugins?.PrivacyScreen?.enable) {
      await w.Capacitor.Plugins.PrivacyScreen.enable();
      flagSecureActive = true;
    }
    if (w.Capacitor?.Plugins?.KeepAwake?.keepAwake) {
      await w.Capacitor.Plugins.KeepAwake.keepAwake();
      keepAwakeActive = true;
    }
    if (w.Capacitor?.Plugins?.StatusBar?.hide) {
      await w.Capacitor.Plugins.StatusBar.hide();
    }
  } catch {
    // Abaikan jika plugin belum terpasang di web browser biasa
  }

  // Fallback Wake Lock API standar untuk PWA di Android Chrome
  if (!keepAwakeActive && 'wakeLock' in navigator) {
    try {
      const wakeLock = await (navigator as Navigator & { wakeLock?: { request: (type: string) => Promise<unknown> } }).wakeLock?.request('screen');
      if (wakeLock) keepAwakeActive = true;
    } catch {
      // Tidak didukung / ditolak browser
    }
  }

  return { flagSecureActive, keepAwakeActive };
}

export async function disableAndroidExamProtection(): Promise<void> {
  const w = window as CapacitorWindow;
  try {
    await w.Capacitor?.Plugins?.PrivacyScreen?.disable?.();
    await w.Capacitor?.Plugins?.KeepAwake?.allowSleep?.();
    await w.Capacitor?.Plugins?.StatusBar?.show?.();
  } catch {
    // Abaikan
  }
}
