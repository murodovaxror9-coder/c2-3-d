import { useCallback, useEffect, useRef } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { NavigationBar } from 'expo-navigation-bar';
import { useKeepAwake } from 'expo-keep-awake';
import * as SplashScreen from 'expo-splash-screen';
import { WebView } from 'react-native-webview';
import gameHtml from './game/gameHtml';

SplashScreen.preventAutoHideAsync().catch(() => {});

/**
 * DUNEFIRE for Android: the whole web game (Three.js) runs inside a full-screen WebView.
 * The game detects the touch screen and shows its on-screen controls automatically.
 */
export default function App() {
  const webview = useRef(null);
  useKeepAwake(); // don't let the screen dim mid-match

  // Android back button: pause the match / leave sub-menus; on the main menu it closes the app.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      webview.current?.injectJavaScript(`(function () {
        var handled = !!(window.__dunefireBack && window.__dunefireBack());
        window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'back', handled: handled }));
      })(); true;`);
      return true;
    });
    return () => sub.remove();
  }, []);

  const onMessage = useCallback((event) => {
    let msg;
    try {
      msg = JSON.parse(event.nativeEvent.data);
    } catch {
      return;
    }
    if (msg.type === 'exit' || (msg.type === 'back' && !msg.handled)) BackHandler.exitApp();
  }, []);

  return (
    <View style={styles.root}>
      <StatusBar hidden />
      <NavigationBar hidden style="light" />
      <WebView
        ref={webview}
        style={styles.web}
        source={{ html: gameHtml, baseUrl: 'https://dunefire.app/' }}
        originWhitelist={['*']}
        javaScriptEnabled
        domStorageEnabled
        mediaPlaybackRequiresUserAction={false}
        allowsInlineMediaPlayback
        setSupportMultipleWindows={false}
        overScrollMode="never"
        bounces={false}
        scrollEnabled={false}
        androidLayerType="hardware"
        textZoom={100}
        onMessage={onMessage}
        onLoadEnd={() => SplashScreen.hideAsync().catch(() => {})}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0c0d10' },
  web: { flex: 1, backgroundColor: '#0c0d10' },
});
