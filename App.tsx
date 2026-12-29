import { useState, useEffect } from 'react';
import { StatusBar } from 'expo-status-bar';
import {
  ActivityIndicator,
  Keyboard,
  Linking,
  Modal,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

const api =
  process.env.EXPO_PUBLIC_API_URL ||
  (Platform.OS === 'android'
    ? 'http://10.0.2.2:8787'
    : 'http://127.0.0.1:8787');
const spectrum = [
  '#905bff',
  '#695cff',
  '#378df7',
  '#18b98c',
  '#f8ca35',
  '#ff9045',
  '#ff606c',
];
const prompts = [
  'Why does a prism split light?',
  'Explain double-entry bookkeeping.',
  'Give me a 10-minute writing exercise.',
];

export default function App() {
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [session, setSession] = useState<{
    signedIn?: boolean;
    pending?: boolean;
    apiKey?: boolean;
    returning?: boolean;
    welcome?: boolean;
    error?: string;
    offline?: boolean;
  }>({});
  const disabled = busy || !question.trim() || !session.signedIn;
  async function connect(path = '/session') {
    try {
      const response = await fetch(api + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      if (!response.ok) throw new Error();
      setSession(await response.json());
    } catch {
      setSession({
        offline: true,
        error: 'Start npm run server on your computer, then reconnect.',
      });
    }
  }
  useEffect(() => {
    const id = setTimeout(() => void connect(), 0);
    return () => clearTimeout(id);
  }, []);
  useEffect(() => {
    if (!session.pending) return;
    const id = setTimeout(() => void connect(), 1500);
    return () => clearTimeout(id);
  }, [session]);

  function edit(text: string) {
    setQuestion(text);
    setAnswer('');
    setError('');
  }

  async function ask() {
    if (disabled) return;
    Keyboard.dismiss();
    setBusy(true);
    setError('');
    setAnswer('');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 50000);
    try {
      const res = await fetch(api + '/ask', {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: question.trim(), apiKey: !!session.apiKey }),
      });
      const data = await res.json();
      if (res.status === 401) void connect();
      if (res.ok && data.answer) setAnswer(data.answer);
      else setError(data.error || 'Please try again.');
    } catch {
      setError(
        'Could not reach PRISM. Check that the API server is running and try again.',
      );
    } finally {
      clearTimeout(timeout);
      setBusy(false);
    }
  }

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <SafeAreaView style={s.page}>
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={s.body}
          >
            <View style={s.row}>
              <View style={s.mark}>
                {spectrum.map((backgroundColor, i) => (
                  <View
                    key={backgroundColor}
                    style={{ backgroundColor, width: 4, height: 10 + i * 3 }}
                  />
                ))}
              </View>
              <Text style={s.brand}>PRISM</Text>
            </View>
            <Text accessibilityRole="header" style={s.title}>
              Ask anything.
            </Text>
            <Text style={s.subtitle}>
              {session.apiKey
                ? 'Using a separately billed API key'
                : session.signedIn
                  ? 'Using ChatGPT plan'
                  : 'Use your ChatGPT plan for eligible questions.'}
            </Text>
            {session.error && <Text style={s.error}>{session.error}</Text>}
            {session.apiKey ? null : session.signedIn ? (
              <View style={[s.row, { justifyContent: 'space-between' }]}>
                <Pressable
                  accessibilityRole="link"
                  onPress={() =>
                    Linking.openURL('https://chatgpt.com/settings/usage')
                  }
                >
                  <Text style={s.link}>Manage usage</Text>
                </Pressable>
                <Pressable
                  disabled={busy}
                  onPress={() => {
                    edit('');
                    void connect('/auth/logout');
                  }}
                >
                  <Text style={s.link}>Sign out</Text>
                </Pressable>
              </View>
            ) : (
              <View style={s.card}>
                {session.pending ? (
                  <>
                    <Text style={s.subtitle}>
                      Finish signing in on the computer running PRISM.
                    </Text>
                    <Pressable onPress={() => connect('/auth/logout')}>
                      <Text style={s.link}>Cancel</Text>
                    </Pressable>
                  </>
                ) : (
                  <>
                    <Pressable
                      accessibilityRole="button"
                      style={[s.button, { backgroundColor: '#111' }]}
                      onPress={() =>
                        connect(session.offline ? '/session' : '/auth/start')
                      }
                    >
                      <Text style={s.action}>
                        {session.offline
                          ? 'Reconnect'
                          : 'Continue with ChatGPT'}
                      </Text>
                    </Pressable>
                    {session.returning && (
                      <Pressable onPress={() => connect('/auth/new')}>
                        <Text style={s.link}>Use another account</Text>
                      </Pressable>
                    )}
                  </>
                )}
              </View>
            )}
            <Modal
              transparent
              visible={!!session.welcome}
              onRequestClose={() => connect('/auth/dismiss')}
            >
              <View
                style={{
                  flex: 1,
                  justifyContent: 'center',
                  alignItems: 'center',
                  padding: 24,
                  backgroundColor: '#17152a88',
                }}
              >
                <View style={s.card}>
                  <Text style={s.answer}>
                    Eligible questions use your ChatGPT plan or available
                    credits. Manage usage in ChatGPT settings.
                  </Text>
                  <Pressable
                    style={s.button}
                    onPress={() => connect('/auth/dismiss')}
                  >
                    <Text style={s.action}>Continue</Text>
                  </Pressable>
                </View>
              </View>
            </Modal>
            <View style={s.card}>
              <TextInput
                multiline
                maxLength={2000}
                editable={!busy}
                style={s.field}
                accessibilityLabel="Your question"
                placeholder="What are you curious about?"
                placeholderTextColor="#77768a"
                value={question}
                onChangeText={edit}
              />
              <View style={[s.row, { justifyContent: 'space-between' }]}>
                <Text style={s.muted}>{question.length} / 2000</Text>
                <Pressable
                  accessibilityRole="button"
                  disabled={disabled}
                  onPress={ask}
                  style={({ pressed }) => [
                    s.button,
                    { opacity: disabled ? 0.55 : pressed ? 0.8 : 1 },
                  ]}
                >
                  {busy ? (
                    <ActivityIndicator color="white" />
                  ) : (
                    <Text style={s.action}>{error ? 'Retry' : 'Ask'} ↑</Text>
                  )}
                </Pressable>
              </View>
            </View>
            {error ? (
              <Text accessibilityRole="alert" style={s.error}>
                {error}
              </Text>
            ) : null}
            {busy ? (
              <Text accessibilityLiveRegion="polite" style={s.label}>
                Thinking…
              </Text>
            ) : null}
            {answer ? (
              <View style={s.card}>
                <Text style={s.label}>ANSWER</Text>
                <Text selectable style={s.answer}>
                  {answer}
                </Text>
                <Pressable accessibilityRole="button" onPress={() => edit('')}>
                  <Text style={s.link}>New question</Text>
                </Pressable>
              </View>
            ) : null}
            {!question && (
              <View style={{ gap: 10, marginTop: 14 }}>
                <Text style={s.label}>TRY A QUESTION</Text>
                {prompts.map((prompt) => (
                  <Pressable
                    key={prompt}
                    accessibilityRole="button"
                    style={s.suggestion}
                    onPress={() => edit(prompt)}
                  >
                    <Text style={{ flex: 1, color: '#38374f', fontSize: 16 }}>
                      {prompt}
                    </Text>
                    <Text style={{ color: '#6544cb' }}>↗</Text>
                  </Pressable>
                ))}
              </View>
            )}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#f6f5fb' },
  body: {
    width: '100%',
    maxWidth: 620,
    alignSelf: 'center',
    padding: 22,
    paddingVertical: 34,
    gap: 16,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  mark: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 1,
    transform: [{ skewX: '-14deg' }],
  },
  brand: {
    fontSize: 18,
    letterSpacing: 4,
    fontWeight: '800',
    color: '#211d39',
  },
  title: {
    fontSize: 40,
    letterSpacing: -1.6,
    fontWeight: '800',
    marginTop: 30,
    color: '#211d39',
  },
  subtitle: {
    fontSize: 16,
    color: '#605d75',
    lineHeight: 23,
    marginTop: -8,
    marginBottom: 10,
  },
  card: {
    backgroundColor: 'white',
    borderWidth: 1,
    borderColor: '#dfddec',
    borderRadius: 22,
    padding: 18,
    gap: 14,
  },
  field: {
    minHeight: 116,
    maxHeight: 210,
    fontSize: 18,
    color: '#211d39',
    textAlignVertical: 'top',
    lineHeight: 26,
  },
  muted: { fontSize: 13, color: '#706e84' },
  button: {
    backgroundColor: '#5938c9',
    borderRadius: 24,
    height: 48,
    minWidth: 100,
    alignItems: 'center',
    justifyContent: 'center',
  },
  action: { color: 'white', fontSize: 17, fontWeight: '700' },
  label: {
    color: '#61587e',
    fontWeight: '700',
    letterSpacing: 1.5,
    fontSize: 12,
  },
  suggestion: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderBottomWidth: 1,
    borderColor: '#e0dfeb',
    paddingVertical: 14,
  },
  answer: { color: '#25233b', fontSize: 17, lineHeight: 26 },
  link: { color: '#5938c9', fontWeight: '700', paddingVertical: 10 },
  error: { color: '#ab2941', lineHeight: 22, fontSize: 16 },
});
