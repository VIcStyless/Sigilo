import type { CapacitorConfig } from '@capacitor/cli';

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
    Keyboard: { resize: 'native', style: 'DARK' },
    SystemBars: { insetsHandling: 'css', initialViewportFitValueHint: 'cover', style: 'DARK' },
  },
};
export default config;
