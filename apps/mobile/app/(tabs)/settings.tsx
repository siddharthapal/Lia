import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { supabase } from '@/lib/supabase';

export default function SettingsScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [statusMessage, setStatusMessage] = useState('Not signed in');
  const [loading, setLoading] = useState(false);

  async function handleSignUp() {
    setLoading(true);
    const { data, error } = await supabase.auth.signUp({ email, password });
    setLoading(false);
    if (error) {
      Alert.alert('Sign Up Error', error.message);
      return;
    }
    setStatusMessage(`Signed up: ${data.user?.email ?? email}`);
  }

  async function handleSignIn() {
    setLoading(true);
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    setLoading(false);
    if (error) {
      Alert.alert('Sign In Error', error.message);
      return;
    }
    setStatusMessage(`Signed in: ${data.user?.email ?? email}`);
  }

  async function handleSignOut() {
    await supabase.auth.signOut();
    setStatusMessage('Signed out');
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.heading}>Account & Privacy</Text>
      <Text style={styles.status}>{statusMessage}</Text>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Email Authentication (Separate from Gmail OAuth)</Text>
        <TextInput
          style={styles.input}
          placeholder="Email address"
          autoCapitalize="none"
          keyboardType="email-address"
          value={email}
          onChangeText={setEmail}
        />
        <TextInput
          style={styles.input}
          placeholder="Password"
          secureTextEntry
          value={password}
          onChangeText={setPassword}
        />
        <View style={styles.row}>
          <Pressable style={styles.primaryBtn} onPress={handleSignIn} disabled={loading}>
            <Text style={styles.primaryBtnText}>Sign In</Text>
          </Pressable>
          <Pressable style={styles.secondaryBtn} onPress={handleSignUp} disabled={loading}>
            <Text style={styles.secondaryBtnText}>Sign Up</Text>
          </Pressable>
        </View>
        <Pressable style={styles.signOutBtn} onPress={handleSignOut}>
          <Text style={styles.signOutText}>Sign Out</Text>
        </Pressable>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Coming Next (Sprint 2)</Text>
        <Text style={styles.body}>• Explicit Gmail OAuth Connection</Text>
        <Text style={styles.body}>• Sender Discovery & Approval Controls</Text>
        <Text style={styles.body}>• Household Invitations & Privacy Controls</Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8FAFC' },
  content: { padding: 16, gap: 14 },
  heading: { fontSize: 22, fontWeight: '700', color: '#0F172A' },
  status: { fontSize: 13, color: '#2563EB', fontWeight: '600' },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 10,
  },
  cardTitle: { fontSize: 15, fontWeight: '600', color: '#0F172A' },
  body: { fontSize: 14, color: '#475569' },
  input: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    backgroundColor: '#FFFFFF',
  },
  row: { flexDirection: 'row', gap: 10 },
  primaryBtn: { flex: 1, backgroundColor: '#0F172A', padding: 12, borderRadius: 8, alignItems: 'center' },
  primaryBtnText: { color: '#FFFFFF', fontWeight: '600' },
  secondaryBtn: { flex: 1, backgroundColor: '#E2E8F0', padding: 12, borderRadius: 8, alignItems: 'center' },
  secondaryBtnText: { color: '#0F172A', fontWeight: '600' },
  signOutBtn: { paddingVertical: 8, alignItems: 'center' },
  signOutText: { color: '#DC2626', fontWeight: '600' },
});
