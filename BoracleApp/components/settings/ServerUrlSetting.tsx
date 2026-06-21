import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  getDefaultEnvUrl,
  getServerUrl,
  resetServerUrl,
  setServerUrl,
} from '@/shared/config/ServerConfigStore';

interface Props {
  onSaved?: (url: string) => void;
}

export function ServerUrlSetting({ onSaved }: Props) {
  const [input, setInput] = useState('');
  const [saved, setSaved] = useState('');
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const current = getServerUrl();
    setInput(current);
    setSaved(current);
  }, []);

  async function handleTest() {
    const url = input.trim().replace(/\/$/, '');
    if (!url) return;
    setTesting(true);
    try {
      const controller = new AbortController();
      const id = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(`${url}/health`, { signal: controller.signal });
      clearTimeout(id);
      Alert.alert('Connection OK', `Status: ${res.status}`);
    } catch (e: any) {
      Alert.alert('Connection failed', e.message ?? 'Timeout or unreachable');
    } finally {
      setTesting(false);
    }
  }

  async function handleSave() {
    const url = input.trim().replace(/\/$/, '');
    if (!url) return;
    setSaving(true);
    try {
      await setServerUrl(url);
      setSaved(url);
      onSaved?.(url);
      Alert.alert('Saved', 'Server URL updated. Takes effect on next API call.');
    } catch (e: any) {
      Alert.alert('Error', e.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleReset() {
    const def = getDefaultEnvUrl();
    Alert.alert('Reset server URL?', `Will revert to:\n${def}`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Reset',
        style: 'destructive',
        onPress: async () => {
          await resetServerUrl();
          setInput(def);
          setSaved(def);
          onSaved?.(def);
        },
      },
    ]);
  }

  const isDirty = input.trim().replace(/\/$/, '') !== saved;

  return (
    <View style={styles.container}>
      <Text style={styles.label}>Server URL</Text>
      <TextInput
        style={styles.input}
        value={input}
        onChangeText={setInput}
        placeholder="http://192.168.x.x:8080/api"
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
      />
      <Text style={styles.hint}>
        Active: <Text style={styles.hintUrl}>{saved}</Text>
      </Text>

      <View style={styles.row}>
        <TouchableOpacity
          style={[styles.btn, styles.btnSecondary]}
          onPress={handleTest}
          disabled={testing}
        >
          {testing ? (
            <ActivityIndicator size="small" color="#666" />
          ) : (
            <Text style={styles.btnTextSecondary}>Test</Text>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.btn, styles.btnPrimary, !isDirty && styles.btnDisabled]}
          onPress={handleSave}
          disabled={!isDirty || saving}
        >
          {saving ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <Text style={styles.btnTextPrimary}>Save</Text>
          )}
        </TouchableOpacity>

        <TouchableOpacity style={[styles.btn, styles.btnSecondary]} onPress={handleReset}>
          <Text style={styles.btnTextSecondary}>Reset</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 8 },
  label: { fontSize: 13, fontWeight: '600', color: '#555', marginBottom: 2 },
  input: {
    borderWidth: 1,
    borderColor: '#ccc',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 14,
    color: '#111',
    backgroundColor: '#fafafa',
  },
  hint: { fontSize: 11, color: '#888' },
  hintUrl: { color: '#555', fontFamily: 'monospace' },
  row: { flexDirection: 'row', gap: 8, marginTop: 4 },
  btn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnPrimary: { backgroundColor: '#2563eb' },
  btnSecondary: { backgroundColor: '#f0f0f0' },
  btnDisabled: { backgroundColor: '#c0cfe8' },
  btnTextPrimary: { color: '#fff', fontWeight: '600', fontSize: 14 },
  btnTextSecondary: { color: '#333', fontWeight: '500', fontSize: 14 },
});
