import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'io.github.vicstyless.sigilo',
  appName: 'Sigilo',
  webDir: 'dist',
  backgroundColor: '#070b0a',
  android: { allowMixedContent: false },
  ios: { contentInset: 'never', scheme: 'Sigilo' },
  plugins: {
    SplashScreen: { launchAutoHide: false, backgroundColor: '#070b0a', showSpinner: false },
    SystemBars: { insetsHandling: 'css', initialViewportFitValueHint: 'cover', style: 'DARK' },
  },
};
export default config;
