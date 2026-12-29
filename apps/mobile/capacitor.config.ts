import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'io.github.vicstyless.sigilo',
  appName: 'Sigilo',
  webDir: 'dist',
  backgroundColor: '#070b0a',
  android: { allowMixedContent: false, webContentsDebuggingEnabled: false },
  ios: { contentInset: 'never', scheme: 'Sigilo' },
  plugins: { SplashScreen: { launchAutoHide: false, backgroundColor: '#070b0a', showSpinner: false } },
};
export default config;
