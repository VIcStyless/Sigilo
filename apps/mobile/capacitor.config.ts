import type { CapacitorConfig } from '@capacitor/cli';
import type { KeyboardResize, KeyboardStyle } from '@capacitor/keyboard';

const config: CapacitorConfig = {
  appId: 'io.github.vicstyless.sigilo',
  appName: 'Sigilo',
  webDir: 'dist',
  backgroundColor: '#070b0a',
  // Android already makes room for the keyboard by itself.
  android: { allowMixedContent: false, includePlugins: ['@capacitor/app', '@capacitor/browser', '@capacitor/haptics', '@capacitor/preferences', '@capacitor/share', '@capacitor/splash-screen', '@sigilo/tracker'] },
  ios: { contentInset: 'never', scheme: 'Sigilo' },
  plugins: {
    SplashScreen: { launchAutoHide: false, backgroundColor: '#070b0a', showSpinner: false },
    // The page itself makes room for the keyboard (main.tsx): SwiftUI undoes any change of size made from outside.
    Keyboard: { resize: 'none' as KeyboardResize, style: 'DARK' as KeyboardStyle },
    SystemBars: { insetsHandling: 'css', initialViewportFitValueHint: 'cover', style: 'DARK' },
  },
};
export default config;
